"use client";

import { useAuth } from "@/lib/auth-context";
import { RequireRole } from "@/components/RequireRole";
import { AdminActivitiesTab } from "@/components/AdminActivitiesTab";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LogOut, ArrowLeft } from "lucide-react";
import Link from "next/link";

function ActivitiesInner() {
  const { userDoc, signOut } = useAuth();

  if (!userDoc) return null;

  return (
    <main className="mx-auto max-w-5xl p-4">
      <header className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link href="/top-admin">
            <Button variant="ghost" size="icon">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <div>
            <div className="text-xs text-muted-foreground">Top Admin</div>
            <div className="font-semibold">กิจกรรม (ทุกชั้นปี)</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button variant="ghost" size="icon" onClick={signOut}>
            <LogOut className="h-5 w-5" />
          </Button>
        </div>
      </header>

      <nav className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/top-admin" className="rounded border px-3 py-1">ตั้งค่า</Link>
        <Link href="/top-admin/admins" className="rounded border px-3 py-1">จัดการแอดมิน</Link>
        <Link href="/top-admin/users" className="rounded border px-3 py-1">ผู้ใช้ทั้งหมด</Link>
        <Link href="/top-admin/checkins" className="rounded border px-3 py-1">การเช็คอิน</Link>
        <Link href="/top-admin/groups" className="rounded border px-3 py-1">กลุ่มจราจร</Link>
        <Link href="/top-admin/activities" className="rounded bg-primary px-3 py-1 text-primary-foreground">กิจกรรม</Link>
        <Link href="/top-admin/tasks" className="rounded border px-3 py-1">งานทุกชั้นปี</Link>
        <Link href="/top-admin/history" className="rounded border px-3 py-1">ประวัติทั้งหมด</Link>
        <Link href="/top-admin/quick-checkin" className="rounded border px-3 py-1">เช็คอินด่วน</Link>
        <Link href="/top-admin/conduct" className="rounded border px-3 py-1">คะแนนความประพฤติ</Link>
      </nav>

      <AdminActivitiesTab userDoc={userDoc} />
    </main>
  );
}

export default function Page() {
  return (
    <RequireRole allow={["top_admin"]}>
      <ActivitiesInner />
    </RequireRole>
  );
}
