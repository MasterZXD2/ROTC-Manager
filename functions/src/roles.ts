import { onCall, HttpsError } from "firebase-functions/v2/https";
import { eventChanges } from "./event-policy";
import { getAuth } from "firebase-admin/auth";
import { db, REGION, BOOTSTRAP_TOP_ADMIN_EMAIL, assertNotInMaintenance } from "./shared";

type Role = "student" | "admin" | "top_admin";

async function getCallerRole(uid: string): Promise<Role> {
  const snap = await db.collection("users").doc(uid).get();
  return (snap.data()?.role as Role) ?? "student";
}

/**
 * Top Admin เปลี่ยน role ของ user คนอื่น
 * - ห้าม downgrade bootstrap top admin
 * - ห้ามเปลี่ยน role ตัวเอง
 */
export const setUserRole = onCall(
  { region: REGION, cors: true },
  async (req) => {
    if (!req.auth) throw new HttpsError("unauthenticated", "ต้องเข้าสู่ระบบ");
    const callerUid = req.auth.uid;

    const callerRole = await getCallerRole(callerUid);
    if (callerRole !== "top_admin")
      throw new HttpsError("permission-denied", "เฉพาะ Top Admin เท่านั้น");

    const { targetUid, role } = req.data as { targetUid: string; role: Role };
    if (!targetUid || !["student", "admin", "top_admin"].includes(role))
      throw new HttpsError("invalid-argument", "ข้อมูลไม่ถูกต้อง");
    if (targetUid === callerUid)
      throw new HttpsError("failed-precondition", "ห้ามเปลี่ยนสิทธิ์ของตัวเอง");

    const targetRef = db.collection("users").doc(targetUid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists)
      throw new HttpsError("not-found", "ไม่พบผู้ใช้");

    const targetEmail = (targetSnap.data()?.email as string | undefined)?.toLowerCase();
    if (
      targetEmail === BOOTSTRAP_TOP_ADMIN_EMAIL.toLowerCase() &&
      role !== "top_admin"
    ) {
      throw new HttpsError("failed-precondition", "ห้ามลดสิทธิ์ Top Admin หลัก");
    }

    await db.runTransaction(async (tx) => {
      await assertNotInMaintenance(tx);
      const [actor, target] = await tx.getAll(db.doc("users/" + callerUid), targetRef);
      if (actor.data()?.role !== "top_admin") throw new HttpsError("permission-denied", "ไม่มีสิทธิ์");
      const before = target.data()!;
      tx.update(targetRef, { role, updatedAt: Date.now() });
      const log = db.collection("activityLogs").doc();
      tx.create(log, {id:log.id,type:"users",userId:callerUid,userName:actor.data()!.fullName || actor.data()!.email,timestamp:Date.now(),year:before.year,details:{path:targetRef.path,action:"update",target:before.fullName,changes:eventChanges("users",before,{...before,role})}});
    });
    await getAuth().setCustomUserClaims(targetUid, { role });
    return { ok: true };
  },
);

/**
 * Top Admin ลบ user ทั้งระบบได้
 * Admin ลบได้เฉพาะ student ในชั้นปีตัวเอง
 * ลบ Auth + users doc + checkins ของคนนั้น
 */
export const deleteUserAndCheckins = onCall(
  { region: REGION, cors: true, timeoutSeconds: 120 },
  async (req) => {
    if (!req.auth) throw new HttpsError("unauthenticated", "ต้องเข้าสู่ระบบ");
    const callerUid = req.auth.uid;
    const callerSnap = await db.collection("users").doc(callerUid).get();
    const caller = callerSnap.data();
    if (!caller) throw new HttpsError("not-found", "ไม่พบโปรไฟล์ผู้เรียก");

    const { targetUid } = req.data as { targetUid: string };
    if (!targetUid) throw new HttpsError("invalid-argument", "ขาด targetUid");
    if (targetUid === callerUid)
      throw new HttpsError("failed-precondition", "ห้ามลบตัวเอง");

    const targetRef = db.collection("users").doc(targetUid);
    const targetSnap = await targetRef.get();
    if (!targetSnap.exists) throw new HttpsError("not-found", "ไม่พบผู้ใช้");
    const target = targetSnap.data()!;

    if (
      (target.email as string | undefined)?.toLowerCase() ===
      BOOTSTRAP_TOP_ADMIN_EMAIL.toLowerCase()
    ) {
      throw new HttpsError("failed-precondition", "ห้ามลบ Top Admin หลัก");
    }

    if (["admin", "admin_teacher"].includes(caller.role)) {
      if (!["student", "admin_student"].includes(target.role) || target.year !== caller.year)
        throw new HttpsError("permission-denied", "Admin ลบได้เฉพาะนักเรียนในชั้นปีตัวเอง");
    } else if (caller.role !== "top_admin") {
      throw new HttpsError("permission-denied", "ไม่มีสิทธิ์");
    }

    // ลบ checkins ของ user เป็น batch
    const batchSize = 400;
    while (true) {
      const q = await db
        .collection("checkins")
        .where("userId", "==", targetUid)
        .limit(batchSize)
        .get();
      if (q.empty) break;
      await db.runTransaction(async (tx) => {
        await assertNotInMaintenance(tx);
        q.docs.forEach((d) => tx.delete(d.ref));
      });
      if (q.size < batchSize) break;
    }

    await db.runTransaction(async (tx) => {
      await assertNotInMaintenance(tx);
      const [actor, latest] = await tx.getAll(db.doc("users/" + callerUid), targetRef);
      const before = latest.data();
      if (!before) return;
      const a = actor.data();
      if (!a || !(a.role === "top_admin" || (["admin", "admin_teacher"].includes(a.role) && a.year === before.year && ["student", "admin_student"].includes(before.role)))) throw new HttpsError("permission-denied", "ไม่มีสิทธิ์");
      tx.delete(targetRef);
      const log = db.collection("activityLogs").doc();
      tx.create(log, {id:log.id,type:"users",userId:callerUid,userName:a.fullName || a.email,timestamp:Date.now(),year:before.year,details:{path:targetRef.path,action:"delete",target:before.fullName,changes:eventChanges("users",before,undefined)}});
    });
    try {
      await getAuth().deleteUser(targetUid);
    } catch (e) {
      console.warn("Auth deleteUser failed (อาจไม่มีอยู่แล้ว)", e);
    }
    return { ok: true };
  },
);
