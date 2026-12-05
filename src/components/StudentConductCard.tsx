"use client";
import { useConductData } from "@/lib/use-conduct";
import { conductPassed } from "@/lib/conduct";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
export function StudentConductCard({ uid, year, privateEntries = false }: {
    uid: string;
    year: number;
    privateEntries?: boolean;
}) {
    const data = useConductData(uid, privateEntries ? year : undefined, privateEntries);
    const balance = data.balances[0], score = balance?.score ?? 100;
    const allowance = data.period?.maxDeductionsByYear[String(balance?.year ?? year)] ?? 20;
    return <Card className="mb-3"><CardHeader><CardTitle>คะแนนความประพฤติ</CardTitle></CardHeader><CardContent className="space-y-3">
    <select aria-label="รอบคะแนน" className="w-full rounded border bg-background p-2" value={data.periodId} onChange={e => data.selectPeriod(e.target.value)}><option value="">รอบปัจจุบัน</option>{data.periods.map(p => <option key={p.id} value={p.id}>{p.label}{p.status === 'closed' ? ' (ปิดรอบ)' : ''}</option>)}</select>
    {data.error ? <p role="alert">โหลดคะแนนไม่สำเร็จ: {data.error}</p> : !data.ready ? <p>กำลังโหลดคะแนน…</p> : !data.period ? <p>ยังไม่เปิดรอบคะแนน</p> : <>
      <p className="text-xl font-bold">{score}/100 · {conductPassed(score, allowance) ? 'ผ่าน' : 'ไม่ผ่าน'}</p><p>ผ่านเมื่อหักไม่เกิน {allowance} คะแนน</p>
      {data.entries.length === 0 ? <p>ยังไม่มีการปรับคะแนน</p> : <ul className="space-y-3">{data.entries.map(e => <li key={e.id} className="rounded border p-3"><p className="font-medium">{e.delta > 0 ? '+' : ''}{e.delta} คะแนน · คงเหลือ {e.after}</p><p className="whitespace-pre-wrap break-words">{e.reason}</p><p className="text-sm text-muted-foreground">{new Date(e.createdAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} · {e.actorName || 'ไม่เปิดเผยชื่อผู้ปรับ'}</p></li>)}</ul>}
    </>}
  </CardContent></Card>;
}
