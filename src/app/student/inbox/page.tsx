"use client";
import { useState } from "react";
import Link from "next/link";
import { doc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth-context";
import { useNotifications, type Notification } from "@/lib/use-notifications";
import { RequireRole } from "@/components/RequireRole";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
function Inbox() {
    const { userDoc } = useAuth();
    const { items, error, ready } = useNotifications(userDoc?.uid);
    const [selected, setSelected] = useState<string | null>(null);
    const active = items.find(n => n.id === selected);
    const open = async (n: Notification) => { setSelected(n.id); if (n.readAt)
        return; try {
        if(!userDoc)return;
        if(n.uid===userDoc.uid)await updateDoc(doc(db(),'notifications',n.id),{readAt:serverTimestamp()});
        else await setDoc(doc(db(),'notificationReads',n.id+'_'+userDoc.uid),{uid:userDoc.uid,notificationId:n.id,year:n.year,readAt:serverTimestamp(),expiresAt:n.expiresAt});
    }
    catch (e) {
        toast.error(e instanceof Error ? e.message : 'บันทึกสถานะอ่านไม่สำเร็จ');
    } };
    return <main className="mx-auto max-w-3xl space-y-4 p-4"><Link href={userDoc?.role === 'admin_student' ? '/admin-student' : '/student/duty'}>← กลับหน้างาน</Link><h1 className="text-2xl font-bold">กล่องจดหมาย</h1><p className="text-sm text-muted-foreground">เก็บข้อความ 30 วัน ประวัติคะแนนยังดูได้ในหน้างาน</p>
 {error ? <p role="alert">โหลดจดหมายไม่สำเร็จ: {error}</p> : !ready ? <p>กำลังโหลด…</p> : items.length === 0 ? <p>ยังไม่มีจดหมาย</p> : <div className="grid gap-4 md:grid-cols-2"><ul className="space-y-2">{items.map(n => <li key={n.id}><button className={'w-full rounded-lg border p-3 text-left ' + (!n.readAt ? 'border-primary bg-primary/5' : '')} onClick={() => open(n)}><span className="font-semibold">{!n.readAt ? '● ' : ''}{n.title}</span><span className="mt-1 block text-xs text-muted-foreground">{new Date(n.createdAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</span></button></li>)}</ul><Card><CardContent className="space-y-3 pt-4">{active ? <><h2 className="font-bold">{active.title}</h2><p className="whitespace-pre-wrap break-words">{active.body}</p>{active.inactive ? <p>รายการนี้ถูกยกเลิกหรือไม่เปิดให้ใช้งานแล้ว</p> : active.target && ['/student/duty', '/student/checkin'].includes(active.target) ? <Button asChild><Link href={userDoc?.role === 'admin_student' ? '/admin-student' : active.target}>ดูข้อมูลปัจจุบัน</Link></Button> : null}</> : <p>เลือกจดหมายเพื่ออ่าน</p>}</CardContent></Card></div>}
 </main>;
}
export default function Page() { return <RequireRole allow={['student', 'admin_student', 'admin_teacher', 'admin', 'top_admin']}><Inbox /></RequireRole>; }
