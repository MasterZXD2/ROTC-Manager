const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {createRequire}=require('node:module'),sdk=require('firebase/firestore'),{initializeApp,deleteApp}=require('firebase/app');
function load(file,firebase,cache={}) {const name=path.resolve(file);if(cache[name])return cache[name];const exports={};cache[name]=exports;new Function('exports','require',ts.transpileModule(fs.readFileSync(name,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,id=>id==='./firebase'?firebase:id.startsWith('.')?load(path.resolve(path.dirname(name),id+'.ts'),firebase,cache):createRequire(name)(id));return exports;}
test('term reset closes old scores, preserves thresholds/evidence and resets duty state',()=>{
 const format=load('src/lib/backup-format.ts',{});
 const data=Object.fromEntries(format.COLLECTION_NAMES.map(n=>[n,[]]));
 data.config=[{id:'conduct',data:{activePeriodId:'old'}}];data.conductPeriods=[{id:'old',data:{id:'old',status:'open',maxDeductionsByYear:{1:25,2:20,3:20,4:20,5:20}}}];data.conductEntries=[{id:'e',data:{periodId:'old'}}];data.trafficRotationStates=[{id:'year1',data:{enabled:true}}];data.yearConfigs=[{id:'year1',data:{passingPercent:80,autoRotateEnabled:true}}];
 const next=format.nextSemesterCollections(data,'new','top',123);
 assert.equal(next.config.find(r=>r.id==='conduct').data.activePeriodId,'new');
 assert.equal(next.conductPeriods.find(r=>r.id==='old').data.status,'closed');assert.equal(next.conductPeriods.find(r=>r.id==='new').data.maxDeductionsByYear[1],25);
 assert.deepEqual(next.conductEntries,data.conductEntries);assert.equal(next.trafficRotationStates.length,0);assert.equal(next.yearConfigs[0].data.autoRotateEnabled,false);assert.equal(data.conductPeriods[0].data.status,'open');
});
test('approved report: Spark client regressions',{skip:!process.env.ROTC_FIRESTORE_TEST_HOST,timeout:180000},async t=>{
 process.env.FIRESTORE_EMULATOR_HOST=process.env.ROTC_FIRESTORE_TEST_HOST;process.env.GCLOUD_PROJECT='demo-rotc-backup';
 const {db:admin}=require('../functions/lib/shared');await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/emulator/v1/projects/demo-rotc-backup/databases/(default)/documents',{method:'DELETE'});
 const apps=[];const clients={};
 for(const [uid,role,year]of [['top','top_admin',0],['teacher','admin_teacher',1],['legacy','admin',1],['leader','admin_student',1],['student','student',1],['peer','student',1],['foreign','admin_student',2]]){
  await admin.doc('users/'+uid).set({uid,email:uid+'@example.org',fullName:uid,nickname:'',studentId:uid,classroom:'1',role,year});
  const app=initializeApp({projectId:'demo-rotc-backup',apiKey:'demo'},'report-'+uid);apps.push(app);const db=sdk.getFirestore(app);sdk.connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:uid,email:uid+'@example.org'}});clients[uid]={db:()=>db,auth:()=>({currentUser:{uid}})};
 }
 const deny=p=>assert.rejects(p,/permission|สิทธิ์|PERMISSION_DENIED/i);
 try {
 await t.test('shared duty read receipts stay private and leave the shared message untouched',async()=>{
  const notificationId='quota-shared',expiresAt=Date.now()+86400000;
  await admin.doc('notifications/'+notificationId).set({uid:'duty',year:1,type:'duty',recipientUids:['student','peer'],readBy:{},expiresAt,createdAt:Date.now()});
  const before=await admin.doc('notifications/'+notificationId).get();
  const receipt={uid:'student',notificationId,year:1,readAt:sdk.serverTimestamp(),expiresAt};
  await sdk.setDoc(sdk.doc(clients.student.db(),'notificationReads/'+notificationId+'_student'),receipt);
  assert.equal((await sdk.getDoc(sdk.doc(clients.student.db(),'notificationReads/'+notificationId+'_student'))).data().uid,'student');
  await deny(sdk.getDoc(sdk.doc(clients.peer.db(),'notificationReads/'+notificationId+'_student')));
  await deny(sdk.setDoc(sdk.doc(clients.foreign.db(),'notificationReads/'+notificationId+'_foreign'),{...receipt,uid:'foreign'}));
  await deny(sdk.setDoc(sdk.doc(clients.student.db(),'notificationReads/'+notificationId+'_student'),{...receipt,uid:'peer'}));
  await deny(sdk.setDoc(sdk.doc(clients.student.db(),'notificationReads/'+notificationId+'_student'),{...receipt,expiresAt:expiresAt+1}));
  const after=await admin.doc('notifications/'+notificationId).get();assert.ok(before.updateTime.isEqual(after.updateTime));
  assert.equal((await sdk.getDocs(sdk.query(sdk.collection(clients.student.db(),'notificationReads'),sdk.where('uid','==','student'),sdk.where('expiresAt','>',Date.now())))).size,1);
 });
 await t.test('codes use server time, legacy teacher works, collision preserves existing code',async()=>{
  await admin.doc('activities/a').set({id:'a',name:'activity',year:1,isOpen:true});
  const original=Date.now;Date.now=()=>original()+60000;
  try{for(const uid of ['top','teacher','legacy']){const a=load('src/lib/actions.ts',clients[uid]);const invite=await a.createInviteCode({callerUid:uid});assert.ok(invite.expiresAt<original()+301000);await a.requestEmergencyCode({callerUid:uid,year:1});await a.createActivityEmergencyCode(uid,'a');}}finally{Date.now=original;}
  const random=crypto.getRandomValues.bind(crypto);let n=0;
  await admin.doc('inviteCodes/100001').set({sentinel:true});
  try{crypto.getRandomValues=arr=>{arr[0]=++n;return arr;};const code=await load('src/lib/actions.ts',clients.top).createInviteCode({callerUid:'top'});assert.equal(code.code,'100002');assert.equal((await admin.doc('inviteCodes/100001').get()).data().sentinel,true);}finally{crypto.getRandomValues=random;}
  await admin.doc('config/global').set({timeSlots:[{id:'all',start:'00:00',end:'23:59'}],locations:[]});
  const teacher=load('src/lib/actions.ts',clients.teacher),student=load('src/lib/actions.ts',clients.student);
  const traffic=await teacher.requestEmergencyCode({callerUid:'teacher'});await student.submitCheckinWithCode('student',traffic.code);
  await assert.rejects(student.submitCheckinWithCode('student',traffic.code),/ใช้ไปแล้ว/);
  const activity=await teacher.createActivityEmergencyCode('teacher','a');await student.submitActivityEmergencyCheckin('student','a',activity);
  const expired=await teacher.requestEmergencyCode({callerUid:'teacher'});await admin.doc('emergencyCodes/'+expired.code).update({issuedAt:new Date(original()-360000)});
  await deny(student.submitCheckinWithCode('student',expired.code));
 });
 await t.test('task notices only for changed student; creating task is silent',async()=>{
  const w=load('src/lib/audited-firestore.ts',clients.leader),db=clients.leader.db();
  await w.setDoc(sdk.doc(db,'tasks/t'),{id:'t',name:'task',year:1,order:1,createdBy:'leader'});
  assert.equal((await admin.collection('notifications').where('type','==','task').get()).size,0);
  const completion={id:'t_student',taskId:'t',taskName:'task',studentUid:'student',year:1,done:true,checkedBy:'leader',checkedByName:'leader',checkedAt:Date.now()};
  await w.setDoc(sdk.doc(db,'taskCompletions/t_student'),completion);
  await w.setDoc(sdk.doc(db,'taskCompletions/t_student'),completion);
  const notices=await admin.collection('notifications').where('type','==','task').get();assert.equal(notices.size,1);assert.equal(notices.docs[0].data().uid,'student');
  await deny(sdk.getDoc(sdk.doc(clients.peer.db(),notices.docs[0].ref.path)));
  await deny(sdk.setDoc(sdk.doc(clients.leader.db(),'notifications/forged'),{...notices.docs[0].data(),recipientUids:['peer']}));
  await sdk.updateDoc(sdk.doc(clients.student.db(),notices.docs[0].ref.path),{readAt:sdk.serverTimestamp()});
 });
 await t.test('current term initializes once and reversal restores points once with private evidence',async()=>{
  const a=load('src/lib/conduct-actions.ts',clients.top);await Promise.all([a.ensureConductPeriod(),a.ensureConductPeriod()]);
  assert.equal((await admin.collection('conductPeriods').get()).size,1);
  const periodId=(await admin.doc('config/conduct').get()).data().activePeriodId;
  const b=load('src/lib/conduct-actions.ts',clients.teacher),requestId=crypto.randomUUID();
  await b.adjustConduct({requestId,periodId,studentUid:'student',delta:-10,reason:'test',showActor:false});
  await Promise.all([b.reverseConduct(requestId),b.reverseConduct(requestId)]);
  assert.equal((await admin.doc('conductBalances/'+periodId+'_student').get()).data().score,100);
  assert.equal((await admin.collection('conductEntries').get()).size,2);
  const rev=(await admin.doc('conductStudentEntries/undo_'+requestId).get()).data();assert.equal(rev.reversesEntryId,requestId);assert.equal(rev.actorName,undefined);
  await deny(load('src/lib/conduct-actions.ts',clients.leader).reverseConduct(requestId));
 });
 await t.test('student admin can pause/resume and manually advance own year without losing checkins',async()=>{
  const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10),groups=[1,2,3].map(n=>({id:'g'+n,number:n,year:1,memberUids:['student'],members:[]}));for(const g of groups)await admin.doc('groups/'+g.id).set(g);
  const a=load('src/lib/duty-actions.ts',clients.leader),input={year:1,enabled:true,fromDay:today,holidayDates:[]};
  await a.configureDutyRotation(input);
  // Today's fixture is a working day even if this test runs on a weekend.
  await admin.doc('dutyDays/'+today+'_1').update({group:groups[0],nextGroup:groups[1],closedAt:null});
  await admin.doc('checkins/existing').set({year:1,groupId:'g1',userId:'student'});
  await a.markDutyDay({year:1,dayKey:today,groupId:'g1',status:'pass'});
  assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().group.id,'g2');
  await a.configureDutyRotation({...input,enabled:false});await a.configureDutyRotation(input);
  assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().group.id,'g2');
  await a.markDutyDay({year:1,dayKey:today,groupId:'g1',status:null});
  assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().group.id,'g1');
  assert.equal((await admin.doc('checkins/existing').get()).exists,true);
  await deny(load('src/lib/duty-actions.ts',clients.foreign).configureDutyRotation(input));
  await deny(sdk.updateDoc(sdk.doc(clients.leader.db(),'yearConfigs/year1'),{passingPercent:0}));
  await a.configureDutyRotation({...input,enabled:false});await admin.doc('dutyDays/'+today+'_1').delete();
  await admin.doc('trafficRotationStates/year1').update({cursor:1,checks:{}});
  await a.configureDutyRotation(input);
  // Resume uses first unchecked group, not the cursor reserved for tomorrow.
  const resumed=(await admin.doc('trafficRotationStates/year1').get()).data();
  const weekday=new Date(today+'T00:00:00Z').getUTCDay();
  assert.equal(resumed.cursor,[0,6].includes(weekday)?0:1);

  // Paused across a day: manual checks must still use the same queue.
  await a.configureDutyRotation({...input,enabled:false});await admin.doc('dutyDays/'+today+'_1').delete();
  await a.markDutyDay({year:1,dayKey:today,groupId:'g1',status:'pass'});
  await a.configureDutyRotation(input);assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().group.id,'g2');
 });
 await t.test('reset checked groups preserves checkins, clears logs and restores the first group',async()=>{
  const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  const duty=load('src/lib/duty-actions.ts',clients.leader);
  await duty.markDutyDay({year:1,dayKey:today,groupId:'g2',status:'pass'});
  await duty.markDutyDay({year:1,dayKey:today,groupId:'g3',status:'fail'});
  await load('src/lib/actions.ts',clients.leader).resetAllGroupChecks('leader',1);
  assert.deepEqual((await admin.doc('trafficRotationStates/year1').get()).data().checks,{});
  assert.equal((await admin.doc('dutyDays/'+today+'_1').get()).data().group.id,'g1');
  for(const id of ['g1','g2','g3'])assert.equal((await admin.doc('dutyLogs/'+today+'_'+id).get()).exists,false);
  assert.equal((await admin.doc('checkins/existing').get()).exists,true);
 });
 await t.test('manual advance is not advanced twice at day rollover; checked future groups are skipped',async()=>{
  const duty=load('src/lib/duty-actions.ts',clients.teacher),groups=[1,2,3].map(n=>({id:'g'+n,number:n,year:1,memberUids:['student'],members:[]}));
  await admin.doc('yearConfigs/year1').set({year:1,passingPercent:80,autoRotateEnabled:true,holidayDates:[]});
  await admin.doc('trafficRotationStates/year1').set({year:1,enabled:true,nextDay:'2026-12-02',cursor:1,checks:{g1:'pass',g3:'fail'},queue:groups,holidays:[],updatedAt:Date.now()});
  await admin.doc('dutyDays/2026-12-01_1').set({id:'2026-12-01_1',year:1,dayKey:'2026-12-01',group:groups[1],manualAdvanced:true,status:null,closedAt:null});
  await duty.advanceDutyYear(1,'2026-12-02');
  assert.equal((await admin.doc('dutyDays/2026-12-02_1').get()).data().group.id,'g2');
  assert.equal((await admin.doc('dutyLogs/2026-12-01_g2').get()).exists,false);
  await duty.advanceDutyYear(1,'2026-12-03');
  assert.equal((await admin.doc('dutyDays/2026-12-03_1').get()).data().group.id,'g1');
 });
 }finally{await Promise.all(apps.map(deleteApp));}
});
