"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { todayKeyBangkok } from "./utils";
import type { GroupDoc } from "./types";
interface Day {
    year: number;
    group: GroupDoc | null;
    nextGroup: GroupDoc | null;
    status: string | null;
    checkedByName?: string;
}
export function useDutyAssignments(year?: number | null) {
    const [dayKey, setDayKey] = useState(todayKeyBangkok()), [days, setDays] = useState<Record<number, Day>>({}), [configs, setConfigs] = useState<Record<number, {
        autoRotateEnabled?: boolean;
        autoRotateFromDay?: string;
    }>>({}), [error, setError] = useState('');
    const [loaded, setLoaded] = useState('');
    useEffect(() => { const t = setInterval(() => setDayKey(todayKeyBangkok()), 10000); return () => clearInterval(t); }, []);
    useEffect(() => {
        let aReady = false, bReady = false;
        const key = dayKey + ':' + year;
        setLoaded('');
        setError('');
        const ready = () => { if (aReady && bReady)
            setLoaded(key); };
        const fail = (e: Error) => { setError(e.message); setLoaded(''); };
        const a = onSnapshot(query(collection(db(), 'yearConfigs'), ...(year ? [where('year', '==', year)] : [])), { includeMetadataChanges: true }, s => { setConfigs(Object.fromEntries(s.docs.map(d => [d.data().year, d.data()]))); aReady = !s.metadata.fromCache; ready(); }, fail);
        const b = onSnapshot(query(collection(db(), 'dutyDays'), where('dayKey', '==', dayKey), ...(year ? [where('year', '==', year)] : [])), { includeMetadataChanges: true }, s => { setDays(Object.fromEntries(s.docs.map(d => [d.data().year, d.data() as Day]))); bReady = !s.metadata.fromCache; ready(); }, fail);
        return () => { a(); b(); };
    }, [dayKey, year]);
    const ready = loaded === dayKey + ':' + year;
    const automatic = (yr: number) => !!configs[yr]?.autoRotateEnabled;
    const current = (yr: number, groups: GroupDoc[]) => !ready ? null : automatic(yr) ? days[yr]?.group ?? null : groups.find(g => !g.checkStatus) ?? null;
    const next = (yr: number, groups: GroupDoc[]) => !ready ? null : automatic(yr) ? days[yr]?.nextGroup ?? null : groups.filter(g => !g.checkStatus)[1] ?? null;
    return { dayKey, days, configs, automatic, current, next, error, ready };
}
