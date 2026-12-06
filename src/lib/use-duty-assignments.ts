"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { todayKeyBangkok } from "./utils";
import type { GroupDoc } from "./types";
interface Day {
    year: number;
    checks?: Record<string, "pass"|"fail">;
    manualAdvanced?: boolean;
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
    const [states,setStates]=useState<Record<number,{checks?:Record<string,'pass'|'fail'>}>>({});
    const [loaded, setLoaded] = useState('');
    useEffect(() => { const t = setInterval(() => setDayKey(todayKeyBangkok()), 10000); return () => clearInterval(t); }, []);
    useEffect(() => {
        let aReady = false, bReady = false, cReady=false;
        const key = dayKey + ':' + year;
        setLoaded('');
        setError('');
        const ready = () => { if (aReady && bReady && cReady)
            setLoaded(key); };
        const fail = (e: Error) => { setError(e.message); setLoaded(''); };
        const a = onSnapshot(query(collection(db(), 'yearConfigs'), ...(year ? [where('year', '==', year)] : [])), { includeMetadataChanges: true }, s => { setConfigs(Object.fromEntries(s.docs.map(d => [d.data().year, d.data()]))); aReady = !s.metadata.fromCache; ready(); }, fail);
        const b = onSnapshot(query(collection(db(), 'dutyDays'), where('dayKey', '==', dayKey), ...(year ? [where('year', '==', year)] : [])), { includeMetadataChanges: true }, s => { setDays(Object.fromEntries(s.docs.map(d => [d.data().year, d.data() as Day]))); bReady = !s.metadata.fromCache; ready(); }, fail);
        const c=onSnapshot(query(collection(db(),'trafficRotationStates'),...(year?[where('year','==',year)]:[])),{includeMetadataChanges:true},s=>{setStates(Object.fromEntries(s.docs.map(d=>[d.data().year,d.data()])));cReady=!s.metadata.fromCache;ready();},fail);
        return () => { a(); b(); c(); };
    }, [dayKey, year]);
    const ready = loaded === dayKey + ':' + year;
    const automatic = (yr: number) => !!configs[yr]?.autoRotateEnabled;
    const checks=(yr:number)=>states[yr]?.checks;
    const available=(yr:number,groups:GroupDoc[])=>groups.filter(g=>checks(yr)?!checks(yr)?.[g.id]:!g.checkStatus);
    const current = (yr:number,groups:GroupDoc[]) => !ready?null:automatic(yr)?days[yr]?.group??null:available(yr,groups)[0]??null;
    const next = (yr:number,groups:GroupDoc[]) => !ready?null:automatic(yr)?days[yr]?.nextGroup??null:available(yr,groups)[1]??null;
    return { dayKey, days, configs, checks, automatic, current, next, error, ready };
}
