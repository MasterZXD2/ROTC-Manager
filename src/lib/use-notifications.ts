"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { useAuth } from './auth-context';
export interface Notification {
    id: string;
    uid: string;
    type: string;
    title: string;
    body: string;
    target: string | null;
    createdAt: number;
    expiresAt: number;
    readAt: unknown;
    inactive?: boolean;
    readBy?: Record<string, unknown>;
}
export function useNotifications(uid?: string) {
    const {userDoc}=useAuth();
    const year=userDoc&&userDoc.uid===uid?userDoc.year:undefined;
    const [now, setNow] = useState(Date.now()), [items, setItems] = useState<Notification[]>([]), [error, setError] = useState(''), [loaded, setLoaded] = useState('');
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
    useEffect(() => {
        setItems([]);
        setLoaded('');
        setError('');
        if (!uid)
            return;
        const sources=[where('uid','==',uid),where('uid','==','year'+year),where('recipientUids','array-contains',uid)];
        const pages=new Map<number,Notification[]>();
        const unsub=sources.map((filter,index)=>onSnapshot(query(collection(db(),'notifications'),filter,where('createdAt','>=',Date.now()-30*86400000),orderBy('createdAt','desc')),s=>{
            pages.set(index,s.docs.map(d=>({id:d.id,...d.data()}) as Notification));
            setItems([...new Map([...pages.values()].flat().map(n=>[n.id,{...n,readAt:n.uid===uid?n.readAt:n.readBy?.[uid]}])).values()].sort((a,b)=>b.createdAt-a.createdAt));
            if(pages.size===sources.length)setLoaded(uid);
        },e=>setError(e.message)));
        return()=>unsub.forEach(stop=>stop());
    }, [uid,year]);
    return { items: items.filter(n => n.expiresAt > now), error, ready: !!uid && loaded === uid };
}
