"use client";
import { doc, getDocFromServer, runTransaction } from 'firebase/firestore';
import { auth, db } from './firebase';
import { canAdjust, nextConductScore } from '../../functions/src/conduct-policy';

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const validThreshold = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100;
function uid() {
  const value = auth().currentUser?.uid;
  if (!value) throw Error('กรุณาเข้าสู่ระบบ');
  return value;
}
export async function adjustConduct(input: {requestId: string; periodId: string; studentUid: string; delta: number; reason: string; showActor: boolean; reversesEntryId?: string}, attempt = 0): Promise<{entryId:string;score:number}> {
  const actorUid = uid(), {requestId, ...payload} = {...input, reason: input.reason.trim()};
  if (![requestId, input.periodId, input.studentUid].every(validId) || !payload.reason || payload.reason.length > 1000 || typeof input.showActor !== 'boolean') throw Error('ข้อมูลการปรับคะแนนไม่ถูกต้อง');
  if (input.reversesEntryId && requestId !== 'undo_'+input.reversesEntryId || !input.reversesEntryId && requestId.startsWith('undo_')) throw Error('รหัสยกเลิกไม่ถูกต้อง');
  let observedVersion: string | null = null;
  return runTransaction(db(), async tx => {
    const refs = ['users/'+actorUid, 'users/'+input.studentUid, 'config/conduct', 'conductPeriods/'+input.periodId, 'conductBalances/'+input.periodId+'_'+input.studentUid, 'conductEntries/'+requestId, 'config/maintenance'].map(p => doc(db(), p));
    const [actorDoc, targetDoc, cfg, period, balance, existing, maintenance] = await Promise.all(refs.map(r => tx.get(r)));
    if (maintenance.data()?.active) throw Error('ผู้ดูแลกำลังจัดการข้อมูล ระบบพักการบันทึก');
    const actor = actorDoc.data(), target = targetDoc.data();
    if (!actor || !target || !canAdjust(actor, target)) throw Error('ไม่มีสิทธิ์ปรับคะแนนนักเรียนคนนี้');
    if (existing.exists()) {
      const old = existing.data();
      if (old.actorUid !== actorUid || Object.entries(payload).some(([k,v]) => old.request?.[k] !== v)) throw Error('รหัสรายการนี้ถูกใช้กับข้อมูลอื่นแล้ว');
      return {entryId:requestId, score:old.after};
    }
    if (cfg.data()?.activePeriodId !== input.periodId || period.data()?.status !== 'open') throw Error('รอบคะแนนเปลี่ยนแล้ว กรุณารีเฟรช');
    if (input.reversesEntryId) {
      const original=(await tx.get(doc(db(),'conductEntries/'+input.reversesEntryId))).data();
      if (!original || original.reversesEntryId || original.periodId!==input.periodId || original.studentUid!==input.studentUid || payload.delta!==-original.delta || payload.showActor!==original.showActor) throw Error('รายการยกเลิกไม่ถูกต้อง');
    }
    observedVersion = balance.data()?.lastEntryId ?? '';
    const before = balance.data()?.score ?? 100, score = nextConductScore(before, input.delta);
    const now = Date.now(), actorName = actor.fullName || actor.email;
    const publicEntry = {id:requestId, ...payload, year:target.year, before, after:score, createdAt:now, ...(input.showActor ? {actorName} : {})};
    tx.set(refs[5], {...publicEntry, actorUid, actorName, request:payload});
    tx.set(doc(db(), 'conductStudentEntries/'+requestId), publicEntry);
    tx.set(refs[4], {periodId:input.periodId, studentUid:input.studentUid, year:target.year, score, updatedAt:now, lastEntryId:requestId});
    tx.set(doc(db(), 'notifications/conduct_'+requestId+'_'+input.studentUid), {uid:input.studentUid, entryId:requestId, year:target.year, type:'conduct', title:'ปรับคะแนนความประพฤติ', body:(input.delta>0?'+':'')+input.delta+' คะแนน: '+payload.reason, target:'/student/duty', createdAt:now, expiresAt:now+30*86400000, readAt:null});
    tx.set(doc(db(), 'activityLogs/conduct_'+requestId), {id:'conduct_'+requestId, type:'conductEntries', userId:actorUid, userName:actorName, timestamp:now, year:target.year, details:{path:'conductEntries/'+requestId, action:'create', target:input.studentUid, reason:payload.reason, changes:{score:{before,after:score},showActor:{before:null,after:input.showActor}}}});
    return {entryId:requestId, score};
  }).catch(async error => {
    // Rules can reject a stale balance before the SDK receives its transaction-conflict response.
    if (error.code === 'permission-denied' && observedVersion !== null && attempt < 2) {
      const current = await getDocFromServer(doc(db(), 'conductBalances/'+input.periodId+'_'+input.studentUid));
      if ((current.data()?.lastEntryId ?? '') !== observedVersion) return adjustConduct(input, attempt + 1);
    }
    throw error;
  });
}
export async function startConductPeriod(input:{requestId:string; label:string; maxDeductionsByYear:Record<string,number>}, onlyIfMissing=false) {
  const actorUid = uid();
  if (!validId(input.requestId) || !input.label.trim() || input.label.trim().length > 100 || ![1,2,3,4,5].every(y => validThreshold(input.maxDeductionsByYear[y]))) throw Error('ชื่อรอบหรือเกณฑ์ไม่ถูกต้อง');
  return runTransaction(db(), async tx => {
    const cfgRef=doc(db(),'config/conduct'), ref=doc(db(),'conductPeriods/'+input.requestId);
    const [actor,cfg,old,maintenance]=await Promise.all([tx.get(doc(db(),'users/'+actorUid)),tx.get(cfgRef),tx.get(ref),tx.get(doc(db(),'config/maintenance'))]);
    if (onlyIfMissing && cfg.data()?.activePeriodId) return {periodId:cfg.data()!.activePeriodId};
    if (actor.data()?.role!=='top_admin' && !(onlyIfMissing && ['admin','admin_teacher'].includes(actor.data()?.role))) throw Error('ไม่มีสิทธิ์เปิดรอบคะแนน');
    if (maintenance.data()?.active) throw Error('ระบบพักการบันทึก');
    const limits=Object.fromEntries([1,2,3,4,5].map(y=>[String(y),input.maxDeductionsByYear[y]]));
    if (old.exists()) {
      if (old.data().createdBy!==actorUid || old.data().label!==input.label.trim() || JSON.stringify(old.data().initialThresholds)!==JSON.stringify(limits)) throw Error('รหัสรายการถูกใช้แล้ว');
      return {periodId:input.requestId};
    }
    const now=Date.now();
    if (cfg.data()?.activePeriodId) tx.update(doc(db(),'conductPeriods/'+cfg.data()!.activePeriodId),{status:'closed',closedAt:now});
    tx.set(ref,{id:input.requestId,label:input.label.trim(),status:'open',maxDeductionsByYear:limits,initialThresholds:limits,createdBy:actorUid,createdByName:actor.data()!.fullName||actor.data()!.email,createdAt:now});
    tx.set(cfgRef,{activePeriodId:input.requestId});
    tx.set(doc(db(),'activityLogs/period_'+input.requestId),{id:'period_'+input.requestId,type:'conductPeriods',userId:actorUid,userName:actor.data()!.fullName||actor.data()!.email,timestamp:now,year:actor.data()!.year,details:{path:ref.path,action:'create',target:input.label.trim(),reason:'',changes:{status:{before:null,after:'open'}}}});
    return {periodId:input.requestId};
  });
}
export async function setConductThreshold(input:{periodId:string; year:number; maxDeduction:number}) {
  const actorUid=uid();
  if (!validId(input.periodId) || ![1,2,3,4,5].includes(input.year) || !validThreshold(input.maxDeduction)) throw Error('เกณฑ์ไม่ถูกต้อง');
  await runTransaction(db(),async tx=>{
    const ref=doc(db(),'conductPeriods/'+input.periodId);
    const [actor,cfg,period,maintenance]=await Promise.all([tx.get(doc(db(),'users/'+actorUid)),tx.get(doc(db(),'config/conduct')),tx.get(ref),tx.get(doc(db(),'config/maintenance'))]);
    if (actor.data()?.role!=='top_admin') throw Error('ไม่มีสิทธิ์เปลี่ยนเกณฑ์');
    if (maintenance.data()?.active) throw Error('ระบบพักการบันทึก');
    if (cfg.data()?.activePeriodId!==input.periodId || period.data()?.status!=='open') throw Error('รอบนี้ปิดแล้ว');
    tx.update(ref,{['maxDeductionsByYear.'+input.year]:input.maxDeduction,updatedAt:Date.now(),updatedBy:actorUid});
    const id=crypto.randomUUID();
    tx.set(doc(db(),'activityLogs/'+id),{id,type:'conductPeriods',userId:actorUid,userName:actor.data()!.fullName||actor.data()!.email,timestamp:Date.now(),year:input.year,details:{path:ref.path,action:'update',target:period.data()!.label,reason:'',changes:{maxDeduction:{before:period.data()!.maxDeductionsByYear[input.year],after:input.maxDeduction}}}});
  });
}

export async function ensureConductPeriod() {
  const current = await getDocFromServer(doc(db(),'config/conduct'));
  if (current.data()?.activePeriodId) return {periodId:current.data()!.activePeriodId};
  try { return await startConductPeriod({requestId:'initial-term',label:'เทอมปัจจุบัน',maxDeductionsByYear:{1:20,2:20,3:20,4:20,5:20}},true); }
  catch(error) {
    const cfg=await getDocFromServer(doc(db(),'config/conduct'));
    if(cfg.data()?.activePeriodId)return {periodId:cfg.data()!.activePeriodId};
    throw error;
  }
}
export async function reverseConduct(entryId:string) {
  if(!validId(entryId)||entryId.startsWith('undo_'))throw Error('รายการไม่ถูกต้อง');
  const original=(await getDocFromServer(doc(db(),'conductEntries/'+entryId))).data();
  if(!original)throw Error('ไม่พบรายการ');
  return adjustConduct({requestId:'undo_'+entryId,periodId:original.periodId,studentUid:original.studentUid,delta:-original.delta,reason:'ยกเลิกรายการ: '+original.reason.slice(0,950),showActor:original.showActor,reversesEntryId:entryId});
}
