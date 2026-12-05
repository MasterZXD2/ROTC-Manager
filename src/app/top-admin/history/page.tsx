"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {collection,documentId,getDocs,limit,orderBy,query,startAfter,where,type QueryDocumentSnapshot,type DocumentData} from "firebase/firestore";
import {db} from "@/lib/firebase";
import {RequireRole} from "@/components/RequireRole";
import {Card,CardContent} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
const TYPES:Record<string,string>={users:'ผู้ใช้/สิทธิ์/สถานะ',pendingStudents:'รายชื่อรอลงทะเบียน',groups:'กลุ่มจราจร',yearConfigs:'เกณฑ์/วันหยุด/เวรอัตโนมัติ',config:'ตั้งค่าระบบ',tasks:'งาน',taskCompletions:'ผลการทำงาน',activities:'กิจกรรม',checkins:'เช็คอินจราจร',activityCheckins:'เช็คอินกิจกรรม',dutyLogs:'ตรวจเวร',dutyDays:'จัดเวรรายวัน',attendanceExemptions:'ยกเว้นเข้าเวร',activityExemptions:'ยกเว้นกิจกรรม',swapRequests:'สลับเวร',conductEntries:'ปรับคะแนน',conductPeriods:'รอบคะแนน/เกณฑ์ผ่าน',characterEvaluations:'คุณลักษณะเดิม',sessions:'เวรเดิม',blockedUsers:'ระงับบัญชี',checkin:'เช็คอิน (เดิม)',group_create:'สร้างกลุ่ม (เดิม)',group_update:'แก้กลุ่ม (เดิม)',group_delete:'ลบกลุ่ม (เดิม)',role_change:'สิทธิ์ (เดิม)',delete_user:'ลบผู้ใช้ (เดิม)',task_create:'สร้างงาน (เดิม)',task_check:'ผลงาน (เดิม)',config_change:'ตั้งค่า (เดิม)'};
interface Log {id:string;type:string;timestamp:number;userName:string;year?:number;details:Record<string,unknown>}
function History(){
 const [type,setType]=useState(''),[year,setYear]=useState(''),[days,setDays]=useState(15),[logs,setLogs]=useState<Log[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[hasMore,setHasMore]=useState(false),[refresh,setRefresh]=useState(0),[now,setNow]=useState(Date.now());
 const cursor=useRef<QueryDocumentSnapshot<DocumentData>|null>(null),generation=useRef(0),locked=useRef(false);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(t);},[]);
 const load=async(reset:boolean,gen:number)=>{
  if(locked.current&&!reset)return;locked.current=true;setBusy(true);setError('');
  try{const cutoff=Date.now()-Math.min(days,15)*86400000;
   const constraints=[where('timestamp','>=',cutoff),...(type?[where('type','==',type)]:[]),...(year?[where('year','==',Number(year))]:[]),orderBy('timestamp','desc'),orderBy(documentId(),'desc'),...(!reset&&cursor.current?[startAfter(cursor.current)]:[]),limit(50)];
   const result=await getDocs(query(collection(db(),'activityLogs'),...constraints));if(gen!==generation.current)return;
   const page=result.docs.map(d=>({id:d.id,...d.data()}) as Log);cursor.current=result.docs.at(-1)??null;setHasMore(result.size===50);setLogs(prev=>reset?page:[...prev,...page.filter(n=>!prev.some(p=>p.id===n.id))]);
  }catch(e){if(gen===generation.current)setError(e instanceof Error?e.message:'โหลดไม่สำเร็จ');}finally{if(gen===generation.current){locked.current=false;setBusy(false);}}
 };
 useEffect(()=>{const gen=++generation.current;cursor.current=null;setLogs([]);setHasMore(false);void load(true,gen);return()=>{generation.current++;};},[type,year,days,refresh]);
 return <main className="mx-auto max-w-4xl space-y-4 p-4"><Link href="/top-admin">← กลับ</Link><h1 className="text-2xl font-bold">ประวัติทั้งหมด</h1><p className="text-sm text-muted-foreground">เก็บ 15 วัน · ล้างข้อมูลเมื่อผู้ดูแลสูงสุดเปิดเว็บ (สูงสุด 200 รายการต่อรอบ) · ไม่เปลี่ยนอายุประวัติเช็คอิน</p><div className="flex flex-wrap gap-2">
 <select aria-label="ประเภทเหตุการณ์" className="rounded border bg-background p-2" value={type} onChange={e=>setType(e.target.value)}><option value="">ทุกประเภท</option>{Object.entries(TYPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
 <select aria-label="ชั้นปี" className="rounded border bg-background p-2" value={year} onChange={e=>setYear(e.target.value)}><option value="">ทุกชั้นปี</option>{[1,2,3,4,5].map(y=><option key={y} value={y}>ปี {y}</option>)}</select>
 <select aria-label="ช่วงเวลา" className="rounded border bg-background p-2" value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,7,15].map(d=><option key={d} value={d}>{d} วัน</option>)}</select><Button variant="outline" disabled={busy} onClick={()=>setRefresh(x=>x+1)}>รีเฟรช</Button></div>
 {error&&<p role="alert">{error}</p>}{!busy&&!error&&logs.length===0&&<p>ไม่มีประวัติในช่วงนี้</p>}
 {logs.filter(l=>l.timestamp>now-15*86400000).map(log=><Card key={log.id}><CardContent className="space-y-2 pt-4"><p className="font-semibold">{TYPES[log.type]??log.type} · {log.details.action==='create'?'เพิ่ม':log.details.action==='delete'?'ลบ':'แก้ไข'}</p><p className="text-sm">{new Date(log.timestamp).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})} · {log.userName}{log.year?' · ปี '+log.year:''}</p><p>{String(log.details.target??'')}</p>{!!log.details.reason&&<p>เหตุผล: {String(log.details.reason)}</p>}
 {log.details.changes?<details><summary>ดูค่าเดิม → ค่าใหม่</summary><ul className="space-y-1 text-sm">{Object.entries(log.details.changes as Record<string,{before:unknown;after:unknown}>).map(([field,value])=><li key={field} className="break-all"><b>{field}</b>: {JSON.stringify(value.before)} → {JSON.stringify(value.after)}</li>)}</ul></details>:<p className="break-all text-sm">{JSON.stringify(log.details)}</p>}</CardContent></Card>)}
 {busy&&<p>กำลังโหลด…</p>}{hasMore&&<Button disabled={busy} onClick={()=>load(false,generation.current)}>โหลดเพิ่ม</Button>}
 </main>;
}
export default function Page(){return <RequireRole allow={['top_admin']}><History/></RequireRole>;}
