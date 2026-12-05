"use client";
import { collection, doc, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from './firebase';
import { runTransaction } from './audited-firestore';
import { chooseDuty, nextDay } from '../../functions/src/duty-policy';
import { todayKeyBangkok } from './utils';
import type { GroupDoc } from './types';

function validDay(day:string) { return typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day; }
async function groupQueue(year:number) {
  const snapshot=await getDocs(query(collection(db(),'groups'),where('year','==',year)));
  return snapshot.docs.map(d=>({ ...d.data(), id:d.id } as GroupDoc)).sort((a,b)=>(a.order??a.number)-(b.order??b.number)||a.id.localeCompare(b.id));
}
export async function advanceDutyYear(year:number, today=todayKeyBangkok()) {
  if(![1,2,3,4,5].includes(year)||!validDay(today))throw Error('ชั้นปีหรือวันไม่ถูกต้อง');
  const live=await groupQueue(year);
  for(let count=0;count<370;count++) {
    const progressed=await runTransaction(db(),async tx=>{
      const stateRef=doc(db(),'trafficRotationStates/year'+year), cfgRef=doc(db(),'yearConfigs/year'+year);
      const [stateDoc,cfg,maintenance]=await Promise.all([tx.get(stateRef),tx.get(cfgRef),tx.get(doc(db(),'config/maintenance'))]);
      if(maintenance.data()?.active)throw Error('ระบบพักการบันทึก');
      if(!cfg.data()?.autoRotateEnabled)return false;
      const state=stateDoc.data();
      if(!state?.enabled||!validDay(state.nextDay)||!Array.isArray(state.queue)||!Array.isArray(state.holidays))throw Error('ไม่พบสถานะเวร กรุณาปิดแล้วเลือกวันเริ่มใหม่');
      if(state.nextDay>today)return false;
      const day=state.nextDay, previousDay=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
      const dayRef=doc(db(),'dutyDays/'+day+'_'+year), previousRef=doc(db(),'dutyDays/'+previousDay+'_'+year);
      const [current,previousDoc]=await Promise.all([tx.get(dayRef),tx.get(previousRef)]);
      if(current.exists())throw Error('สถานะเวรไม่ตรงกับวันที่บันทึก กรุณาตรวจข้อมูล');
      let queue=state.queue as GroupDoc[],cursor=state.cursor as number,holidays=state.holidays as string[];
      if(day===today) {
        const oldNext=queue[cursor%Math.max(queue.length,1)]?.id;
        queue=live; cursor=Math.max(0,queue.findIndex(g=>g.id===oldNext));holidays=cfg.data()?.holidayDates??[];
      }
      const previous=previousDoc.data(), now=Date.now(), choice=chooseDuty(day,holidays,queue,cursor);
      if(previous?.group&&!previous.closedAt) {
        const status=previous.status??'pass',checkedBy=previous.checkedBy??'system',checkedByName=previous.checkedByName??'ระบบอัตโนมัติ';
        tx.update(previousRef,{status,closedAt:now,checkedBy,checkedByName});
        const id=previousDay+'_'+previous.group.id;
        tx.set(doc(db(),'dutyLogs/'+id),{id,groupId:previous.group.id,groupNumber:previous.group.number,year,dayKey:previousDay,members:previous.group.members??[],checkStatus:status,checkedBy,checkedByName,checkedAt:previous.checkedAt??now,source:previous.source??'automatic'});
      }
      tx.set(dayRef,{id:day+'_'+year,year,dayKey:day,dayStart:Date.parse(day+'T00:00:00+07:00'),group:choice.group,nextGroup:queue[choice.cursor]??null,status:null,closedAt:choice.group?null:now,source:'automatic',createdAt:now});
      tx.set(stateRef,{...state,queue,holidays,cursor:choice.cursor,nextDay:nextDay(day),updatedAt:now});
      return true;
    });
    if(!progressed)return;
  }
  throw Error('เวรขาดช่วงเกินหนึ่งปี กรุณาตรวจข้อมูลก่อนทำต่อ');
}
export async function configureDutyRotation(input:{year:number;enabled:boolean;fromDay:string;holidayDates:string[]}) {
  const {year,enabled,fromDay,holidayDates}=input,uid=auth().currentUser?.uid,today=todayKeyBangkok();
  if(!uid||![1,2,3,4,5].includes(year)||typeof enabled!=='boolean'||!validDay(fromDay)||holidayDates.length>366||!holidayDates.every(validDay))throw Error('ข้อมูลตั้งค่าไม่ถูกต้อง');
  const queue=await groupQueue(year);
  await runTransaction(db(),async tx=>{
    const cfgRef=doc(db(),'yearConfigs/year'+year),stateRef=doc(db(),'trafficRotationStates/year'+year);
    const [actor,cfg,state,existing,maintenance]=await Promise.all([tx.get(doc(db(),'users/'+uid)),tx.get(cfgRef),tx.get(stateRef),tx.get(doc(db(),'dutyDays/'+fromDay+'_'+year)),tx.get(doc(db(),'config/maintenance'))]);
    const a=actor.data();
    if(!a||!(a.role==='top_admin'||(['admin','admin_teacher'].includes(a.role)&&a.year===year)))throw Error('ไม่มีสิทธิ์ตั้งค่าปีนี้');
    if(maintenance.data()?.active)throw Error('ระบบพักการบันทึก');
    if(enabled&&!state.data()?.enabled) {
      if(fromDay<today)throw Error('วันเริ่มต้องไม่ย้อนหลัง');
      if(existing.exists())throw Error('วันนี้มีเวรที่ล็อกไว้แล้ว เลือกวันเริ่มถัดไป');
      if(!queue.length)throw Error('สร้างกลุ่มก่อนเปิดอัตโนมัติ');
      if(new TextEncoder().encode(JSON.stringify(queue)).length>700000)throw Error('รายชื่อกลุ่มใหญ่เกินขนาดที่บันทึกได้');
      tx.set(stateRef,{year,enabled:true,nextDay:fromDay,queue,holidays:holidayDates,cursor:Math.max(0,queue.findIndex(g=>!g.checkStatus)),updatedAt:Date.now()});
    }else if(!enabled&&state.exists())tx.update(stateRef,{enabled:false,updatedAt:Date.now()});
    tx.set(cfgRef,{...cfg.data(),year,passingPercent:cfg.data()?.passingPercent??80,autoRotateEnabled:enabled,autoRotateFromDay:state.data()?.enabled?cfg.data()?.autoRotateFromDay??fromDay:fromDay,holidayDates:[...new Set(holidayDates)].sort(),autoRotateError:null,updatedBy:uid,updatedAt:Date.now()});
  });
  if(enabled)await advanceDutyYear(year);
}
export async function markDutyDay(input:{year:number;dayKey:string;groupId:string;status:'pass'|'fail'|null}) {
  const {year,dayKey,groupId,status}=input,uid=auth().currentUser?.uid;
  if(!uid||![1,2,3,4,5].includes(year)||dayKey!==todayKeyBangkok()||!['pass','fail',null].includes(status))throw Error('เวรหรือผลตรวจไม่ถูกต้อง');
  await runTransaction(db(),async tx=>{
    const ref=doc(db(),'dutyDays/'+dayKey+'_'+year);
    const [actor,cfg,day]=await Promise.all([tx.get(doc(db(),'users/'+uid)),tx.get(doc(db(),'yearConfigs/year'+year)),tx.get(ref)]);
    const a=actor.data(),d=day.data();
    if(!a||!(a.role==='top_admin'||(['admin','admin_teacher','admin_student'].includes(a.role)&&a.year===year)))throw Error('ไม่มีสิทธิ์ตรวจเวร');
    if(!cfg.data()?.autoRotateEnabled||d?.group?.id!==groupId||d.closedAt)throw Error('ไม่ใช่เวรปัจจุบัน');
    const now=Date.now(),name=a.fullName||a.email;
    tx.update(ref,{status,checkedBy:status?uid:null,checkedByName:status?name:null,checkedAt:status?now:null,source:status?'manual':'automatic'});
    const id=dayKey+'_'+groupId;
    if(status)tx.set(doc(db(),'dutyLogs/'+id),{id,groupId,groupNumber:d.group.number,year,dayKey,members:d.group.members??[],checkStatus:status,checkedBy:uid,checkedByName:name,checkedAt:now,source:'manual'});
    else tx.delete(doc(db(),'dutyLogs/'+id));
  });
}
