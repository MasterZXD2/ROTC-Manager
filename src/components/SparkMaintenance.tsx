"use client";
import { useEffect, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { useAuth } from '@/lib/auth-context';
import { db } from '@/lib/firebase';
import { advanceDutyYear } from '@/lib/duty-actions';
import { ensureConductPeriod } from '@/lib/conduct-actions';
import { cleanupExpired } from '@/lib/spark-maintenance';
export function SparkMaintenance() {
  const {userDoc}=useAuth();
  const [error,setError]=useState('');
  useEffect(()=>{
    setError('');
    if(!userDoc||!['top_admin','admin_teacher','admin','admin_student'].includes(userDoc.role))return;
    let stopped=false,busy=false,lastCleanup=0;
    const run=async()=>{
      if(stopped||busy||document.visibilityState==='hidden')return;
      busy=true;
      try {
        if((await getDocFromServer(doc(db(),'config/maintenance'))).data()?.active)return;
        if(userDoc.role!=='admin_student')await ensureConductPeriod();
        const years=userDoc.role==='top_admin'?[1,2,3,4,5]:[userDoc.year];
        for(const year of years) {
          const cfg=await getDocFromServer(doc(db(),'yearConfigs/year'+year));
          if(cfg.data()?.autoRotateEnabled)await advanceDutyYear(year);
        }
        if(userDoc.role==='top_admin'&&Date.now()-lastCleanup>3600000){await cleanupExpired();lastCleanup=Date.now();}
        if(!stopped)setError('');
      }catch(e){if(!stopped)setError(e instanceof Error?e.message:'ประมวลผลไม่สำเร็จ');}
      finally{busy=false;}
    };
    void run(); const timer=setInterval(run,300000);
    document.addEventListener('visibilitychange',run);
    return()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',run);};
  },[userDoc?.uid,userDoc?.role,userDoc?.year]);
  return error?<div role="alert" className="border-b bg-amber-50 p-3 text-sm text-amber-950">ประมวลผลเวร/ล้างประวัติยังไม่สำเร็จ: {error} · เปิดหน้านี้อีกครั้งเพื่อลองใหม่</div>:null;
}
