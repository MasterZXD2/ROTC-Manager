"use client";
import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from './firebase';
import type { ConductBalance, ConductEntry, ConductPeriod } from './conduct';

interface Options {
  studentUid?:string;
  year?:number|null;
  includeBalances?:boolean;
  includeHistory?:boolean;
  privateEntries?:boolean;
  historyLimit?:number;
}
export function useConductData({studentUid,year,includeBalances=true,includeHistory=false,privateEntries=false,historyLimit=50}:Options={}) {
  const [activeId,setActiveId]=useState<string|null>(null);
  const [configError,setConfigError]=useState('');
  const [periodState,setPeriodState]=useState<{id:string;period?:ConductPeriod;ready:boolean;error:string}>();
  const periodId=activeId||'';
  const key=periodId+':'+(studentUid??'')+':'+(year??'')+':'+includeBalances;
  const historyKey=key+':'+includeHistory+':'+privateEntries+':'+historyLimit;
  const [balanceState,setBalanceState]=useState<{key:string;items:ConductBalance[];ready:boolean;error:string}>();
  const [history,setHistory]=useState<{key:string;items:ConductEntry[];ready:boolean;error:string}>();
  useEffect(()=>onSnapshot(doc(db(),'config/conduct'),{includeMetadataChanges:true},s=>{
    if(!s.metadata.fromCache){setActiveId(s.data()?.activePeriodId??'');setConfigError('');}
  },e=>setConfigError(e.message)),[]);
  useEffect(()=>{
    if(!periodId)return;
    return onSnapshot(doc(db(),'conductPeriods',periodId),{includeMetadataChanges:true},s=>{
      setPeriodState({id:periodId,period:s.exists()?s.data() as ConductPeriod:undefined,ready:!s.metadata.fromCache,error:''});
    },e=>setPeriodState({id:periodId,ready:false,error:e.message}));
  },[periodId]);
  useEffect(()=>{
    if(!periodId||!includeBalances)return;
    const filters=[where('periodId','==',periodId),...(studentUid?[where('studentUid','==',studentUid)]:[]),...(year?[where('year','==',year)]:[])];
    return onSnapshot(query(collection(db(),'conductBalances'),...filters),{includeMetadataChanges:true},s=>{
      setBalanceState({key,items:s.docs.map(d=>d.data() as ConductBalance),ready:!s.metadata.fromCache,error:''});
    },e=>setBalanceState({key,items:[],ready:false,error:e.message}));
  },[periodId,studentUid,year,includeBalances,key]);
  useEffect(()=>{
    if(!periodId||!studentUid||!includeHistory)return;
    const filters=[where('periodId','==',periodId),where('studentUid','==',studentUid),...(year?[where('year','==',year)]:[])];
    // Private history stays complete so a later reversal cannot be missed.
    return onSnapshot(query(collection(db(),privateEntries?'conductEntries':'conductStudentEntries'),...filters,orderBy('createdAt','desc'),...(!privateEntries?[limit(historyLimit)]:[])),{includeMetadataChanges:true},s=>{
      setHistory({key:historyKey,items:s.docs.map(d=>d.data() as ConductEntry),ready:!s.metadata.fromCache,error:''});
    },e=>setHistory({key:historyKey,items:[],ready:false,error:e.message}));
  },[periodId,studentUid,year,includeHistory,privateEntries,historyLimit,historyKey]);
  const period=periodState?.id===periodId?periodState:undefined;
  const balances=balanceState?.key===key?balanceState:undefined;
  const entries=history?.key===historyKey?history:undefined;
  return {
    periodId,period:period?.period,balances:includeBalances?balances?.items??[]:[],entries:includeHistory?entries?.items??[]:[],
    ready:activeId!==null&&(!periodId||!!period?.ready&&(!includeBalances||!!balances?.ready)),
    error:configError||period?.error||balances?.error||'',
    entriesReady:!!entries?.ready,entriesError:entries?.error??'',
    hasMore:!privateEntries&&entries?.items.length===historyLimit,
  };
}
