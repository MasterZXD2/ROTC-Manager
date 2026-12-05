import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { db, REGION, FV, assertNotInMaintenance, todayKeyBangkok } from "./shared";
import { nextDay, chooseDuty } from "./duty-policy";
import type { DocumentData } from "firebase-admin/firestore";
function validDay(day: unknown): day is string { return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day; }
function queueSnapshot(docs: FirebaseFirestore.QueryDocumentSnapshot[]): DocumentData[] { return docs.map(d => ({ id: d.id, ...d.data() })).sort((a: DocumentData, b: DocumentData) => (a.order ?? a.number) - (b.order ?? b.number) || a.id.localeCompare(b.id)); }
export async function advanceDutyYear(year: number, today = todayKeyBangkok()): Promise<void> {
    for (let count = 0; count < 370; count++) {
        const progressed = await db.runTransaction(async (tx) => {
            await assertNotInMaintenance(tx);
            const [stateDoc, cfg] = await tx.getAll(db.doc('trafficRotationStates/year' + year), db.doc('yearConfigs/year' + year));
            const state = stateDoc.data();
            if (!cfg.data()?.autoRotateEnabled)
                return false;
            if (!state?.enabled)
                throw new HttpsError('failed-precondition', 'ไม่พบ checkpoint ของเวรอัตโนมัติ ปิดแล้วเลือกวันเริ่มใหม่');
            if (state.nextDay > today) {
                if (cfg.data()?.autoRotateError) tx.update(cfg.ref, {autoRotateError:null});
                return false;
            }
            if (!validDay(state.nextDay) || !Array.isArray(state.queue) || !Array.isArray(state.holidays))
                throw new HttpsError('failed-precondition', 'ข้อมูลเวรไม่ครบ ต้องกำหนดวันเริ่มใหม่');
            const day = state.nextDay as string;
            const previousDay = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
            const [previousDoc, currentDoc] = await tx.getAll(db.doc('dutyDays/' + previousDay + '_' + year), db.doc('dutyDays/' + day + '_' + year));
            if (currentDoc.exists)
                throw new HttpsError('failed-precondition', 'เวรรายวันมีอยู่แต่ checkpoint ไม่ตรง ต้องตรวจข้อมูล');
            const liveGroups = await tx.get(db.collection('groups').where('year', '==', year));
            const previous = previousDoc.data();
            let queue = state.queue as DocumentData[], cursor = state.cursor as number, holidays = state.holidays as string[];
            // Missed dates use the saved roster/calendar. Only today's assignment adopts live changes.
            if (day === today) {
                const oldNext = queue[cursor % Math.max(queue.length, 1)]?.id;
                queue = queueSnapshot(liveGroups.docs);
                const idx = queue.findIndex(g => g.id === oldNext);
                cursor = idx >= 0 ? idx : 0;
                holidays = cfg.data()?.holidayDates ?? [];
            }
            const choice = chooseDuty(day, holidays, queue, cursor), now = Date.now();
            if (previous?.group && !previous.closedAt) {
                const status = previous.status ?? 'pass', checkedBy = previous.checkedBy ?? 'system', checkedByName = previous.checkedByName ?? 'ระบบอัตโนมัติ';
                tx.update(previousDoc.ref, { status, closedAt: now, checkedBy, checkedByName });
                const logId = previousDay + '_' + previous.group.id;
                tx.set(db.doc('dutyLogs/' + logId), { id: logId, groupId: previous.group.id, groupNumber: previous.group.number, year, dayKey: previousDay, members: previous.group.members ?? [], checkStatus: status, checkedBy, checkedByName, checkedAt: previous.checkedAt ?? now, source: previous.source ?? 'automatic' });
                const live = liveGroups.docs.find(d => d.id === previous.group.id);
                if (live)
                    tx.update(live.ref, { checkStatus: status, checkedBy, checkedByName, checkedAt: previous.checkedAt ?? now });
            }
            const group = choice.group;
            tx.create(currentDoc.ref, { id: day + '_' + year, dayKey: day, year, group, nextGroup: queue[choice.cursor] ?? null, status: null, closedAt: group ? null : now, source: 'automatic', createdAt: now });
            if (group) {
                const live = liveGroups.docs.find(d => d.id === group.id);
                if (live)
                    tx.update(live.ref, { checkStatus: FV.delete(), checkedBy: FV.delete(), checkedByName: FV.delete(), checkedAt: FV.delete() });
            }
            tx.set(stateDoc.ref, { ...state, queue, holidays, cursor: choice.cursor, nextDay: nextDay(day), updatedAt: now });
            return true;
        });
        if (!progressed)
            return;
    }
    throw new HttpsError('failed-precondition', 'เวรขาดช่วงนานเกินหนึ่งปี ต้องตรวจสอบก่อนทำต่อ');
}
export const configureDutyRotation = onCall({ region: REGION }, async (request) => {
    if (!request.auth)
        throw new HttpsError('unauthenticated', 'กรุณาเข้าสู่ระบบ');
    const { year, enabled, fromDay, holidayDates } = request.data ?? {};
    if (!Number.isInteger(year) || year < 1 || year > 5 || typeof enabled !== 'boolean' || !validDay(fromDay) || !Array.isArray(holidayDates) || holidayDates.length > 366 || !holidayDates.every(validDay))
        throw new HttpsError('invalid-argument', 'วันเริ่มหรือวันหยุดไม่ถูกต้อง');
    const uid = request.auth.uid, today = todayKeyBangkok();
    await db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const [actor, cfg, state] = await tx.getAll(db.doc('users/' + uid), db.doc('yearConfigs/year' + year), db.doc('trafficRotationStates/year' + year));
        const a = actor.data();
        if (!a || !(a.role === 'top_admin' || (['admin_teacher', 'admin'].includes(a.role) && a.year === year)))
            throw new HttpsError('permission-denied', 'ไม่มีสิทธิ์ตั้งค่าปีนี้');
        const groups = await tx.get(db.collection('groups').where('year', '==', year));
        const existingDay = await tx.get(db.doc('dutyDays/' + fromDay + '_' + year));
        if (enabled && !state.data()?.enabled) {
            if (fromDay < today)
                throw new HttpsError('invalid-argument', 'วันเริ่มต้องไม่ย้อนหลัง');
            if (existingDay.exists)
                throw new HttpsError('failed-precondition', 'วันนี้มีเวรที่ล็อกไว้แล้ว เลือกวันเริ่มถัดไป');
            const queue = queueSnapshot(groups.docs);
            if (!queue.length)
                throw new HttpsError('failed-precondition', 'สร้างกลุ่มก่อนเปิดอัตโนมัติ');
            if (Buffer.byteLength(JSON.stringify(queue)) > 700000)
                throw new HttpsError('failed-precondition', 'รายชื่อกลุ่มใหญ่เกินขนาดที่บันทึกได้');
            tx.set(state.ref, { year, enabled: true, nextDay: fromDay, queue, holidays: holidayDates, cursor: Math.max(0, queue.findIndex(g => !g.checkStatus)), updatedAt: Date.now() });
        }
        else if (!enabled && state.exists)
            tx.update(state.ref, { enabled: false, updatedAt: Date.now() });
        tx.set(cfg.ref, { ...cfg.data(), year, passingPercent: cfg.data()?.passingPercent ?? 80, autoRotateEnabled: enabled, autoRotateFromDay: state.data()?.enabled ? cfg.data()?.autoRotateFromDay ?? fromDay : fromDay, holidayDates: [...new Set(holidayDates)].sort(), autoRotateError: null, updatedBy: uid, updatedAt: Date.now() });
    });
    if (enabled)
        await advanceDutyYear(year, today);
    return { ok: true };
});
export const markDutyDay = onCall({ region: REGION }, async (request) => {
    if (!request.auth)
        throw new HttpsError('unauthenticated', 'กรุณาเข้าสู่ระบบ');
    const { year, dayKey, groupId, status } = request.data ?? {};
    if (!Number.isInteger(year) || year < 1 || year > 5 || dayKey !== todayKeyBangkok() || typeof groupId !== 'string' || !['pass', 'fail', null].includes(status))
        throw new HttpsError('invalid-argument', 'เวรหรือผลตรวจไม่ถูกต้อง');
    const uid = request.auth.uid;
    await db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const [actor, cfg, day] = await tx.getAll(db.doc('users/' + uid), db.doc('yearConfigs/year' + year), db.doc('dutyDays/' + dayKey + '_' + year));
        const a = actor.data(), d = day.data();
        if (!a || !(a.role === 'top_admin' || (['admin', 'admin_teacher', 'admin_student'].includes(a.role) && a.year === year)))
            throw new HttpsError('permission-denied', 'ไม่มีสิทธิ์ตรวจเวร');
        if (!cfg.data()?.autoRotateEnabled || d?.group?.id !== groupId || d.closedAt)
            throw new HttpsError('failed-precondition', 'ไม่ใช่เวรปัจจุบัน');
        const group = await tx.get(db.doc('groups/' + groupId));
        const now = Date.now(), name = a.fullName || a.email;
        tx.update(day.ref, { status, checkedBy: status ? uid : null, checkedByName: status ? name : null, checkedAt: status ? now : null, source: status ? 'manual' : 'automatic' });
        if (group.exists)
            tx.update(group.ref, { checkStatus: status ?? FV.delete(), checkedBy: status ? uid : FV.delete(), checkedByName: status ? name : FV.delete(), checkedAt: status ? now : FV.delete() });
        const logId = dayKey + '_' + groupId;
        if (status)
            tx.set(db.doc('dutyLogs/' + logId), { id: logId, groupId, groupNumber: d.group.number, year, dayKey, members: d.group.members, checkStatus: status, checkedBy: uid, checkedByName: name, checkedAt: now, source: 'manual' });
        else
            tx.delete(db.doc('dutyLogs/' + logId));
    });
    return { ok: true };
});
export const rotateDutyDaily = onSchedule({ region: REGION, schedule: '0 0 * * *', timeZone: 'Asia/Bangkok', retryCount: 3, timeoutSeconds: 540 }, async () => {
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(year => advanceDutyYear(year)));
    for (const [i, r] of results.entries()) {
        if (r.status === 'rejected') {
            console.error('Duty year ' + (i + 1), r.reason);
            await db.runTransaction(async (tx) => { await assertNotInMaintenance(tx); tx.set(db.doc('yearConfigs/year' + (i + 1)), { autoRotateError: r.reason instanceof Error ? r.reason.message : 'ประมวลผลเวรไม่สำเร็จ' }, { merge: true }); }).catch(error => console.error('Cannot record duty error', error));
        }
    }
    if (results.some(r => r.status === 'rejected'))
        throw Error('One or more duty years need retry');
});
