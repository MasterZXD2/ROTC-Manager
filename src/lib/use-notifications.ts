"use client";
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { useAuth } from './auth-context';
import { isStudentOrLeaderStatus } from './profile';
import { usePathname } from 'next/navigation';
export interface Notification {
    id: string;
    uid: string;
    year: number;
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
const InboxContext = createContext<{uid?:string;items:Notification[];error:string;ready:boolean}>({items:[],error:'',ready:false});
export function NotificationsProvider({children}:{children:ReactNode}) {
    const {userDoc}=useAuth(),path=usePathname();
    const uid=userDoc && (isStudentOrLeaderStatus(userDoc)||path==='/student/inbox')?userDoc.uid:undefined;
    const state=useInboxSubscription(uid);
    return createElement(InboxContext.Provider,{value:{uid,...state}},children);
}
export function useNotifications(uid?:string) {
    const state=useContext(InboxContext);
    return state.uid===uid?state:{items:[],error:'',ready:false};
}
function useInboxSubscription(uid?: string) {
    const [now, setNow] = useState(Date.now()), [items, setItems] = useState<Notification[]>([]), [error, setError] = useState(''), [loaded, setLoaded] = useState('');
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
    useEffect(() => {
        setItems([]);
        setLoaded('');
        setError('');
        if (!uid)
            return;
        const sources=[where('uid','==',uid),where('recipientUids','array-contains',uid)];
        const pages=new Map<number,Notification[]>();
        let receipts=new Map<string,unknown>(),receiptsReady=false;
        const publish=()=>{
            setItems([...new Map([...pages.values()].flat().map(n=>[n.id,{...n,readAt:n.uid===uid?n.readAt:receipts.get(n.id)??n.readBy?.[uid]}])).values()].sort((a,b)=>b.createdAt-a.createdAt));
            if(pages.size===sources.length&&receiptsReady)setLoaded(uid);
        };
        const cutoff=Date.now()-30*86400000;
        const unsub=sources.map((filter,index)=>onSnapshot(query(collection(db(),'notifications'),filter,where('createdAt','>=',cutoff),orderBy('createdAt','desc')),s=>{
            pages.set(index,s.docs.map(d=>({id:d.id,...d.data()}) as Notification));
            publish();
        },e=>setError(e.message)));
        unsub.push(onSnapshot(query(collection(db(),'notificationReads'),where('uid','==',uid),where('expiresAt','>',Date.now())),s=>{
            receipts=new Map(s.docs.map(d=>[d.data().notificationId,d.data().readAt]));receiptsReady=true;publish();
        },e=>setError(e.message)));
        return()=>unsub.forEach(stop=>stop());
    }, [uid]);
    return { items: loaded===uid?items.filter(n => n.expiresAt > now):[], error, ready: !!uid && loaded === uid };
}
