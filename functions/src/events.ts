import { onDocumentWrittenWithAuthContext } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import { createHash } from "node:crypto";
import { db, REGION, assertNotInMaintenance, todayKeyBangkok } from "./shared";
import { AUDITED_COLLECTIONS, eventChanges, isStudentRecipient, activityNoticeChanged } from "./event-policy";
export function eventTimestamp(time: string): Timestamp {
    const fraction = time.match(/\.(\d+)Z$/)?.[1] ?? '';
    return new Timestamp(Math.floor(Date.parse(time) / 1000), Number(fraction.padEnd(9, '0').slice(0, 9)));
}
async function maintenanceWrite(committedAt: Timestamp): Promise<boolean> {
    const markers = await db.collection('maintenanceWrites').where('startedAt', '<=', committedAt).orderBy('startedAt', 'desc').limit(1).get();
    const marker = markers.docs[0]?.data();
    return !!marker && (!marker.finishedAt || marker.finishedAt.valueOf() >= committedAt.valueOf());
}
async function notify(uid: string, eventId: string, payload: DocumentData, year?: number) {
    await db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        const ref = db.doc('notifications/' + eventId + '_' + uid);
        const [old, user] = await tx.getAll(ref, db.doc('users/' + uid));
        if (old.exists || !user.exists || !isStudentRecipient(user.data()!) || (year !== undefined && user.data()?.year !== year))
            return;
        tx.create(ref, { ...payload, uid, readAt: null });
    });
}
export async function deleteStudentProjections(uid: string) {
    for (const [name, field] of [['notifications', 'uid'], ['conductStudentEntries', 'studentUid']] as const) {
        while (true) {
            const page = await db.collection(name).where(field, '==', uid).limit(200).get();
            if (page.empty)
                break;
            await db.runTransaction(async (tx) => { await assertNotInMaintenance(tx); page.docs.forEach(d => tx.delete(d.ref)); });
        }
    }
}
export const recordPersistedEvent = onDocumentWrittenWithAuthContext({ region: REGION, document: '{collection}/{id}', retry: true, timeoutSeconds: 540 }, async (event) => {
    const collection = event.params.collection, id = event.params.id;
    if (!AUDITED_COLLECTIONS.includes(collection) || !event.data || (collection === 'config' && id === 'maintenance'))
        return;
    const before = event.data.before.data(), after = event.data.after.data(), source = after ?? before ?? {};
    if (!after && ['checkins', 'activityCheckins'].includes(collection) && ['system', 'service_account'].includes(event.authType))
        return;
    const path = collection + '/' + id, committedAt = event.data.after.exists ? event.data.after.updateTime! : eventTimestamp(event.time);
    if (await maintenanceWrite(committedAt))
        return;
    await db.runTransaction(async (tx) => { await assertNotInMaintenance(tx); });
    const changes = eventChanges(collection, before, after), time = Date.parse(event.time), eventId = createHash('sha256').update(event.id).digest('hex');
    const system = ['system', 'service_account'].includes(event.authType);
    let actorUid = system ? '' : event.authId ?? '';
    if(system && ['checkins','activityCheckins'].includes(collection)) actorUid = source.userId ?? '';
    const eventYear = source.year ?? (source.fromGroupId ? (await db.doc('groups/'+source.fromGroupId).get()).data()?.year : null) ?? null;
    if (system && collection === 'conductEntries')
        actorUid = after?.actorUid ?? '';
    if (system && collection === 'conductPeriods')
        actorUid = after?.updatedBy ?? after?.createdBy ?? '';
    if (system && collection === 'yearConfigs')
        actorUid = after?.updatedBy ?? '';
    if (system && ['dutyDays', 'dutyLogs', 'groups'].includes(collection))
        actorUid = after?.checkedBy ?? '';
    const actor = actorUid ? (await db.doc('users/' + actorUid).get()).data() : undefined;
    const actorName = actor?.fullName || actor?.email || (system ? 'ระบบอัตโนมัติ' : 'ไม่ทราบผู้ทำ (ไม่มี auth context)');
    if (!(system && collection === "users" && before) && Object.keys(changes).length && time >= Date.now() - 15 * 86400000) {
        await db.runTransaction(async (tx) => {
            await assertNotInMaintenance(tx);
            const ref = db.doc('activityLogs/' + eventId);
            if ((await tx.get(ref)).exists)
                return;
            tx.create(ref, { id: eventId, type: collection, userId: actorUid || 'system', userName: actorName, timestamp: time, year: eventYear, details: { path, action: !before ? 'create' : !after ? 'delete' : 'update', target: source.fullName ?? source.name ?? source.studentUid ?? id, reason: source.reason ?? '', changes } });
        });
    }
    if (collection === 'users' && !after) {
        await deleteStudentProjections(id);
        return;
    }
    if (!after || ((collection === 'activities') && after.isVisible === false)) {
        if (['tasks', 'activities'].includes(collection)) {
            const messages = await db.collection('notifications').where('sourcePath', '==', path).get();
            for (let i = 0; i < messages.size; i += 200)
                await db.runTransaction(async (tx) => { await assertNotInMaintenance(tx); messages.docs.slice(i, i + 200).forEach(d => tx.update(d.ref, { target: null, inactive: true })); });
        }
        return;
    }
    if (time < Date.now() - 30 * 86400000)
        return;
    let recipients: string[] = [], title = '', body = '', target = '', type = '';
    let year: number | undefined;
    if (collection === 'users' && before && before.isTrafficRepair !== after.isTrafficRepair) {
        recipients = [id];
        type = 'repair';
        title = after.isTrafficRepair ? 'เปิดสถานะซ่อมจราจร' : 'ปิดสถานะซ่อมจราจร';
        body = 'สถานะซ่อมจราจรของคุณมีการเปลี่ยนแปลง';
        target = '/student/checkin';
    }
    if (collection === 'dutyDays' && !before && after.group && after.dayKey === todayKeyBangkok()) {
        recipients = after.group.memberUids ?? [];
        year = after.year;
        type = 'duty';
        title = 'ถึงเวรจราจรของคุณวันนี้';
        body = 'กลุ่ม ' + after.group.number + ' · ' + after.dayKey;
        target = '/student/checkin';
    }
    if ((collection === 'tasks' && !before) || (collection === 'activities' && after.isVisible !== false && activityNoticeChanged(before, after))) {
        const current = await event.data.after.ref.get();
        if (!current.exists || current.data()?.isVisible === false)
            return;
        year = after.year;
        type = collection === 'tasks' ? 'task' : 'activity';
        title = collection === 'tasks' ? 'มีงานใหม่' : before ? 'ข้อมูลกิจกรรมเปลี่ยนแปลง' : 'มีกิจกรรมใหม่';
        body = after.name ?? '';
        target = collection === 'tasks' ? '/student/duty' : '/student/checkin';
        const users = await db.collection('users').where('year', '==', year).get();
        recipients = users.docs.filter(d => isStudentRecipient(d.data())).map(d => d.id);
    }
    const payload = { type, title, body, target, sourcePath: path, createdAt: time, expiresAt: time + 30 * 86400000 };
    const unique = [...new Set(recipients)];
    for (let i = 0; i < unique.length; i += 20)
        await Promise.all(unique.slice(i, i + 20).map(uid => notify(uid, eventId, payload, year)));
});
export const cleanupEventHistory = onSchedule({ region: REGION, schedule: '0 * * * *', timeZone: 'Asia/Bangkok', timeoutSeconds: 540 }, async () => {
    const now = Date.now();
    for (const [name, field, cutoff] of [['activityLogs', 'timestamp', now - 15 * 86400000], ['notifications', 'expiresAt', now]] as const) {
        while (true) {
            const removed = await db.runTransaction(async (tx) => { await assertNotInMaintenance(tx); const page = await tx.get(db.collection(name).where(field, '<=', cutoff).limit(200)); page.docs.forEach(d => tx.delete(d.ref)); return page.size; });
            if (removed < 200)
                break;
        }
    }
});
