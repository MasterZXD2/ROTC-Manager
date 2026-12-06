"use client";
import { useEffect, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { useAuth } from '@/lib/auth-context';
import { db } from '@/lib/firebase';
import { advanceDutyYear } from '@/lib/duty-actions';
import { ensureConductPeriod } from '@/lib/conduct-actions';
import { cleanupExpired } from '@/lib/spark-maintenance';
import { todayKeyBangkok } from '@/lib/utils';

const attempts = new Map<string, {nextRun:number; lastCleanup:number; day:string}>();
export function SparkMaintenance() {
  const {userDoc}=useAuth();
  const [error,setError]=useState('');
  useEffect(()=>{
    setError('');
    if(!userDoc||!['top_admin','admin_teacher','admin','admin_student'].includes(userDoc.role))return;
    let stopped=false,busy=false;
    const key='rotc-maintenance:'+userDoc.uid+':'+userDoc.role+':'+userDoc.year;
    const perform=async()=>{
      if(stopped||busy||document.visibilityState==='hidden')return;
      let state=attempts.get(key)??{nextRun:0,lastCleanup:0,day:''};
      try { const stored=JSON.parse(localStorage.getItem(key)??'null'); if(stored && Number.isFinite(stored.nextRun) && stored.nextRun>state.nextRun)state=stored; } catch { /* Private browsing can disable storage. */ }
      const day=todayKeyBangkok();
      if(state.day===day && Date.now()<state.nextRun)return;
      busy=true;
      state={...state,day,nextRun:Date.now()+300000};
      const save=()=>{attempts.set(key,state);try{localStorage.setItem(key,JSON.stringify(state));}catch{/* Per-tab cooldown still applies. */}};
      save();
      try {
        if((await getDocFromServer(doc(db(),'config/maintenance'))).data()?.active)return;
        if(userDoc.role!=='admin_student')await ensureConductPeriod();
        const years=userDoc.role==='top_admin'?[1,2,3,4,5]:[userDoc.year];
        for(const year of years) {
          const cfg=await getDocFromServer(doc(db(),'yearConfigs/year'+year));
          if(cfg.data()?.autoRotateEnabled)await advanceDutyYear(year);
        }
        if(userDoc.role==='top_admin'&&Date.now()-state.lastCleanup>3600000){await cleanupExpired();state.lastCleanup=Date.now();}
        if(!stopped)setError('');
      }catch(e){
        if((e as {code?:string})?.code==='resource-exhausted')state.nextRun=Date.now()+3600000;
        if(!stopped)setError(e instanceof Error?e.message:'ประมวลผลไม่สำเร็จ');
      }
      finally{save();busy=false;}
    };
    const run=()=>navigator.locks
      ? navigator.locks.request(key,{ifAvailable:true},lock=>lock?perform():Promise.resolve())
      : perform();
    void run(); const timer=setInterval(run,300000);
    document.addEventListener('visibilitychange',run);
    return()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',run);};
  },[userDoc?.uid,userDoc?.role,userDoc?.year]);
  return error?<div role="alert" className="border-b bg-amber-50 p-3 text-sm text-amber-950">ประมวลผลเวร/ล้างประวัติยังไม่สำเร็จ: {error} · ระบบจะพักก่อนลองใหม่อัตโนมัติ</div>:null;
}
