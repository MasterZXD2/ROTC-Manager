"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { RequireRole } from "@/components/RequireRole";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Trash2, FlaskConical, UserPlus, Pencil, Upload, Wrench, Download } from "lucide-react";
import {
  deleteUserAndCheckins,
  setUserRole,
  setUserStatus,
  setUserYear,
  setUserTester,
  setUserTrafficRepair,
  createInviteCode,
} from "@/lib/actions";
import { useAuth } from "@/lib/auth-context";
import Link from "next/link";
import type { UserDoc, Role, UserStatus } from "@/lib/types";
import { EditUserModal } from "@/components/EditUserModal";
import { BulkImportModal } from "@/components/BulkImportModal";
import { RosterExportModal } from "@/components/RosterExportModal";
import { UserEvaluationTab } from "@/components/UserEvaluationTab";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmProvider";
import { formatUserName, isProfileComplete, getUserStatus } from "@/lib/profile";

function UsersInner() {
  const { userDoc: me } = useAuth();
  const confirm = useConfirm();
  const [users, setUsers] = useState<UserDoc[]>([]);
  const [usersReady, setUsersReady] = useState(false), [usersError, setUsersError] = useState("");
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [profileFilter, setProfileFilter] = useState<"all" | "incomplete">("all");
  const [sortMode, setSortMode] = useState<"name" | "classroom">("name");
  const [evaluationYearFilter, setEvaluationYearFilter] = useState<string>("1");
  const [busy, setBusy] = useState<string | null>(null);
  const [invCode, setInvCode] = useState<{ value: string; expiresAt: number } | null>(null);
  const [busyInv, setBusyInv] = useState(false);
  const [editing, setEditing] = useState<UserDoc | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [subTab, setSubTab] = useState<"manage" | "evaluation">("manage");

  const newInvCode = async () => {
    if (!me) return;
    setBusyInv(true);
    try {
      const r = await createInviteCode({ callerUid: me.uid });
      setInvCode({ value: r.code, expiresAt: r.expiresAt });
      toast.success("สร้างรหัสเชิญแล้ว");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally { setBusyInv(false); }
  };

  useEffect(() => {
    const q = query(collection(db(), "users"));
    const unsub = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      setUsers(
        snap.docs
          .map((d) => d.data() as UserDoc)
          .sort((a, b) =>
            (a.fullName || a.email || a.uid).localeCompare(b.fullName || b.email || b.uid, "th"),
          ),
      );
      setUsersReady(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
      setUsersError("");
    }, e => { setUsersReady(false); setUsersError(e.message); });
    return () => unsub();
  }, []);

  const baseFiltered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return users.filter((u) => {
      if (yearFilter && String(u.year) !== yearFilter) return false;
      if (profileFilter === "incomplete" && isProfileComplete(u)) return false;
      if (!s) return true;
      return [u.fullName, u.nickname, u.studentId, u.email, u.classroom, u.uid]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(s));
    });
  }, [users, search, yearFilter, profileFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<UserStatus, number> = { student: 0, leader: 0, teacher: 0 };
    for (const u of baseFiltered) {
      counts[getUserStatus(u)]++;
    }
    return counts;
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    return baseFiltered
      .filter((u) => (statusFilter ? getUserStatus(u) === statusFilter : true))
      .sort((a, b) => {
        const nameA = a.fullName || a.email || a.uid;
        const nameB = b.fullName || b.email || b.uid;
        if (sortMode === "classroom") {
          return (a.classroom || "").localeCompare(b.classroom || "", "th", { numeric: true })
            || nameA.localeCompare(nameB, "th", { numeric: true });
        }
        return nameA.localeCompare(nameB, "th", { numeric: true });
      });
  }, [baseFiltered, statusFilter, sortMode]);

  const changeRole = async (uid: string, role: Role) => {
    if (!me) return;
    setBusy(uid);
    try {
      await setUserRole(me.uid, uid, role);
      toast.success("เปลี่ยนสิทธิ์แล้ว");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally { setBusy(null); }
  };

  const changeYear = async (uid: string, year: number) => {
    if (!me) return;
    setBusy(uid);
    try {
      await setUserYear(me.uid, uid, year);
      toast.success(`ย้ายไปปี ${year} แล้ว`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally { setBusy(null); }
  };

  const changeStatus = async (uid: string, status: UserStatus) => {
    if (!me) return;
    setBusy(uid);
    try {
      await setUserStatus(me.uid, uid, status);
      toast.success("เปลี่ยนสถานะแล้ว");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally {
      setBusy(null);
    }
  };

  const toggleTester = async (uid: string, current: boolean) => {
    if (!me) return;
    setBusy(uid);
    try {
      await setUserTester(me.uid, uid, !current);
      toast.success(current ? "ปิดโหมด Tester" : "เปิดโหมด Tester");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally { setBusy(null); }
  };

  const toggleTrafficRepair = async (uid: string, current: boolean) => {
    if (!me) return;
    setBusy(uid);
    try {
      await setUserTrafficRepair(me.uid, uid, !current);
      toast.success(current ? "ปิดสถานะกำลังซ่อมแล้ว" : "เปิดสถานะกำลังซ่อมแล้ว");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ไม่สำเร็จ");
    } finally { setBusy(null); }
  };

  const del = async (uid: string, name: string) => {
    if (!me) return;
    const ok = await confirm({
      title: `ลบ ${name}?`,
      description: "ประวัติเช็คอินทั้งหมดของผู้ใช้นี้จะถูกลบด้วย\nหมายเหตุ: ลบ Auth account ต้องเข้า Firebase Console เอง",
      destructive: true,
      confirmLabel: "ลบ",
    });
    if (!ok) return;
    setBusy(uid);
    try {
      await deleteUserAndCheckins(me.uid, uid);
      toast.success("ลบผู้ใช้แล้ว");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ลบไม่สำเร็จ");
    } finally { setBusy(null); }
  };

  const handleExport = () => {
    if (!yearFilter) {
      toast.warning("กรุณาเลือกชั้นปีก่อนส่งออกรายชื่อ");
      return;
    }
    setShowExportModal(true);
  };

  return (
    <main className="mx-auto max-w-4xl p-4">
      <Nav />
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">
            {subTab === "manage" ? `ผู้ใช้ทั้งหมด (นักเรียน ${statusCounts.student} คน)` : "ผลประเมินผู้ใช้"}
          </h1>
          {subTab === "manage" && (
            <div className="mt-1 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                นักเรียน: {statusCounts.student} คน
              </span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                หัวหน้า: {statusCounts.leader} คน
              </span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                ครู: {statusCounts.teacher} คน
              </span>
            </div>
          )}
        </div>
        {subTab === "manage" && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleExport}>
              <Download className="mr-1 h-4 w-4" />ส่งออกรายชื่อ
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
              <Upload className="mr-1 h-4 w-4" />นำเข้านักเรียน
            </Button>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={subTab === "manage" ? "default" : "outline"}
          onClick={() => setSubTab("manage")}
        >
          จัดการข้อมูล
        </Button>
        <Button
          size="sm"
          variant={subTab === "evaluation" ? "default" : "outline"}
          onClick={() => setSubTab("evaluation")}
        >
          ผลประเมิน
        </Button>
      </div>

      {subTab === "manage" ? (
        <>
          <Card className="mb-4 border-blue-300">
            <CardContent className="pt-4">
              <div className="mb-1 text-sm font-semibold text-blue-700">รหัสเชิญสำหรับ Login (ทุกชั้นปี)</div>
              <p className="mb-3 text-xs text-muted-foreground">
                รหัสจาก Top Admin — นักเรียนใหม่กรอกตอนสมัคร เลือกชั้นปีเองได้
              </p>
              {invCode ? (
                <div className="space-y-1">
                  <div className="text-3xl font-bold tracking-widest text-blue-700">{invCode.value}</div>
                  <p className="text-xs text-muted-foreground">
                    หมดอายุ {new Date(invCode.expiresAt).toLocaleTimeString("th-TH", {
                      timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", second: "2-digit",
                    })}
                  </p>
                  <Button variant="outline" size="sm" onClick={newInvCode} disabled={busyInv}>สร้างใหม่</Button>
                </div>
              ) : (
                <Button onClick={newInvCode} disabled={busyInv}>
                  <UserPlus className="mr-2 h-4 w-4" />สร้างรหัสเชิญ (5 นาที · ใช้ได้ทุกชั้นปี)
                </Button>
              )}
            </CardContent>
          </Card>

          <div className="mb-3 flex flex-wrap gap-2">
            <Input
              placeholder="ค้นหาชื่อ / ชื่อเล่น / รหัส นร."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs"
            />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as "name" | "classroom")}
              className="h-11 rounded-lg border bg-background px-3"
              aria-label="เรียงผู้ใช้"
            >
              <option value="name">เรียงตามลำดับตัวอักษร</option>
              <option value="classroom">เรียงตามห้อง</option>
            </select>
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="h-11 rounded-lg border px-3"
            >
              <option value="">ทุกชั้นปี</option>
              {[1, 2, 3, 4, 5].map((y) => (
                <option key={y} value={y}>ปี {y}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-11 rounded-lg border px-3"
              aria-label="กรองตามสถานะ"
            >
              <option value="">ทุกสถานะ</option>
              <option value="student">สถานะ: นักเรียน ({statusCounts.student})</option>
              <option value="leader">สถานะ: หัวหน้า ({statusCounts.leader})</option>
              <option value="teacher">สถานะ: ครู ({statusCounts.teacher})</option>
            </select>
            <select
              value={profileFilter}
              onChange={(e) => setProfileFilter(e.target.value as "all" | "incomplete")}
              className="h-11 rounded-lg border px-3"
            >
              <option value="all">ทุกสถานะข้อมูล</option>
              <option value="incomplete">ข้อมูลไม่ครบ</option>
            </select>
          </div>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-3 py-2">ชื่อ</th>
                <th className="px-3 py-2">ห้อง</th>
                <th className="px-3 py-2">ชั้นปี</th>
                <th className="px-3 py-2">รหัส นร.</th>
                <th className="px-3 py-2">สถานะ</th>
                <th className="px-3 py-2">สิทธิ์</th>
                <th className="px-3 py-2">Tester</th>
                <th className="px-3 py-2">ซ่อม</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => (
                <tr key={u.uid} className="border-b last:border-0">
                  <td className="px-3 py-2">
                    <div>{formatUserName(u) || u.email}</div>
                    {u.nickname && <div className="text-xs text-muted-foreground">{u.nickname}</div>}
                    <div className="font-mono text-xs text-muted-foreground" title={u.uid}>
                      UID: {u.uid.slice(0, 8)}...
                    </div>
                    {!isProfileComplete(u) && (
                      <div className="mt-1 text-xs font-medium text-amber-700">ข้อมูลไม่ครบ</div>
                    )}
                  </td>
                  <td className="px-3 py-2">{u.classroom || "—"}</td>
                  <td className="px-3 py-2">
                    <select
                      value={u.year || ""}
                      disabled={busy === u.uid}
                      onChange={(e) => changeYear(u.uid, Number(e.target.value))}
                      className="h-8 rounded border px-2 text-xs"
                    >
                      <option value="" disabled>—</option>
                      {[1, 2, 3, 4, 5].map((y) => (
                        <option key={y} value={y}>ปี {y}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">{u.studentId || "—"}</td>
                  <td className="px-3 py-2">
                    <select
                      value={getUserStatus(u)}
                      disabled={busy === u.uid}
                      onChange={(e) => changeStatus(u.uid, e.target.value as UserStatus)}
                      className={`h-8 rounded border px-2 text-xs font-medium ${
                        getUserStatus(u) === "student"
                          ? "border-sky-300 bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300"
                          : getUserStatus(u) === "leader"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : "border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      }`}
                      aria-label="สถานะ"
                    >
                      <option value="student">นักเรียน</option>
                      <option value="leader">หัวหน้า</option>
                      <option value="teacher">ครู</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={u.role}
                      disabled={busy === u.uid || u.uid === me?.uid}
                      onChange={(e) => changeRole(u.uid, e.target.value as Role)}
                      className="h-8 rounded border px-2 text-xs"
                    >
                      <option value="student">นักเรียน</option>
                      <option value="admin_student">Admin (นักเรียน)</option>
                      <option value="admin_teacher">Admin (ครู)</option>
                      <option value="top_admin">Top Admin</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <Button
                      variant={u.isTester ? "default" : "outline"}
                      size="sm"
                      disabled={busy === u.uid}
                      onClick={() => toggleTester(u.uid, !!u.isTester)}
                      className="h-8"
                      title={u.isTester ? "ปิดโหมด Tester" : "เปิดโหมด Tester (ข้าม GPS/เวลา/โควต้า)"}
                    >
                      <FlaskConical className="mr-1 h-3 w-3" />
                      {u.isTester ? "เปิด" : "ปิด"}
                    </Button>
                  </td>
                  <td className="px-3 py-2">
                    <Button
                      variant={u.isTrafficRepair ? "default" : "outline"}
                      size="sm"
                      disabled={busy === u.uid}
                      onClick={() => toggleTrafficRepair(u.uid, !!u.isTrafficRepair)}
                      className="h-8"
                      title="กำลังซ่อม: เช็คอินจราจรได้โดยไม่ต้องเป็นกลุ่มเวรวันนี้ แต่ยังต้องอยู่ในเวลา/ระยะ/GPS"
                    >
                      <Wrench className="mr-1 h-3 w-3" />
                      {u.isTrafficRepair ? "เปิด" : "ปิด"}
                    </Button>
                  </td>
                  <td className="sticky right-0 z-10 whitespace-nowrap bg-background px-3 py-2 text-right">
                    <Button
                      variant="ghost" size="icon"
                      disabled={busy === u.uid}
                      onClick={() => setEditing(u)}
                      title="แก้ไข"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost" size="icon"
                      disabled={busy === u.uid || u.uid === me?.uid}
                      onClick={() => del(u.uid, u.fullName || u.email)}
                      title="ลบ"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <select
              value={evaluationYearFilter}
              onChange={(e) => setEvaluationYearFilter(e.target.value)}
              className="h-11 rounded-lg border px-3"
            >
              <option value="">ทุกชั้นปี</option>
              {[1, 2, 3, 4, 5].map((y) => (
                <option key={y} value={y}>ปี {y}</option>
              ))}
            </select>
          </div>
          {usersError ? <p role="alert">โหลดรายชื่อไม่สำเร็จ: {usersError}</p> : !usersReady ? <p>กำลังโหลดรายชื่อ…</p> : <UserEvaluationTab
            callerUid={me?.uid ?? ""}
            users={users}
            yearScope={evaluationYearFilter ? Number(evaluationYearFilter) : null}
          />}
        </>
      )}

      {editing && me && (
        <EditUserModal
          callerUid={me.uid}
          callerRole="top_admin"
          user={editing}
          open={!!editing}
          onClose={() => setEditing(null)}
        />
      )}

      {me && (
        <BulkImportModal
          callerUid={me.uid}
          defaultYear={1}
          lockYear={false}
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
        />
      )}

      {showExportModal && yearFilter && (
        <RosterExportModal
          year={Number(yearFilter)}
          open={showExportModal}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </main>
  );
}

function Nav() {
  return (
    <nav className="mb-4 flex flex-wrap gap-2 text-sm">
      <Link href="/top-admin" className="rounded border px-3 py-1">ตั้งค่า</Link>
      <Link href="/top-admin/admins" className="rounded border px-3 py-1">จัดการแอดมิน</Link>
      <Link href="/top-admin/users" className="rounded bg-primary px-3 py-1 text-primary-foreground">ผู้ใช้ทั้งหมด</Link>
      <Link href="/top-admin/checkins" className="rounded border px-3 py-1">การเช็คอิน</Link>
      <Link href="/top-admin/groups" className="rounded border px-3 py-1">กลุ่มจราจร</Link>
      <Link href="/top-admin/activities" className="rounded border px-3 py-1">กิจกรรม</Link>
      <Link href="/top-admin/tasks" className="rounded border px-3 py-1">งานทุกชั้นปี</Link>
      <Link href="/top-admin/history" className="rounded border px-3 py-1">ประวัติทั้งหมด</Link>
      <Link href="/top-admin/quick-checkin" className="rounded border px-3 py-1">เช็คอินด่วน</Link>
      <Link href="/top-admin/conduct" className="rounded border px-3 py-1">คะแนนความประพฤติ</Link>
      </nav>
  );
}

export default function Page() {
  return (
    <RequireRole allow={["top_admin"]}>
      <UsersInner />
    </RequireRole>
  );
}
