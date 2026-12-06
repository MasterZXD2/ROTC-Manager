"use client";
import { useState } from 'react';
import { reverseConduct } from '@/lib/conduct-actions';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ConfirmProvider';
import { toast } from 'sonner';
import { useConductData } from "@/lib/use-conduct";
import { conductPassed } from "@/lib/conduct";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
export function StudentConductCard({ uid, year, privateEntries = false }: {
    uid: string;
    year: number;
    privateEntries?: boolean;
}) {
    const confirm=useConfirm(),[busy,setBusy]=useState(false);
    const undo=async(id:string)=>{
      if(!await confirm({title:'ยกเลิกการปรับคะแนนนี้?',description:'คืนคะแนนด้วยรายการใหม่และเก็บหลักฐานเดิมไว้ หากยอดเกิน 0–100 ต้องยกเลิกรายการที่เกี่ยวข้องตามลำดับ',confirmLabel:'ยกเลิกการปรับคะแนน'}))return;
      setBusy(true);try{await reverseConduct(id);toast.success('ยกเลิกการปรับคะแนนแล้ว');}catch(e){toast.error(e instanceof Error?e.message:'ยกเลิกไม่สำเร็จ');}finally{setBusy(false);}
    };
    const [expanded,setExpanded]=useState(privateEntries),[historyLimit,setHistoryLimit]=useState(50);
    const data = useConductData({studentUid:uid,year:privateEntries?year:undefined,privateEntries,includeHistory:expanded,historyLimit});
    const balance = data.balances[0], score = balance?.score ?? 100;
    const allowance = data.period?.maxDeductionsByYear[String(balance?.year ?? year)] ?? 20;
    return <Card className="mb-3"><CardHeader><CardTitle>คะแนนความประพฤติ</CardTitle></CardHeader><CardContent className="space-y-3">

    {data.error ? <p role="alert">โหลดคะแนนไม่สำเร็จ: {data.error}</p> : !data.ready ? <p>กำลังโหลดคะแนน…</p> : !data.period ? <p>ยังไม่เปิดรอบคะแนน</p> : <>
      <p className={`text-xl font-bold ${conductPassed(score,allowance)?'text-green-700 dark:text-green-400':'text-red-700 dark:text-red-400'}`}>{score}/100 · {conductPassed(score, allowance) ? 'ผ่าน' : 'ไม่ผ่าน'}</p><p>ผ่านเมื่อหักไม่เกิน {allowance} คะแนน</p>
      <details open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}><summary className="cursor-pointer font-medium">ประวัติปรับคะแนน</summary>
      {expanded && (data.entriesError?<p role="alert">{data.entriesError}</p>:!data.entriesReady?<p>กำลังโหลดประวัติ…</p>:<>
      {data.entries.length === 0 ? <p>ยังไม่มีการปรับคะแนน</p> : <ul className="space-y-3">{data.entries.map(e => <li key={e.id} className="rounded border p-3"><p className="font-medium">{e.delta > 0 ? '+' : ''}{e.delta} คะแนน · คงเหลือ {e.after}</p><p className="whitespace-pre-wrap break-words">{e.reason}</p><p className="text-sm text-muted-foreground">{new Date(e.createdAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} · {e.actorName || 'ไม่เปิดเผยชื่อผู้ปรับ'}</p>{data.entries.some(r=>r.reversesEntryId===e.id)?<p className="text-sm text-muted-foreground">ยกเลิกแล้ว</p>:privateEntries&&!e.reversesEntryId&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>undo(e.id)}>ยกเลิกการปรับคะแนน</Button>}</li>)}</ul>}
      {data.hasMore&&<Button variant="outline" onClick={()=>setHistoryLimit(n=>n+50)}>โหลดประวัติเพิ่ม</Button>}
      </>)}
      </details>
    </>}
  </CardContent></Card>;
}
