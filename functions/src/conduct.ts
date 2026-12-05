import { onCall, HttpsError } from "firebase-functions/v2/https";
import { db, REGION, assertNotInMaintenance } from "./shared";
import { canAdjust, nextConductScore } from "./conduct-policy";
function validId(value: unknown): value is string { return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value); }
function uuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function threshold(value: unknown): value is number { return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100; }
export const adjustConduct = onCall({ region: REGION }, async (request) => {
    if (!request.auth)
        throw new HttpsError("unauthenticated", "กรุณาเข้าสู่ระบบ");
    const { requestId, periodId, studentUid, delta, reason, showActor } = request.data ?? {};
    if (!uuid(requestId) || !validId(periodId) || !validId(studentUid) || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100 || typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000 || typeof showActor !== "boolean")
        throw new HttpsError("invalid-argument", "ข้อมูลการปรับคะแนนไม่ถูกต้อง");
    const actorUid = request.auth.uid;
    const payload = { periodId, studentUid, delta, reason: reason.trim(), showActor };
    return db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const [actorSnap, targetSnap, configSnap, periodSnap, balanceSnap, entrySnap] = await tx.getAll(db.doc('users/' + actorUid), db.doc('users/' + studentUid), db.doc('config/conduct'), db.doc('conductPeriods/' + periodId), db.doc('conductBalances/' + periodId + '_' + studentUid), db.doc('conductEntries/' + requestId));
        const actor = actorSnap.data(), target = targetSnap.data();
        if (!actor || !target || !canAdjust(actor, target))
            throw new HttpsError("permission-denied", "ไม่มีสิทธิ์ปรับคะแนนนักเรียนคนนี้");
        const previous = entrySnap.data();
        if (previous) {
            if (previous.actorUid !== actorUid || Object.entries(payload).some(([key, value]) => previous.request?.[key] !== value))
                throw new HttpsError("already-exists", "รหัสรายการนี้ถูกใช้กับข้อมูลอื่นแล้ว");
            return { entryId: requestId, score: previous.after };
        }
        if (configSnap.data()?.activePeriodId !== periodId || periodSnap.data()?.status !== "open")
            throw new HttpsError("failed-precondition", "รอบคะแนนเปลี่ยนแล้ว กรุณารีเฟรช");
        const before = balanceSnap.data()?.score ?? 100;
        let score: number;
        try {
            score = nextConductScore(before, delta);
        }
        catch {
            throw new HttpsError("invalid-argument", "คะแนนหลังปรับต้องอยู่ระหว่าง 0–100");
        }
        const now = Date.now(), actorName = actor.fullName || actor.email || actorUid;
        const publicEntry = { id: requestId, ...payload, year: target.year, before, after: score, createdAt: now, ...(showActor ? { actorName } : {}) };
        tx.create(entrySnap.ref, { ...publicEntry, actorUid, actorName, request: payload });
        tx.create(db.doc('conductStudentEntries/' + requestId), publicEntry);
        tx.set(balanceSnap.ref, { periodId, studentUid, year: target.year, score, updatedAt: now });
        tx.create(db.doc('notifications/conduct_' + requestId + '_' + studentUid), { uid: studentUid, type: 'conduct', title: 'ปรับคะแนนความประพฤติ', body: (delta > 0 ? '+' : '') + delta + ' คะแนน: ' + payload.reason, target: '/student/duty', createdAt: now, expiresAt: now + 30 * 86400000, readAt: null });
        return { entryId: requestId, score };
    });
});
export const startConductPeriod = onCall({ region: REGION }, async (request) => {
    if (!request.auth)
        throw new HttpsError("unauthenticated", "กรุณาเข้าสู่ระบบ");
    const { requestId, label, maxDeductionsByYear } = request.data ?? {};
    if (!uuid(requestId) || typeof label !== 'string' || !label.trim() || label.trim().length > 100 || !maxDeductionsByYear || ![1, 2, 3, 4, 5].every(y => threshold(maxDeductionsByYear[y])))
        throw new HttpsError('invalid-argument', 'ชื่อรอบหรือเกณฑ์ไม่ถูกต้อง');
    const uid = request.auth.uid;
    return db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const [actor, cfg, existing] = await tx.getAll(db.doc('users/' + uid), db.doc('config/conduct'), db.doc('conductPeriods/' + requestId));
        if (actor.data()?.role !== 'top_admin')
            throw new HttpsError('permission-denied', 'เฉพาะผู้ดูแลสูงสุด');
        const limits = Object.fromEntries([1, 2, 3, 4, 5].map(y => [String(y), maxDeductionsByYear[y]]));
        if (existing.exists) {
            if (existing.data()?.createdBy !== uid || existing.data()?.label !== label.trim() || JSON.stringify(existing.data()?.initialThresholds) !== JSON.stringify(limits))
                throw new HttpsError('already-exists', 'รหัสรายการถูกใช้แล้ว');
            return { periodId: requestId };
        }
        const now = Date.now();
        if (cfg.data()?.activePeriodId)
            tx.update(db.doc('conductPeriods/' + cfg.data()!.activePeriodId), { status: 'closed', closedAt: now });
        tx.create(existing.ref, { id: requestId, label: label.trim(), status: 'open', maxDeductionsByYear: limits, initialThresholds: limits, createdBy: uid, createdByName: actor.data()!.fullName || actor.data()!.email, createdAt: now });
        tx.set(cfg.ref, { activePeriodId: requestId });
        return { periodId: requestId };
    });
});
export const setConductThreshold = onCall({ region: REGION }, async (request) => {
    if (!request.auth)
        throw new HttpsError('unauthenticated', 'กรุณาเข้าสู่ระบบ');
    const { periodId, year, maxDeduction } = request.data ?? {};
    if (!validId(periodId) || !Number.isInteger(year) || year < 1 || year > 5 || !threshold(maxDeduction))
        throw new HttpsError('invalid-argument', 'เกณฑ์ไม่ถูกต้อง');
    const uid = request.auth.uid;
    await db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const [actor, cfg, period] = await tx.getAll(db.doc('users/' + uid), db.doc('config/conduct'), db.doc('conductPeriods/' + periodId));
        if (actor.data()?.role !== 'top_admin')
            throw new HttpsError('permission-denied', 'เฉพาะผู้ดูแลสูงสุด');
        if (cfg.data()?.activePeriodId !== periodId || period.data()?.status !== 'open')
            throw new HttpsError('failed-precondition', 'รอบนี้ปิดแล้ว');
        tx.update(period.ref, { ['maxDeductionsByYear.' + year]: maxDeduction, updatedAt: Date.now(), updatedBy: uid });
    });
    return { ok: true };
});
