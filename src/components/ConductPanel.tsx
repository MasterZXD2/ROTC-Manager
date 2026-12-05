"use client";
import { useEffect, useRef, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { firebaseApp, db, getFunctions, httpsCallable } from "@/lib/firebase";
import { useAuth } from "@/lib/auth-context";
import { useConductData } from "@/lib/use-conduct";
import { nextConductScore } from "@/lib/conduct";
import { formatUserName, isStudentOrLeaderStatus } from "@/lib/profile";
import type { UserDoc } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ConfirmProvider";
import { StudentConductCard } from "@/components/StudentConductCard";
import { toast } from "sonner";
import Link from "next/link";
export function ConductPanel() {
    const { userDoc } = useAuth();
    const top = userDoc?.role === 'top_admin';
    const confirm = useConfirm();
    const [pickedYear, setYear] = useState(1), [uid, setUid] = useState(''), [users, setUsers] = useState<UserDoc[]>([]), [delta, setDelta] = useState('-1'), [reason, setReason] = useState(''), [showActor, setShowActor] = useState(true), [busy, setBusy] = useState(false), [label, setLabel] = useState(''), [threshold, setThreshold] = useState('20'), [error, setError] = useState('');
    const year = top ? pickedYear : userDoc?.year ?? 1;
    const data = useConductData(uid || undefined, year, true);
    const pending = useRef<{
        payload: string;
        requestId: string;
    } | null>(null);
    const startPending = useRef<{
        label: string;
        requestId: string;
    } | null>(null);
    useEffect(() => { setUid(''); setUsers([]); return onSnapshot(query(collection(db(), 'users'), where('year', '==', year)), s => setUsers(s.docs.map(d => d.data() as UserDoc).filter(isStudentOrLeaderStatus)), e => setError(e.message)); }, [year]);
    useEffect(() => { setThreshold(String(data.period?.maxDeductionsByYear[String(year)] ?? 20)); }, [data.period, year]);
    const call = (name: string, input: unknown) => httpsCallable(getFunctions(firebaseApp(), 'asia-southeast1'), name)(input);
    const adjust = async () => {
        if (!uid || !data.period || !data.ready || data.error)
            return;
        try {
            const before = data.balances.find(b => b.studentUid === uid)?.score ?? 100, after = nextConductScore(before, Number(delta));
            if (!reason.trim() || reason.trim().length > 1000)
                throw Error('กรอกเหตุผลไม่เกิน 1000 ตัวอักษร');
            const person = users.find(u => u.uid === uid);
            if (!person)
                throw Error('ไม่พบรายชื่อนักเรียน');
            if (!await confirm({ title: 'ยืนยันปรับคะแนน ' + formatUserName(person), description: before + ' → ' + after + ' คะแนน: ' + reason.trim() + (showActor ? ' · แสดงชื่อผู้ปรับ' : ' · ซ่อนชื่อผู้ปรับ'), confirmLabel: 'บันทึก' }))
                return;
            setBusy(true);
            const payload = { periodId: data.period.id, studentUid: uid, delta: Number(delta), reason: reason.trim(), showActor };
            const serialized = JSON.stringify(payload);
            if (pending.current?.payload !== serialized)
                pending.current = { payload: serialized, requestId: crypto.randomUUID() };
            await call('adjustConduct', { ...payload, requestId: pending.current.requestId });
            pending.current = null;
            setReason('');
            toast.success('บันทึกคะแนนแล้ว');
        }
        catch (e) {
            toast.error(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
        }
        finally {
            setBusy(false);
        }
    };
    const start = async () => {
        if (!label.trim())
            return toast.error('กรอกชื่อรอบปีการศึกษา');
        if (!await confirm({ title: 'เปิดรอบคะแนนใหม่?', description: 'ทุกคนเริ่ม 100 คะแนน เก็บรอบเดิมไว้ ผลประเมินรวมอาจเปลี่ยน เกณฑ์เริ่มต้นหักได้ 20 คะแนนทุกปี', confirmLabel: 'เปิดรอบ' }))
            return;
        setBusy(true);
        try {
            if (startPending.current?.label !== label.trim())
                startPending.current = { label: label.trim(), requestId: crypto.randomUUID() };
            await call('startConductPeriod', { ...startPending.current, maxDeductionsByYear: { 1: 20, 2: 20, 3: 20, 4: 20, 5: 20 } });
            startPending.current = null;
            data.selectPeriod('');
            setLabel('');
            toast.success('เปิดรอบคะแนนแล้ว');
        }
        catch (e) {
            toast.error(e instanceof Error ? e.message : 'เปิดรอบไม่สำเร็จ');
        }
        finally {
            setBusy(false);
        }
    };
    const saveThreshold = async () => { setBusy(true); try {
        await call('setConductThreshold', { periodId: data.periodId, year, maxDeduction: Number(threshold) });
        toast.success('บันทึกเกณฑ์แล้ว');
    }
    catch (e) {
        toast.error(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    }
    finally {
        setBusy(false);
    } };
    return <main className="mx-auto max-w-3xl space-y-4 p-4"><Link href={top ? '/top-admin' : '/admin-teacher'}>← กลับ</Link><h1 className="text-2xl font-bold">คะแนนความประพฤติ</h1>
    {error && <p role="alert">{error}</p>}
    {top && <div className="flex flex-wrap gap-2 rounded border p-3"><Input aria-label="ชื่อรอบปีการศึกษา" placeholder="ชื่อรอบปีการศึกษา" value={label} onChange={e => setLabel(e.target.value)} maxLength={100}/><Button disabled={busy} onClick={start}>เปิดรอบใหม่</Button></div>}
    <label className="block">ชั้นปี <select aria-label="ชั้นปี" className="rounded border bg-background p-2" value={year} disabled={!top} onChange={e => setYear(Number(e.target.value))}>{[1, 2, 3, 4, 5].map(y => <option key={y} value={y}>ปี {y}</option>)}</select></label>
    {data.error ? <p role="alert">{data.error}</p> : !data.ready ? <p>กำลังโหลดคะแนน…</p> : !data.period ? <p>ผู้ดูแลสูงสุดต้องเปิดรอบคะแนนก่อน</p> : <>
      <p>รอบ: {data.period.label}</p>
      {top && <div className="flex items-center gap-2"><label>หักไม่เกิน<Input aria-label="เกณฑ์คะแนนที่หักได้" type="number" min={0} max={100} value={threshold} onChange={e => setThreshold(e.target.value)}/></label><Button disabled={busy} onClick={saveThreshold}>บันทึกเกณฑ์ปี {year}</Button></div>}
      <label className="block">นักเรียน<select aria-label="นักเรียน" className="block w-full rounded border bg-background p-2" value={uid} onChange={e => setUid(e.target.value)}><option value="">เลือกนักเรียน</option>{[...users].sort((a, b) => a.fullName.localeCompare(b.fullName, 'th')).map(u => <option key={u.uid} value={u.uid}>{formatUserName(u)} · {u.studentId}</option>)}</select></label>
      <label className="block">คะแนนเพิ่ม (+) / ลด (-)<Input type="number" step={1} min={-100} max={100} value={delta} onChange={e => setDelta(e.target.value)}/></label>
      <label className="block">เหตุผล (การชดเชยให้ระบุรายการเดิม)<textarea className="block w-full rounded border bg-background p-2" value={reason} maxLength={1000} onChange={e => setReason(e.target.value)}/></label>
      <label className="flex gap-2"><input type="checkbox" checked={showActor} onChange={e => setShowActor(e.target.checked)}/>แสดงชื่อผู้ปรับให้นักเรียนทราบ</label>
      <Button onClick={adjust} disabled={busy || !uid}>ยืนยันปรับคะแนน</Button>
      {uid && <StudentConductCard key={uid} uid={uid} year={year} privateEntries/>}
    </>}
  </main>;
}
