export { nextConductScore, conductPassed } from "../../functions/src/conduct-policy";
export interface ConductPeriod {
    id: string;
    label: string;
    status: "open" | "closed";
    createdAt: number;
    maxDeductionsByYear: Record<string, number>;
}
export interface ConductBalance {
    periodId: string;
    studentUid: string;
    year: number;
    score: number;
}
export interface ConductEntry {
    id: string;
    periodId: string;
    studentUid: string;
    year: number;
    delta: number;
    reason: string;
    before: number;
    after: number;
    createdAt: number;
    actorName?: string;
    showActor: boolean;
    reversesEntryId?: string;
}
