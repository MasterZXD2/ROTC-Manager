"use client";
import { collection, doc, getDocFromServer, getDocs, query, where } from 'firebase/firestore';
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
  const saved = (await getDocFromServer(doc(db(), 'trafficRotationStates/year'+year))).data();
  if (saved?.enabled && saved.checks && validDay(saved.nextDay) && saved.nextDay > today) return;
  const live=await groupQueue(year);
  for(let count=0;count<370;count++) {
    const progressed=await runTransaction(db(),async tx=>{
      const stateRef=doc(db(),'trafficRotationStates/year'+year), cfgRef=doc(db(),'yearConfigs/year'+year);
      const [stateDoc,cfg,maintenance]=await Promise.all([tx.get(stateRef),tx.get(cfgRef),tx.get(doc(db(),'config/maintenance'))]);
      if(maintenance.data()?.active)throw Error('ระบบพักการบันทึก');
      if(!cfg.data()?.autoRotateEnabled)return false;
      const state=stateDoc.data();
      if(!state?.enabled||!validDay(state.nextDay)||!Array.isArray(state.queue)||!Array.isArray(state.holidays))throw Error('ไม่พบสถานะเวร กรุณาปิดแล้วเลือกวันเริ่มใหม่');
      if(state.nextDay>today) {
        if(!state.checks) {
          const ref=doc(db(),'dutyDays/'+today+'_'+year),saved=await tx.get(ref),d=saved.data();
          const index=live.findIndex(g=>g.id===d?.group?.id);
          const checks=Object.fromEntries(live.slice(0,Math.max(0,index)).map(g=>[g.id,'pass']));
          if(d?.group&&d.status)checks[d.group.id]=d.status;
          const available=live.filter(g=>!checks[g.id]);
          tx.update(stateRef,{checks,updatedAt:Date.now(),...(d?.status?{cursor:Math.max(0,live.findIndex(g=>g.id===available[0]?.id))}:{})});
          if(d)tx.update(ref,{checks,...(d.status?{group:available[0]??null,nextGroup:available[1]??null,manualAdvanced:true,status:null,closedAt:null}: {})});
        }
        return false;
      }
      const day=state.nextDay, previousDay=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
      const dayRef=doc(db(),'dutyDays/'+day+'_'+year), previousRef=doc(db(),'dutyDays/'+previousDay+'_'+year);
      const [current,previousDoc]=await Promise.all([tx.get(dayRef),tx.get(previousRef)]);
      if(current.exists()) {
        if(current.data().manualAdvanced) {tx.update(stateRef,{nextDay:nextDay(day),updatedAt:Date.now()});return true;}
        throw Error('สถานะเวรไม่ตรงกับวันที่บันทึก กรุณาตรวจข้อมูล');
      }
      let queue=state.queue as GroupDoc[],cursor=state.cursor as number,holidays=state.holidays as string[];
      if(day===today) {
        const oldNext=queue[cursor%Math.max(queue.length,1)]?.id;
        queue=live; cursor=Math.max(0,queue.findIndex(g=>g.id===oldNext));holidays=cfg.data()?.holidayDates??[];
      }
      const previous=previousDoc.data(), now=Date.now();
      const checks={...(state.checks??Object.fromEntries(queue.filter(g=>g.checkStatus).map(g=>[g.id,g.checkStatus])))};
      if(previous?.group&&!previous.manualAdvanced)checks[previous.group.id]=previous.status??'pass';
      if(chooseDuty(day,holidays,queue,cursor).group) {
        if(queue.every(g=>checks[g.id])){for(const id of Object.keys(checks))delete checks[id];cursor=0;}
        for(let i=0;i<queue.length&&checks[queue[cursor%queue.length].id];i++)cursor=(cursor+1)%queue.length;
      }
      const choice=chooseDuty(day,holidays,queue,cursor);
      if(previous?.group&&!previous.closedAt&&!previous.manualAdvanced) {
        const status=previous.status??'pass',checkedBy=previous.checkedBy??'system',checkedByName=previous.checkedByName??'ระบบอัตโนมัติ';
        tx.update(previousRef,{status,closedAt:now,checkedBy,checkedByName});
        const id=previousDay+'_'+previous.group.id;
        tx.set(doc(db(),'dutyLogs/'+id),{id,groupId:previous.group.id,groupNumber:previous.group.number,year,dayKey:previousDay,members:previous.group.members??[],checkStatus:status,checkedBy,checkedByName,checkedAt:previous.checkedAt??now,source:previous.source??'automatic'});
      }
      const upcoming=[...queue.slice(choice.cursor),...queue.slice(0,choice.cursor)].find(g=>g.id!==choice.group?.id&&!checks[g.id])??queue[choice.cursor]??null;
      tx.set(dayRef,{checks,manualAdvanced:false,id:day+'_'+year,year,dayKey:day,dayStart:Date.parse(day+'T00:00:00+07:00'),group:choice.group,nextGroup:upcoming,status:null,closedAt:choice.group?null:now,source:'automatic',createdAt:now});
      tx.set(stateRef,{...state,checks,queue,holidays,cursor:choice.cursor,nextDay:nextDay(day),updatedAt:now});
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
    const [actor,cfg,state,existing,maintenance]=await Promise.all([tx.get(doc(db(),'users/'+uid)),tx.get(cfgRef),tx.get(stateRef),tx.get(doc(db(),'dutyDays/'+today+'_'+year)),tx.get(doc(db(),'config/maintenance'))]);
    const a=actor.data();
    if(!a||!(a.role==='top_admin'||(['admin','admin_teacher','admin_student'].includes(a.role)&&a.year===year)))throw Error('ไม่มีสิทธิ์ตั้งค่าปีนี้');
    if(maintenance.data()?.active)throw Error('ระบบพักการบันทึก');
    if(enabled&&!state.data()?.enabled) {
      if(fromDay<today&&!state.exists())throw Error('วันเริ่มต้องไม่ย้อนหลัง');

      if(!queue.length)throw Error('สร้างกลุ่มก่อนเปิดอัตโนมัติ');
      if(new TextEncoder().encode(JSON.stringify(queue)).length>700000)throw Error('รายชื่อกลุ่มใหญ่เกินขนาดที่บันทึกได้');
      tx.set(stateRef,{...state.data(),year,enabled:true,nextDay:existing.exists()?nextDay(today):(state.exists()?today:fromDay),queue,holidays:holidayDates,cursor:existing.exists()?(state.data()?.cursor??0):Math.max(0,queue.findIndex(g=>state.data()?.checks?!state.data()!.checks[g.id]:!g.checkStatus)),checks:state.data()?.checks??Object.fromEntries(queue.filter(g=>g.checkStatus).map(g=>[g.id,g.checkStatus])),updatedAt:Date.now()});
    }else if(!enabled&&state.exists())tx.update(stateRef,{enabled:false,updatedAt:Date.now()});
    tx.set(cfgRef,{...cfg.data(),year,passingPercent:cfg.data()?.passingPercent??80,autoRotateEnabled:enabled,autoRotateFromDay:state.data()?.enabled?cfg.data()?.autoRotateFromDay??fromDay:fromDay,holidayDates:[...new Set(holidayDates)].sort(),autoRotateError:null,updatedBy:uid,updatedAt:Date.now()});
  });
  if(enabled)await advanceDutyYear(year);
}
export async function markDutyDay(input:{year:number;dayKey:string;groupId:string;status:'pass'|'fail'|null}) {
  return applyDutyCheck(input);
}
export async function resetDutyChecks(year:number, checks:Record<string,unknown>) {
  if(!auth().currentUser?.uid||![1,2,3,4,5].includes(year))throw Error('ชั้นปีหรือผู้ใช้ไม่ถูกต้อง');
  const live = await groupQueue(year);
  // Restore the first group first, so later clears do not announce intermediate turns.
  const ids = [...Object.keys(checks)].sort((a,b)=>live.findIndex(g=>g.id===a)-live.findIndex(g=>g.id===b));
  for (const groupId of ids) await applyDutyCheck({year,dayKey:todayKeyBangkok(),groupId,status:null},live);
}
async function applyDutyCheck(input:{year:number;dayKey:string;groupId:string;status:'pass'|'fail'|null},live?:GroupDoc[]) {
  const {year,dayKey,groupId,status}=input,uid=auth().currentUser?.uid;
  if(!uid||![1,2,3,4,5].includes(year)||dayKey!==todayKeyBangkok()||!['pass','fail',null].includes(status))throw Error('เวรหรือผลตรวจไม่ถูกต้อง');
  const queue=live??await groupQueue(year);
  await runTransaction(db(),async tx=>{
    const ref=doc(db(),'dutyDays/'+dayKey+'_'+year),stateRef=doc(db(),'trafficRotationStates/year'+year);
    const [actor,day,state,target]=await Promise.all([tx.get(doc(db(),'users/'+uid)),tx.get(ref),tx.get(stateRef),tx.get(doc(db(),'groups/'+groupId))]);
    const a=actor.data(),d=day.data(),g=target.data();
    if(!a||!(a.role==='top_admin'||(['admin','admin_teacher','admin_student'].includes(a.role)&&a.year===year)))throw Error('ไม่มีสิทธิ์ตรวจเวร');
    if(!state.exists()||!g||g.year!==year)throw Error('ไม่พบเวรหรือกลุ่ม');
    const now=Date.now(),name=a.fullName||a.email,checks={...(state.data()?.checks??d?.checks??{})};
    if(status)checks[groupId]=status;else delete checks[groupId];
    const available=queue.filter(g=>!checks[g.id]),group=available[0]??null,nextGroup=available[1]??null;
    const update={group,nextGroup,checks,manualAdvanced:!!d?.manualAdvanced||d?.group?.id!==group?.id,status:null,closedAt:null,checkedBy:null,checkedByName:null,checkedAt:null,source:'manual'};
    if(d)tx.update(ref,update);else tx.set(ref,{...update,id:dayKey+'_'+year,year,dayKey,dayStart:Date.parse(dayKey+'T00:00:00+07:00'),createdAt:now});
    const cursor=group?queue.findIndex(g=>g.id===group.id):0;
    tx.update(stateRef,{checks,queue,cursor:update.manualAdvanced?cursor:(cursor+1)%Math.max(queue.length,1),updatedAt:now});
    const id=dayKey+'_'+groupId;
    if(status)tx.set(doc(db(),'dutyLogs/'+id),{id,groupId,groupNumber:g.number,year,dayKey,members:g.members??[],checkStatus:status,checkedBy:uid,checkedByName:name,checkedAt:now,source:'manual'});
    else tx.delete(doc(db(),'dutyLogs/'+id));
  });
}
