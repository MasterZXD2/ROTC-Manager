"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { configureDutyRotation } from "@/lib/duty-actions";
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
        await configureDutyRotation({ year, enabled, fromDay, holidayDates: holidays.split(/[\s,]+/).filter(Boolean) });
        toast.success('บันทึกเวรอัตโนมัติแล้ว');
    }
    catch (e) {
        toast.error(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    }
    finally {
        setBusy(false);
    } };
    return <details className="rounded border p-3"><summary>เวรอัตโนมัติ ปี {year}</summary><div className="mt-3 space-y-3">{error && <p role="alert">{error}</p>}<label className="flex gap-2"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>เปิดเลื่อนเวรตามวันประเทศไทย</label><label className="block">วันเริ่ม<Input type="date" value={fromDay} onChange={e => setFromDay(e.target.value)}/></label><label className="block">วันหยุดเพิ่มเติม (YYYY-MM-DD บรรทัดละวัน)<textarea className="block w-full rounded border bg-background p-2" value={holidays} onChange={e => setHolidays(e.target.value)}/></label><p className="text-sm">ข้ามเสาร์–อาทิตย์ ประมวลผลเวรค้างเมื่อครูหรือแอดมินเปิดเว็บ แม้ไม่มีเช็คอิน ติ๊กเพื่อเลื่อนกลุ่มได้ทันที ปิดเพื่อหยุดการเลื่อนข้ามวัน เปิดใหม่เพื่อทำต่อ</p><Button onClick={save} disabled={busy || !loaded}>บันทึก</Button></div></details>;
}
