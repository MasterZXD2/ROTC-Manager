"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db, firebaseApp, getFunctions, httpsCallable } from "@/lib/firebase";
import { todayKeyBangkok } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
export function DutyRotationSettings({ year }: {
    year: number;
}) {
    const [enabled, setEnabled] = useState(false), [fromDay, setFromDay] = useState(todayKeyBangkok()), [holidays, setHolidays] = useState(''), [busy, setBusy] = useState(false), [loaded, setLoaded] = useState(false), [error, setError] = useState('');
    useEffect(() => { setLoaded(false); return onSnapshot(doc(db(), 'yearConfigs/year' + year), s => { const d = s.data(); setError(d?.autoRotateError ?? ''); setEnabled(d?.autoRotateEnabled ?? false); setFromDay(d?.autoRotateFromDay ?? todayKeyBangkok()); setHolidays((d?.holidayDates ?? []).join('\n')); setLoaded(true); }, e => setError(e.message)); }, [year]);
    const save = async () => { setBusy(true); try {
        await httpsCallable(getFunctions(firebaseApp(), 'asia-southeast1'), 'configureDutyRotation')({ year, enabled, fromDay, holidayDates: holidays.split(/[\s,]+/).filter(Boolean) });
        toast.success('บันทึกเวรอัตโนมัติแล้ว');
    }
    catch (e) {
        toast.error(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    }
    finally {
        setBusy(false);
    } };
    return <details className="rounded border p-3"><summary>เวรอัตโนมัติ ปี {year}</summary><div className="mt-3 space-y-3">{error && <p role="alert">{error}</p>}<label className="flex gap-2"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>เปิดเลื่อนเวรเวลา 00:00 ประเทศไทย</label><label className="block">วันเริ่ม<Input type="date" value={fromDay} onChange={e => setFromDay(e.target.value)}/></label><label className="block">วันหยุดเพิ่มเติม (YYYY-MM-DD บรรทัดละวัน)<textarea className="block w-full rounded border bg-background p-2" value={holidays} onChange={e => setHolidays(e.target.value)}/></label><p className="text-sm">ข้ามเสาร์–อาทิตย์ ปิดเวรวันก่อนหน้าอัตโนมัติแม้ไม่มีเช็คอิน รายชื่อเวรวันนี้ล็อกไว้ การแก้กลุ่มใช้กับเวรถัดไป</p><Button onClick={save} disabled={busy || !loaded}>บันทึก</Button></div></details>;
}
