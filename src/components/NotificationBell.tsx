"use client";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isStudentOrLeaderStatus } from "@/lib/profile";
import { useNotifications } from "@/lib/use-notifications";
export function NotificationBell() {
    const { userDoc } = useAuth();
    const eligible = !!userDoc && isStudentOrLeaderStatus(userDoc);
    const { items, error } = useNotifications(eligible ? userDoc.uid : undefined);
    if (!eligible)
        return null;
    const unread = items.filter(n => !n.readAt).length;
    return <div className="flex justify-end border-b px-4 py-2"><Link href="/student/inbox" aria-label={error ? 'กล่องจดหมาย โหลดจำนวนไม่สำเร็จ' : 'กล่องจดหมาย ยังไม่อ่าน ' + unread + ' ฉบับ'} className="relative inline-flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-muted"><Bell className="h-5 w-5"/><span className="text-sm">กล่องจดหมาย</span>{unread > 0 && <span className="rounded-full bg-destructive px-2 text-xs text-destructive-foreground">{unread}</span>}{error && <span>!</span>}</Link></div>;
}
