"use client";
import { RequireRole } from "@/components/RequireRole";
import { ConductPanel } from "@/components/ConductPanel";
export default function Page() { return <RequireRole allow={["admin_teacher", "admin", "top_admin"]}><ConductPanel /></RequireRole>; }
