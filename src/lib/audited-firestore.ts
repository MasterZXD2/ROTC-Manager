"use client";
import * as fs from 'firebase/firestore';
import { auth } from './firebase';
import { AUDITED_COLLECTIONS, eventChanges } from '../../functions/src/event-policy';

type Write = {method:'set'|'update'|'delete'; args:any[]};
function applyData(before:fs.DocumentData|undefined, write:Write):fs.DocumentData|undefined {
  if(write.method==='delete') return undefined;
  const patch=write.args[1], merge=write.method==='update'||write.args[2]?.merge;
  const result=merge?{...before}:{};
  for(const [key,value]of Object.entries(patch)) {
    if(value instanceof fs.FieldValue) {
      if(value.isEqual(fs.deleteField())) delete result[key];
      else if(value.isEqual(fs.serverTimestamp())) result[key]=Date.now();
    } else result[key]=value;
  }
  return result;
}
// App mutations and their audit records commit together. Console/API writes have no server trigger on Spark.
export const runTransaction:typeof fs.runTransaction = async (database, action, options) => fs.runTransaction(database,async raw=>{
  const writes:Write[]=[];
  const tx=new Proxy(raw,{get(target,key){
    if(['set','update','delete'].includes(String(key)))return (...args:any[])=>{writes.push({method:key as Write['method'],args});return tx;};
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});
  const result=await action(tx);
  const uid=auth().currentUser?.uid;
  const tracked=writes.filter(w=>w.args[0].path.split('/').length===2&&AUDITED_COLLECTIONS.includes(w.args[0].parent.id));
  let profile=uid&&tracked.length?(await raw.get(fs.doc(database,'users/'+uid))).data():null;
  const previous=new Map<string,fs.DocumentData|undefined>();
  for(const write of tracked) if(!previous.has(write.args[0].path)) previous.set(write.args[0].path,(await raw.get(write.args[0] as fs.DocumentReference)).data());
  if(!profile&&uid)profile=tracked.filter(w=>w.args[0].path==='users/'+uid).reduce(applyData,undefined);
  for(const write of writes) Reflect.apply(raw[write.method],raw,write.args);
  if(profile&&uid) for(const [path,before]of previous){
    const operations=tracked.filter(w=>w.args[0].path===path);
    const after=operations.reduce(applyData,before), changes=eventChanges(path.split('/')[0],before,after);
    if(!Object.keys(changes).length)continue;
    const now=Date.now(),id=crypto.randomUUID(),source=after??before??{},type=path.split('/')[0];
    const year=source.year??profile.year??0;
    raw.set(fs.doc(database,'activityLogs/'+id),{id,type,userId:uid,userName:profile.fullName||profile.email,timestamp:now,year,details:{path,action:!before?'create':!after?'delete':'update',target:source.fullName??source.name??source.studentUid??path.split('/')[1],reason:source.reason??'',changes}});
    let title='',body='',noticeType='',target='/student/duty',recipient='year'+year,recipientUids:string[]=[];
    if(type==='taskCompletions' && after && !!before?.done !== !!after.done) {noticeType='task';title=after?.done?'บันทึกงานของคุณแล้ว':'ยกเลิกผลการทำงานของคุณ';body=source.taskName??'';recipient=source.studentUid;}
    if(type==='activityCheckins' && !before && after) {noticeType='activity';title=after?'บันทึกเช็คอินกิจกรรมแล้ว':'ยกเลิกเช็คอินกิจกรรม';body=source.activityName??'';recipient=source.userId;target='/student/checkin';}
    if(type==='users'&&before&&after&&before.isTrafficRepair!==after.isTrafficRepair){noticeType='repair';title=after.isTrafficRepair?'เปิดสถานะซ่อมจราจร':'ปิดสถานะซ่อมจราจร';body='สถานะซ่อมจราจรของคุณมีการเปลี่ยนแปลง';recipient=path.split('/')[1];target='/student/checkin';}
    if(type==='dutyDays'&&after?.group&&before?.group?.id!==after.group.id&&after.dayKey===new Date(now+7*3600000).toISOString().slice(0,10)){noticeType='duty';title='ถึงเวรจราจรของคุณวันนี้';body='กลุ่ม '+after.group.number+' · '+after.dayKey;recipient='duty';recipientUids=after.group.memberUids??[];target='/student/checkin';}
    if(noticeType)raw.set(fs.doc(database,'notifications/'+id),{uid:recipient,year,type:noticeType,title,body,target,sourcePath:path,recipientUids,createdAt:now,expiresAt:now+30*86400000,readAt:null,readBy:{}});
  }
  return result;
},options);

export const setDoc:typeof fs.setDoc = ((ref:any,data:any,options?:any)=>runTransaction(ref.firestore,async tx=>{if(options)tx.set(ref,data,options);else tx.set(ref,data);})) as typeof fs.setDoc;
export const updateDoc:typeof fs.updateDoc = ((ref:any,data:any)=>runTransaction(ref.firestore,async tx=>{tx.update(ref,data);})) as typeof fs.updateDoc;
export const deleteDoc:typeof fs.deleteDoc = ref=>runTransaction(ref.firestore,async tx=>{tx.delete(ref);});

export function writeBatch(database:fs.Firestore):fs.WriteBatch {
  const writes:Write[]=[];
  const batch={set:(...args:any[])=>{writes.push({method:'set',args});return batch;},update:(...args:any[])=>{writes.push({method:'update',args});return batch;},delete:(...args:any[])=>{writes.push({method:'delete',args});return batch;},commit:async()=>{
    // Keep each chunk inside Firestore's 20 rule-document accesses, including audit/notice writes.
    for(let i=0;i<writes.length;i+=3)await runTransaction(database,async tx=>{for(const w of writes.slice(i,i+3))Reflect.apply(tx[w.method],tx,w.args);});
  }};
  return batch as fs.WriteBatch;
}
