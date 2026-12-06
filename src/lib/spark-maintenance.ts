"use client";
import { collection, getDocs, limit, query, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase';

export async function cleanupExpired() {
  let removed=0;
  for(const [name,field,cutoff]of [['activityLogs','timestamp',Date.now()-15*86400000],['notifications','expiresAt',Date.now()],['notificationReads','expiresAt',Date.now()]] as const) {
    // shortcut: at most 200 documents per collection per hour/visit; a large backlog needs more visits.
    const page=await getDocs(query(collection(db(),name),where(field,'<=',cutoff),limit(200)));
    const batch=writeBatch(db());page.docs.forEach(d=>batch.delete(d.ref));
    if(!page.empty)await batch.commit();
    removed+=page.size;
  }
  return removed;
}
export async function deleteStudentProjections(uid:string, year?:number) {
  for(const [name,field]of [['notifications','uid'],['conductStudentEntries','studentUid'],['notificationReads','uid']] as const) {
    while(true) {
      const page=await getDocs(query(collection(db(),name),where(field,'==',uid),...(year?[where('year','==',year)]:[]),limit(100)));
      if(page.empty)break;
      const batch=writeBatch(db());page.docs.forEach(d=>batch.delete(d.ref));await batch.commit();
    }
  }
}
