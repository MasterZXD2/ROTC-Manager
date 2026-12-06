const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname, '..');
const ts = require(root + '/node_modules/typescript');
const results = [];
function load(file, dependencies, globals = {}, extra = '') {
  const source = fs.readFileSync(root + '/' + file, 'utf8') + extra;
  const js = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX}}).outputText;
  const exports = {};
  vm.runInNewContext(js, {exports, require: id => {
    assert.ok(id in dependencies, 'Unmocked import: ' + id);
    return dependencies[id];
  }, console, Date, setInterval: () => 1, clearInterval: () => {}, ...globals});
  return exports;
}
function hooks(overrides = {}) {
  const effects = [], setters = [];
  let index = 0;
  return {effects, setters, react: {
    useState(initial) {const i = index++; return [i in overrides ? overrides[i] : typeof initial === 'function' ? initial() : initial, value => setters.push({i, value})];},
    useEffect(fn) {effects.push(fn);}, useMemo(fn) {return fn();}, useRef(value) {return {current: value};},
  }};
}
const sdk = {
  collection: (_, path) => ({path}), doc: (_, ...parts) => ({path: parts.join('/')}),
  query: (ref, ...filters) => ({...ref, filters}),
  and: (...args) => ({kind:'and',args}), or: (...args) => ({kind:'or',args}),
  where: (...args) => ({kind: 'where', args}),
  orderBy: (...args) => ({kind: 'orderBy', args}), limit: n => ({kind: 'limit', n}),
};
const jsx = {jsx: () => null, jsxs: () => null};
async function main() {
  let groupQueries = 0, transactionReads = 0, writes = 0;
  const duty = load('src/lib/duty-actions.ts', {
    'firebase/firestore': {...sdk, getDocFromServer: async ref => ({data: () => ref.path.startsWith('trafficRotationStates') ? {enabled: true, nextDay: '2026-12-07', checks: {}} : {autoRotateEnabled: true}}), getDocs: async () => {groupQueries++; return {docs: Array.from({length: 10}, (_, i) => ({id: 'g' + i, data: () => ({id: 'g' + i, number: i, year: 1})}))};}},
    './firebase': {db: () => null, auth: () => ({currentUser: {uid: 'top'}})},
    './audited-firestore': {runTransaction: async (_, fn) => fn({get: async ref => {
      transactionReads++;
      const data = ref.path.startsWith('trafficRotationStates') ? {enabled: true, nextDay: '2026-12-07', queue: [], holidays: [], checks: {}} : ref.path.startsWith('yearConfigs') ? {autoRotateEnabled: true} : {active: false};
      return {data: () => data};
    }, set: () => writes++, update: () => writes++})},
    '../../functions/src/duty-policy': {}, './utils': {todayKeyBangkok: () => '2026-12-06'},
  });
  await duty.advanceDutyYear(1, '2026-12-06');
  assert.equal(groupQueries, 0); assert.equal(transactionReads, 0); assert.equal(writes, 0);
  results.push({case: 'Duty already advanced today, ten groups', groupDocumentsRead: groupQueries * 10, transactionReads, writes});

  let resetQueries = 0;
  const groups = Array.from({length: 10}, (_, i) => ({id: 'g' + i, number: i, year: 1, members: []}));
  const data = new Map([['users/top', {role: 'top_admin', year: 0, fullName: 'Test'}], ['trafficRotationStates/year1', {checks: {g0: 'pass', g1: 'pass', g2: 'pass'}}], ...groups.map(g => ['groups/' + g.id, g])]);
  const get = async ref => ({exists: () => data.has(ref.path), data: () => data.get(ref.path)});
  const firestore = {...sdk, getDoc: get, getDocs: async () => {resetQueries++; return {docs: groups.map(g => ({id: g.id, data: () => g}))};}};
  const firebase = {db: () => null, auth: () => ({currentUser: {uid: 'top'}})};
  const audited = {runTransaction: async (_, fn) => fn({get, set: (r, d) => data.set(r.path, d), update: (r, d) => data.set(r.path, {...data.get(r.path), ...d}), delete: r => data.delete(r.path)})};
  const resetDuty = load('src/lib/duty-actions.ts', {'firebase/firestore': firestore, './firebase': firebase, './audited-firestore': audited, '../../functions/src/duty-policy': {}, './utils': {todayKeyBangkok: () => '2026-12-06'}});
  const actions = load('src/lib/actions.ts', {'firebase/firestore': firestore, './firebase': firebase, './audited-firestore': audited, './access-codes': {}, './duty-actions': resetDuty, './spark-maintenance': {}, './utils': {todayKeyBangkok: () => '2026-12-06'}, './profile': {}});
  await actions.resetAllGroupChecks('top', 1);
  assert.equal(resetQueries, 1);
  assert.deepEqual({...data.get('trafficRotationStates/year1').checks}, {});
  results.push({case: 'Reset three checked groups out of ten', groupQueries: resetQueries, groupDocumentsRead: resetQueries * groups.length, sufficientQueueRead: groups.length});

  const h = hooks(), queries = [];
  const logs = Array.from({length: 100}, (_, i) => ({data: () => ({id: String(i), dayKey: '2026-12-06', checkedAt: i})}));
  load('src/components/AttendanceStats.tsx', {
    react: h.react, 'react/jsx-runtime': jsx,
    'firebase/firestore': {...sdk, onSnapshot: (q, callback) => {queries.push(q); if(q.path === 'dutyLogs') callback({docs: logs.slice(0, q.filters.find(f => f.kind === 'limit')?.n ?? logs.length)}); return () => {}; }},
    '@/lib/firebase': {db: () => null},
    '@/lib/use-duty-assignments': {useDutyAssignments: () => ({dayKey: '2026-12-06', current: () => null, next: () => null})},
    '@/components/ui/card': {}, '@/components/ui/button': {}, 'lucide-react': {}, '@/lib/actions': {}, sonner: {},
  }).AttendanceStats({year: null, callerUid: 'top'});
  h.effects.forEach(fn => fn());
  assert.equal(queries.find(q => q.path === 'dutyLogs').filters.find(f => f.kind === 'limit')?.n, 6);
  assert.equal(h.setters.find(s => s.i === 1).value.length, 6);
  results.push({case: 'Duty history fixture', fixtureDocuments: 100, queryLimit: 6, displayedDocuments: 6, serverLimit: true});
  console.log(JSON.stringify({passed: results.length, networkAccess: false, results}, null, 2));
}
require('node:test').test('quota: idle duty, bulk reset and bounded history', main);

require('node:test').test('conduct reads only the active term and requested data',()=>{
  for(const opts of [{includeBalances:false},{studentUid:'student'},{studentUid:'student',includeHistory:true}]){
    const h=hooks({0:'term'}),queries=[];
    load('src/lib/use-conduct.ts',{react:h.react,'./firebase':{db:()=>null},'firebase/firestore':{...sdk,onSnapshot:q=>{queries.push(q);return()=>{};}}}).useConductData(opts);
    h.effects.forEach(fn=>fn());
    assert.ok(queries.some(q=>q.path==='conductPeriods/term'));
    assert.ok(!queries.some(q=>q.path==='conductPeriods'));
    assert.equal(queries.some(q=>q.path==='conductBalances'),opts.includeBalances!==false);
    assert.equal(queries.some(q=>q.path==='conductStudentEntries'),!!opts.includeHistory);
    if(opts.includeHistory)assert.equal(queries.find(q=>q.path==='conductStudentEntries').filters.find(f=>f.kind==='limit').n,50);
  }
});

require('node:test').test('bell and inbox consumers share one set of subscriptions',()=>{
  const h=hooks(),queries=[];let context;
  const react={...h.react,createContext:value=>(context={value,Provider:{}}),useContext:()=>context.value,createElement:(_,props)=>{context.value=props.value;return null;}};
  const inbox=load('src/lib/use-notifications.ts',{react,'next/navigation':{usePathname:()=>'/student/inbox'},'./auth-context':{useAuth:()=>({userDoc:{uid:'student'}})},'./profile':{isStudentOrLeaderStatus:()=>true},'./firebase':{db:()=>null},'firebase/firestore':{...sdk,onSnapshot:q=>{queries.push(q);return()=>{};}}});
  inbox.NotificationsProvider({children:null});h.effects.forEach(fn=>fn());
  inbox.useNotifications('student');inbox.useNotifications('student');
  assert.equal(queries.filter(q=>q.path==='notifications').length,2);
  assert.equal(queries.filter(q=>q.path==='notificationReads').length,1);
});

require('node:test').test('maintenance cooldown survives immediate tab returns and remounts',async()=>{
  const storage=new Map();let reads=0,periodChecks=0;
  const mount=()=>{
    const h=hooks(),events={};
    const module=load('src/components/SparkMaintenance.tsx',{
      react:h.react,'react/jsx-runtime':jsx,'firebase/firestore':{...sdk,getDocFromServer:async()=>{reads++;return{data:()=>({active:false,autoRotateEnabled:false})};}},
      '@/lib/auth-context':{useAuth:()=>({userDoc:{uid:'top',role:'top_admin',year:0}})},'@/lib/firebase':{db:()=>null},
      '@/lib/duty-actions':{advanceDutyYear:async()=>{}},'@/lib/conduct-actions':{ensureConductPeriod:async()=>{periodChecks++;}},
      '@/lib/spark-maintenance':{cleanupExpired:async()=>{}},'@/lib/utils':{todayKeyBangkok:()=> '2026-12-06'},
    },{navigator:{},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},document:{visibilityState:'visible',addEventListener:(k,fn)=>events[k]=fn,removeEventListener:()=>{}}});
    module.SparkMaintenance();h.effects.forEach(fn=>fn());return events;
  };
  const events=mount();await new Promise(resolve=>setImmediate(resolve));
  await events.visibilitychange();await events.visibilitychange();mount();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reads,6);assert.equal(periodChecks,1);
});
