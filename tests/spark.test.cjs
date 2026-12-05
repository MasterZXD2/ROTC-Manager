const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const {createRequire}=require('node:module');
const sdk=require('firebase/firestore');
const {initializeApp,deleteApp}=require('firebase/app');
function load(file, firebase, cache={}) {
 const name=path.resolve(file); if(cache[name]) return cache[name];
 const exports={}; cache[name]=exports;
 const source=ts.transpileModule(fs.readFileSync(name,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',source)(exports,id=>id==='./firebase'?firebase:id.startsWith('.')?load(path.resolve(path.dirname(name),id+'.ts'),firebase,cache):createRequire(name)(id));
 return exports;
}
test('Spark deployment has no Functions dependency',()=>{
 const scripts=require('../package.json').scripts;
 assert.ok(!scripts.deploy.includes('deploy:functions'));
 for(const name of ['src/components/ConductPanel.tsx','src/components/DutyRotationSettings.tsx','src/lib/actions.ts']) assert.ok(!fs.readFileSync(name,'utf8').includes('httpsCallable'),name);
});
test('Spark client transactions enforce rules without Admin SDK',{skip:!process.env.ROTC_FIRESTORE_TEST_HOST,timeout:180000},async t=>{
 process.env.FIRESTORE_EMULATOR_HOST=process.env.ROTC_FIRESTORE_TEST_HOST;process.env.GCLOUD_PROJECT='demo-rotc-backup';
 const {db:admin}=require('../functions/lib/shared');
 await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/emulator/v1/projects/demo-rotc-backup/databases/(default)/documents',{method:'DELETE'});
 const apps=[];
 const client=uid=>{const app=initializeApp({projectId:'demo-rotc-backup',apiKey:'demo'},'spark-'+uid);apps.push(app);const db=sdk.getFirestore(app);const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');sdk.connectFirestoreEmulator(db,host,+port,{mockUserToken:{sub:uid,email:uid+'@example.org'}});return {db:()=>db,auth:()=>({currentUser:{uid}})};};
 const top=client('top'),teacher=client('teacher'),student=client('student'),other=client('other');
 for(const [uid,role,year]of [['top','top_admin',0],['teacher','admin_teacher',1],['student','student',1],['other','admin_teacher',2]])await admin.doc('users/'+uid).set({uid,email:uid+'@example.org',fullName:uid,role,year,status:role==='student'?'student':'teacher'});
 const a=load('src/lib/conduct-actions.ts',top),b=load('src/lib/conduct-actions.ts',teacher);
 const deny=p=>assert.rejects(p,/permission|สิทธิ์|PERMISSION_DENIED/i);
 try{
  const periodId=crypto.randomUUID();
  await a.startConductPeriod({requestId:periodId,label:'Spark',maxDeductionsByYear:{1:20,2:20,3:20,4:20,5:20}});
  const input={requestId:crypto.randomUUID(),periodId,studentUid:'student',delta:-10,reason:'ทดสอบ',showActor:false};
  await t.test('score, private actor, replay, concurrency and atomic evidence',async()=>{
   await Promise.all([b.adjustConduct(input),b.adjustConduct({...input,requestId:crypto.randomUUID()})]);
   await b.adjustConduct(input);
   assert.equal((await admin.doc('conductBalances/'+periodId+'_student').get()).data().score,80);
   const entry=(await sdk.getDoc(sdk.doc(student.db(),'conductStudentEntries/'+input.requestId))).data();
   assert.equal(entry.actorUid,undefined);assert.equal(entry.actorName,undefined);
   await deny(sdk.getDoc(sdk.doc(student.db(),'conductEntries/'+input.requestId)));
   await deny(load('src/lib/conduct-actions.ts',other).adjustConduct({...input,requestId:crypto.randomUUID()}));
   await deny(sdk.updateDoc(sdk.doc(student.db(),'conductBalances/'+periodId+'_student'),{score:100}));
   await deny(sdk.updateDoc(sdk.doc(teacher.db(),'conductBalances/'+periodId+'_student'),{score:100}));
   await assert.rejects(b.adjustConduct({...input,delta:-11}),/รหัสรายการ/);
   await assert.rejects(b.adjustConduct({...input,requestId:crypto.randomUUID(),delta:21}),/0–100/);
  });
  await t.test('threshold and maintenance',async()=>{
   await a.setConductThreshold({periodId,year:1,maxDeduction:25});
   await deny(b.setConductThreshold({periodId,year:1,maxDeduction:25}));
   await admin.doc('config/maintenance').set({active:true});
   await assert.rejects(b.adjustConduct({...input,requestId:crypto.randomUUID()}),/พัก|ผู้ดูแล|permission/i);
   await admin.doc('config/maintenance').set({active:false});
  });
  await t.test('audited task writes and shared inbox are atomic and scoped',async()=>{
   const writes=load('src/lib/audited-firestore.ts',teacher);
   await writes.setDoc(sdk.doc(teacher.db(),'tasks/task1'),{id:'task1',name:'งานทดสอบ',year:1,order:1,createdBy:'teacher',createdAt:Date.now()});
   assert.equal((await admin.collection('activityLogs').where('type','==','tasks').get()).size,1);
   const q=sdk.query(sdk.collection(student.db(),'notifications'),sdk.where('uid','==','year1'),sdk.where('createdAt','>=',Date.now()-30*86400000),sdk.orderBy('createdAt','desc'));
   const notices=await sdk.getDocs(q);assert.equal(notices.size,1);
   await sdk.updateDoc(notices.docs[0].ref,{'readBy.student':sdk.serverTimestamp()});
   await deny(sdk.updateDoc(notices.docs[0].ref,{'readBy.teacher':sdk.serverTimestamp()}));
   await deny(sdk.getDoc(sdk.doc(other.db(),notices.docs[0].ref.path)));
   await writes.deleteDoc(sdk.doc(teacher.db(),'tasks/task1'));
   assert.equal((await admin.collection('activityLogs').where('type','==','tasks').get()).size,2);
   const batch=writes.writeBatch(teacher.db());
   for(let i=0;i<7;i++)batch.set(sdk.doc(teacher.db(),'pendingStudents/'+i),{studentId:String(i),fullName:'bulk'+i,year:1,createdBy:'teacher'});
   await batch.commit();assert.equal((await admin.collection('pendingStudents').get()).size,7);
  });
  await t.test('duty catch-up skips weekends/holiday, preserves fail, retries safely',async()=>{
   const duty=load('src/lib/duty-actions.ts',teacher);
   const groups=[1,2].map(number=>({id:'g'+number,number,year:1,memberUids:['student'],members:[],createdBy:'teacher',createdAt:Date.now(),updatedAt:Date.now()}));
   for(const g of groups)await admin.doc('groups/'+g.id).set(g);
   await deny(load('src/lib/duty-actions.ts',other).configureDutyRotation({year:1,enabled:true,fromDay:'2026-12-05',holidayDates:[]}));
   await admin.doc('yearConfigs/year1').set({year:1,passingPercent:80,autoRotateEnabled:true,holidayDates:['2026-11-30']});
   await admin.doc('trafficRotationStates/year1').set({year:1,enabled:true,nextDay:'2026-11-27',queue:groups,holidays:['2026-11-30'],cursor:0,updatedAt:Date.now()});
   await duty.advanceDutyYear(1,'2026-11-27');
   await admin.doc('dutyDays/2026-11-27_1').update({status:'fail',checkedBy:'teacher',checkedByName:'teacher',source:'manual'});
   await duty.advanceDutyYear(1,'2026-12-01');await duty.advanceDutyYear(1,'2026-12-01');
   assert.equal((await admin.doc('dutyDays/2026-11-27_1').get()).data().status,'fail');
   assert.equal((await admin.doc('dutyDays/2026-11-30_1').get()).data().group,null);
   assert.equal((await admin.doc('dutyDays/2026-12-01_1').get()).data().group.id,'g2');
   assert.equal((await admin.collection('dutyDays').get()).size,5);
   await deny(sdk.updateDoc(sdk.doc(student.db(),'trafficRotationStates/year1'),{cursor:0}));
   await deny(sdk.updateDoc(sdk.doc(other.db(),'trafficRotationStates/year1'),{cursor:0}));
   const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
   await admin.doc('dutyDays/'+today+'_1').set({id:today+'_1',year:1,dayKey:today,dayStart:Date.parse(today+'T00:00:00+07:00'),group:groups[0],nextGroup:groups[1],status:null,closedAt:null,source:'automatic',createdAt:Date.now()});
   await duty.markDutyDay({year:1,dayKey:today,groupId:'g1',status:'fail'});
   assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().status,'fail');
   await duty.markDutyDay({year:1,dayKey:today,groupId:'g1',status:null});
   await duty.configureDutyRotation({year:1,enabled:false,fromDay:today,holidayDates:[]});
   assert.equal((await admin.doc('trafficRotationStates/year1').get()).data().enabled,false);
  });
  await t.test('registration, profile edit and check-in keep audit with the write',async()=>{
   const fresh=client('newstudent'),writes=load('src/lib/audited-firestore.ts',fresh);
   await writes.setDoc(sdk.doc(fresh.db(),'users/newstudent'),{uid:'newstudent',email:'newstudent@example.org',role:'student',fullName:'',nickname:'',classroom:'',studentId:'',year:0});
   await writes.updateDoc(sdk.doc(fresh.db(),'users/newstudent'),{title:'นาย',fullName:'นักเรียน ใหม่',nickname:'ใหม่',classroom:'4/1',studentId:'99999',year:1});
   await admin.doc('config/global').set({timeSlots:[],locations:[],allowedRadiusMeters:30});
   const actions=load('src/lib/actions.ts',fresh);
   await admin.doc('users/newstudent').update({isTester:true});
   // Exercise the existing client check-in path, including its daily counter transaction.
   await actions.submitCheckin('newstudent',{lat:13,lng:100},5);
   const events=await admin.collection('activityLogs').where('userId','==','newstudent').get();
   assert.equal(events.size,3);
  });
  await t.test('Spark retention and account cleanup preserve private conduct evidence',async()=>{
   const cleanup=load('src/lib/spark-maintenance.ts',top);
   const now=Date.now();
   await admin.doc('activityLogs/expired').set({timestamp:now-16*86400000});
   await admin.doc('activityLogs/recent').set({timestamp:now});
   await admin.doc('notifications/expired').set({uid:'student',expiresAt:now-1,createdAt:now-31*86400000});
   assert.equal(await cleanup.cleanupExpired(),2);
   assert.equal((await admin.doc('activityLogs/recent').get()).exists,true);
   await admin.doc('users/student').delete();
   await load('src/lib/spark-maintenance.ts',teacher).deleteStudentProjections('student',1);
   assert.equal((await admin.collection('conductStudentEntries').where('studentUid','==','student').get()).size,0);
   assert.equal((await admin.collection('conductEntries').where('studentUid','==','student').get()).size,2);
  });
 }finally{await Promise.all(apps.map(deleteApp));}
});
