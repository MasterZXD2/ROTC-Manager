const {test}=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');const {initializeApp,deleteApp}=require('firebase/app');const client=require('firebase/firestore');
test('improvements: server transactions, frozen duties, rules, notifications and retention',{skip:!process.env.ROTC_FIRESTORE_TEST_HOST,timeout:180000},async t=>{
 process.env.FIRESTORE_EMULATOR_HOST=process.env.ROTC_FIRESTORE_TEST_HOST;process.env.GCLOUD_PROJECT='demo-rotc-backup';
 const {db}=require('../functions/lib/shared');const conduct=require('../functions/lib/conduct');const duty=require('../functions/lib/duty');const events=require('../functions/lib/events');const {Timestamp,FieldValue}=require('node:module').createRequire(require('node:path').resolve('functions/package.json'))('firebase-admin/firestore');
 const apps=[];const profile=(uid,role='student',year=1)=>({uid,email:uid+'@example.org',fullName:uid,role,year,studentId:'12345',classroom:'4/1',nickname:uid});
 const makeClient=(uid)=>{const app=initializeApp({projectId:'demo-rotc-backup',apiKey:'demo'},'features-'+uid);apps.push(app);const c=client.getFirestore(app);const [host,port]=process.env.ROTC_FIRESTORE_TEST_HOST.split(':');client.connectFirestoreEmulator(c,host,Number(port),{mockUserToken:{sub:uid,email:uid+'@example.org'}});return c;};
 const call=(fn,uid,data)=>fn.run({auth:{uid},data});
 const student=makeClient('student'),teacher=makeClient('teacher'),other=makeClient('other'),leader=makeClient('leader'),top=makeClient('top');
 const deny=promise=>assert.rejects(promise,/permission|ไม่มีสิทธิ์|เฉพาะ|PERMISSION_DENIED/i);
 try{
  await fetch('http://'+process.env.ROTC_FIRESTORE_TEST_HOST+'/emulator/v1/projects/demo-rotc-backup/databases/(default)/documents',{method:'DELETE'});
  for(const [uid,role,year]of [['top','top_admin',0],['student','student',1],['teacher','admin_teacher',1],['other','admin_teacher',2],['leader','admin_student',1]])await db.doc('users/'+uid).set(profile(uid,role,year));
  await db.doc('config/global').set({timeSlots:[],locations:[],allowedRadiusMeters:30});
  const periodId=randomUUID();await call(conduct.startConductPeriod,'top',{requestId:periodId,label:'2569',maxDeductionsByYear:{1:20,2:20,3:20,4:20,5:20}});
  const input={requestId:randomUUID(),periodId,studentUid:'student',delta:-10,reason:'test',showActor:false};
  await t.test('only authorized teachers/top can adjust; idempotency and concurrency',async()=>{
   await deny(call(conduct.adjustConduct,'student',input));await deny(call(conduct.adjustConduct,'leader',input));await deny(call(conduct.adjustConduct,'other',input));
   await Promise.all([call(conduct.adjustConduct,'teacher',input),call(conduct.adjustConduct,'teacher',{...input,requestId:randomUUID()})]);
   assert.equal((await db.doc('conductBalances/'+periodId+'_student').get()).data().score,80);
   assert.equal((await call(conduct.adjustConduct,'teacher',input)).score,(await db.doc('conductEntries/'+input.requestId).get()).data().after);
   assert.equal((await db.doc('conductBalances/'+periodId+'_student').get()).data().score,80);
   await assert.rejects(call(conduct.adjustConduct,'teacher',{...input,delta:-11}),/รหัสรายการ/);
   await assert.rejects(call(conduct.adjustConduct,'teacher',{...input,requestId:randomUUID(),delta:21}),/0–100/);
  });
  await t.test('hidden actor absent from all student-readable records and audit denied',async()=>{
   const projection=(await client.getDoc(client.doc(student,'conductStudentEntries/'+input.requestId))).data();assert.equal(projection.actorName,undefined);assert.equal(projection.actorUid,undefined);assert.equal(projection.reason,'test');
   await deny(client.getDoc(client.doc(student,'conductEntries/'+input.requestId)));await deny(client.getDoc(client.doc(leader,'conductEntries/'+input.requestId)));await deny(client.getDoc(client.doc(other,'conductEntries/'+input.requestId)));
   await client.getDoc(client.doc(teacher,'conductEntries/'+input.requestId));
   assert.equal((await client.getDocs(client.query(client.collection(teacher,'conductEntries'),client.where('periodId','==',periodId),client.where('studentUid','==','student'),client.where('year','==',1)))).size,2);
   await deny(client.setDoc(client.doc(student,'conductBalances/'+periodId+'_student'),{studentUid:'student',year:1,score:100}));
   await deny(client.setDoc(client.doc(top,'config/conduct'),{activePeriodId:'spoof'}));
   await db.doc('activityLogs/private').set({year:1,userName:'teacher',timestamp:Date.now()});await deny(client.getDocs(client.collection(leader,'activityLogs')));
  });
  await t.test('threshold/period restrictions and maintenance protect transactions',async()=>{
   await deny(call(conduct.setConductThreshold,'teacher',{periodId,year:1,maxDeduction:30}));
   await call(conduct.setConductThreshold,'top',{periodId,year:1,maxDeduction:25});
   await db.doc('config/maintenance').set({active:true});await assert.rejects(call(conduct.adjustConduct,'teacher',{...input,requestId:randomUUID()}),/ผู้ดูแล/);await db.doc('config/maintenance').set({active:false});
   const next=randomUUID();await call(conduct.startConductPeriod,'top',{requestId:next,label:'2570',maxDeductionsByYear:{1:20,2:20,3:20,4:20,5:20}});
   await assert.rejects(call(conduct.adjustConduct,'teacher',{...input,requestId:randomUUID()}),/รอบคะแนน/);assert.equal((await db.doc('conductPeriods/'+periodId).get()).data().status,'closed');
  });
  const group=(id,number)=>({id,number,order:number,year:1,members:[{uid:'student',fullName:'student',nickname:'s',classroom:'4/1'}],memberUids:['student']});
  await t.test('Friday closes Saturday; holidays do not advance; manual fail and retries survive',async()=>{
   const queue=[group('a',1),group('b',2)];for(const g of queue)await db.doc('groups/'+g.id).set(g);
   await db.doc('yearConfigs/year1').set({year:1,passingPercent:80,autoRotateEnabled:true,holidayDates:['2026-12-07']});
   await db.doc('trafficRotationStates/year1').set({year:1,enabled:true,nextDay:'2026-12-04',queue,cursor:0,holidays:['2026-12-07']});
   await duty.advanceDutyYear(1,'2026-12-04');assert.equal((await db.doc('dutyDays/2026-12-04_1').get()).data().group.id,'a');
   await db.doc('dutyDays/2026-12-04_1').update({status:'fail',checkedBy:'teacher',checkedByName:'teacher',source:'manual'});
   await duty.advanceDutyYear(1,'2026-12-08');const friday=(await db.doc('dutyDays/2026-12-04_1').get()).data();assert.equal(friday.status,'fail');assert.equal((await db.doc('dutyDays/2026-12-05_1').get()).data().group,null);assert.equal((await db.doc('dutyDays/2026-12-07_1').get()).data().group,null);assert.equal((await db.doc('dutyDays/2026-12-08_1').get()).data().group.id,'b');
   const count=(await db.collection('dutyDays').get()).size;await duty.advanceDutyYear(1,'2026-12-08');assert.equal((await db.collection('dutyDays').get()).size,count);assert.equal((await db.collection('checkins').get()).size,0);
   await duty.advanceDutyYear(1,'2026-12-09');assert.equal((await db.doc('dutyDays/2026-12-09_1').get()).data().group.id,'a');assert.equal((await db.doc('dutyLogs/2026-12-08_b').get()).data().checkStatus,'pass');
   await deny(client.updateDoc(client.doc(teacher,'yearConfigs/year1'),{autoRotateEnabled:false}));await deny(client.updateDoc(client.doc(leader,'groups/a'),{checkStatus:'pass'}));
  });
  await t.test('disabled and maintenance runs do not advance; no groups stays empty',async()=>{
   const before=(await db.doc('trafficRotationStates/year1').get()).data().nextDay;
   await db.doc('yearConfigs/year1').update({autoRotateEnabled:false});await duty.advanceDutyYear(1,'2026-12-10');assert.equal((await db.doc('trafficRotationStates/year1').get()).data().nextDay,before);
   await db.doc('yearConfigs/year1').update({autoRotateEnabled:true});await db.doc('config/maintenance').set({active:true});await assert.rejects(duty.advanceDutyYear(1,'2026-12-10'),/ผู้ดูแล/);assert.equal((await db.doc('trafficRotationStates/year1').get()).data().nextDay,before);await db.doc('config/maintenance').set({active:false});
   await db.doc('yearConfigs/year2').set({year:2,passingPercent:80,autoRotateEnabled:true,holidayDates:[]});await db.doc('trafficRotationStates/year2').set({year:2,enabled:true,nextDay:'2026-12-10',queue:[],cursor:0,holidays:[]});await duty.advanceDutyYear(2,'2026-12-10');assert.equal((await db.doc('dutyDays/2026-12-10_2').get()).data().group,null);
  });
  await t.test('rotation configuration is scoped, starts without backfill, and can be disabled',async()=>{
   const {todayKeyBangkok}=require('../functions/lib/shared');const day=todayKeyBangkok();
   const input={year:1,enabled:false,fromDay:day,holidayDates:[]};await deny(call(duty.configureDutyRotation,'leader',input));await deny(call(duty.configureDutyRotation,'other',input));
   await call(duty.configureDutyRotation,'teacher',input);assert.equal((await db.doc('yearConfigs/year1').get()).data().autoRotateEnabled,false);
   const g={...group('year3',1),year:3};await db.doc('groups/year3').set(g);await call(duty.configureDutyRotation,'top',{year:3,enabled:true,fromDay:day,holidayDates:[]});const days=await db.collection('dutyDays').where('year','==',3).get();assert.equal(days.size,1);assert.equal(days.docs[0].data().dayKey,day);
   const frozen={...group('manual',1),year:4};await db.doc('groups/manual').set(frozen);await db.doc('yearConfigs/year4').set({year:4,passingPercent:80,autoRotateEnabled:true});await db.doc('dutyDays/'+day+'_4').set({dayKey:day,year:4,group:frozen,status:null,closedAt:null});
   await call(duty.markDutyDay,'top',{year:4,dayKey:day,groupId:'manual',status:'fail'});assert.equal((await db.doc('dutyDays/'+day+'_4').get()).data().status,'fail');await call(duty.markDutyDay,'top',{year:4,dayKey:day,groupId:'manual',status:null});assert.equal((await db.doc('dutyDays/'+day+'_4').get()).data().status,null);await deny(call(duty.markDutyDay,'teacher',{year:4,dayKey:day,groupId:'manual',status:'pass'}));
  });
  await t.test('profile titles validate and teacher authority stays within their year',async()=>{
   await client.updateDoc(client.doc(teacher,'users/student'),{title:'นางสาว'});await deny(client.updateDoc(client.doc(other,'users/student'),{title:'นาย'}));await deny(client.updateDoc(client.doc(teacher,'users/student'),{title:'invalid'}));
  });
  await t.test('event retry produces one audit and one notification; readAt cannot forge payload',async()=>{
   const ref=db.doc('tasks/task');const before=await ref.get();await ref.set({id:'task',name:'งานใหม่',year:1});const after=await ref.get();const event={id:'task-created',time:after.updateTime.toDate().toISOString(),authType:'unknown',authId:'teacher',params:{collection:'tasks',id:'task'},data:{before,after}};
   await events.recordPersistedEvent.run(event);await events.recordPersistedEvent.run(event);
   const notices=await db.collection('notifications').where('sourcePath','==','tasks/task').get();assert.equal(notices.size,2);const logs=await db.collection('activityLogs').where('type','==','tasks').get();assert.equal(logs.size,1);assert.equal(logs.docs[0].data().userName,'teacher');assert.deepEqual(notices.docs.map(d=>d.data().uid).sort(),['leader','student']);
   const mine=notices.docs.find(d=>d.data().uid==='student');await client.updateDoc(client.doc(student,mine.ref.path),{readAt:client.serverTimestamp()});await deny(client.updateDoc(client.doc(student,mine.ref.path),{body:'spoof'}));await deny(client.getDoc(client.doc(other,mine.ref.path)));
   await events.recordPersistedEvent.run(event);assert.ok((await mine.ref.get()).data().readAt);
  });
  await t.test('restore marker suppresses delayed trigger after maintenance release',async()=>{
   const ref=db.doc('tasks/restored'),before=await ref.get();await db.doc('maintenanceWrites/test').set({operationId:'test',startedAt:FieldValue.serverTimestamp(),finishedAt:null});await ref.set({id:'restored',name:'restored',year:1});await db.doc('maintenanceWrites/test').update({finishedAt:FieldValue.serverTimestamp()});const after=await ref.get();await events.recordPersistedEvent.run({id:'restored-event',time:after.updateTime.toDate().toISOString(),authType:'unknown',authId:'top',params:{collection:'tasks',id:'restored'},data:{before,after}});assert.equal((await db.collection('notifications').where('sourcePath','==',ref.path).get()).size,0);
  });
  await t.test('cursor queries traverse more than 500 events with tied timestamps and filters',async()=>{
   const timestamp=Date.now();for(let start=0;start<505;start+=200){const batch=db.batch();for(let n=start;n<Math.min(start+200,505);n++)batch.set(db.doc('activityLogs/page'+String(n).padStart(4,'0')),{id:'page'+n,type:'users',year:1,timestamp,userName:'teacher',details:{}});await batch.commit();}
   let cursor=null;const ids=new Set();for(let page=0;page<20;page++){const q=client.query(client.collection(top,'activityLogs'),client.where('timestamp','>=',timestamp-1),client.where('type','==','users'),client.where('year','==',1),client.orderBy('timestamp','desc'),client.orderBy(client.documentId(),'desc'),...(cursor?[client.startAfter(cursor)]:[]),client.limit(50));const snap=await client.getDocs(q);snap.docs.forEach(d=>ids.add(d.id));if(snap.size<50)break;cursor=snap.docs.at(-1);}assert.equal(ids.size,505);
  });
  await t.test('account cleanup removes inbox and public projection but keeps evidence',async()=>{
   await events.deleteStudentProjections('student');assert.equal((await db.collection('notifications').where('uid','==','student').get()).size,0);assert.equal((await db.collection('conductStudentEntries').where('studentUid','==','student').get()).size,0);assert.equal((await db.doc('conductEntries/'+input.requestId).get()).exists,true);
  });
  await t.test('15/30 day cleanup preserves permanent conduct and check-in evidence',async()=>{
   const now=Date.now();await db.doc('activityLogs/expired').set({timestamp:now-16*86400000});await db.doc('activityLogs/recent').set({timestamp:now});await db.doc('notifications/expired').set({expiresAt:now-1});await db.doc('checkins/evidence').set({timestamp:now-100*86400000});
   await events.cleanupEventHistory.run({scheduleTime:new Date().toISOString()});assert.equal((await db.doc('activityLogs/expired').get()).exists,false);assert.equal((await db.doc('activityLogs/recent').get()).exists,true);assert.equal((await db.doc('notifications/expired').get()).exists,false);assert.equal((await db.doc('conductEntries/'+input.requestId).get()).exists,true);assert.equal((await db.doc('checkins/evidence').get()).exists,true);
  });
 }finally{await Promise.all(apps.map(deleteApp));await db.terminate();}
});
