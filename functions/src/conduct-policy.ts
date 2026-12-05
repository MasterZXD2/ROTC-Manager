export function nextConductScore(current: number, delta: number): number {
    if (!Number.isInteger(current) || current < 0 || current > 100 || !Number.isInteger(delta) || delta === 0 || current + delta < 0 || current + delta > 100)
        throw new Error("คะแนนต้องเป็นจำนวนเต็ม 0–100 และรายการต้องไม่เป็นศูนย์");
    return current + delta;
}
export function conductPassed(score: number, maxDeduction: number): boolean { return 100 - score <= maxDeduction; }
export function canAdjust(actor: {
    role?: string;
    year?: number;
}, target: {
    role?: string;
    status?: string;
    year?: number;
}): boolean {
    const status = target.status ?? (["student", "admin_student"].includes(target.role ?? "") ? "student" : "teacher");
    return ["student", "leader"].includes(status) && Number.isInteger(target.year) && target.year! >= 1 && target.year! <= 5 && (actor.role === "top_admin" || (["admin_teacher", "admin"].includes(actor.role ?? "") && actor.year === target.year));
}
