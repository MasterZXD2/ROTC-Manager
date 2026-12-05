"use client";
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { db } from "./firebase";
import type { ConductBalance, ConductEntry, ConductPeriod } from "./conduct";
export function useConductData(studentUid?: string, year?: number | null, privateEntries = false) {
    const [periods, setPeriods] = useState<ConductPeriod[]>([]);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [selectedId, selectPeriod] = useState("");
    const [periodsReady, setPeriodsReady] = useState(false);
    const [configError, setConfigError] = useState("");
    const periodId = selectedId || activeId || "";
    const key = periodId + ':' + (studentUid ?? '') + ':' + (year ?? '') + ':' + privateEntries;
    const [result, setResult] = useState<{
        key: string;
        balances: ConductBalance[];
        entries: ConductEntry[];
        ready: boolean;
        error: string;
    } | null>(null);
    useEffect(() => {
        setConfigError("");
        const fail = (e: Error) => setConfigError(e.message);
        const a = onSnapshot(doc(db(), 'config/conduct'), { includeMetadataChanges: true }, s => { if (!s.metadata.fromCache)
            setActiveId(s.data()?.activePeriodId ?? ''); }, fail);
        const b = onSnapshot(collection(db(), 'conductPeriods'), { includeMetadataChanges: true }, s => { setPeriods(s.docs.map(d => d.data() as ConductPeriod).sort((a, b) => b.createdAt - a.createdAt)); setPeriodsReady(!s.metadata.fromCache); }, fail);
        return () => { a(); b(); };
    }, []);
    useEffect(() => {
        if (!periodId)
            return;
        let balances: ConductBalance[] = [], entries: ConductEntry[] = [];
        let balanceReady = false, entriesReady = !studentUid, error = '';
        const publish = () => setResult({ key, balances, entries, ready: balanceReady && entriesReady, error });
        const fail = (e: Error) => { error = e.message; publish(); };
        const filters = [where('periodId', '==', periodId), ...(studentUid ? [where('studentUid', '==', studentUid)] : []), ...(year ? [where('year', '==', year)] : [])];
        const a = onSnapshot(query(collection(db(), 'conductBalances'), ...filters), { includeMetadataChanges: true }, s => { balances = s.docs.map(d => d.data() as ConductBalance); balanceReady = !s.metadata.fromCache; publish(); }, fail);
        const b = studentUid ? onSnapshot(query(collection(db(), privateEntries ? 'conductEntries' : 'conductStudentEntries'), ...filters), { includeMetadataChanges: true }, s => { entries = s.docs.map(d => d.data() as ConductEntry).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)); entriesReady = !s.metadata.fromCache; publish(); }, fail) : () => { };
        return () => { a(); b(); };
    }, [periodId, studentUid, year, privateEntries, key]);
    const matching = result?.key === key;
    return { periods, periodId, selectPeriod, period: periods.find(p => p.id === periodId), balances: matching ? result.balances : [], entries: matching ? result.entries : [], ready: periodsReady && activeId !== null && (!periodId || !!matching && !!result.ready), error: configError || (matching ? result.error : '') };
}
