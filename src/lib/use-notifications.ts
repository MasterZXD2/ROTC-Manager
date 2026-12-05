"use client";
import { useEffect, useState } from "react";
import { collection, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "./firebase";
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
}
export function useNotifications(uid?: string) {
    const [now, setNow] = useState(Date.now()), [items, setItems] = useState<Notification[]>([]), [error, setError] = useState(''), [loaded, setLoaded] = useState('');
    useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
    useEffect(() => {
        setItems([]);
        setLoaded('');
        setError('');
        if (!uid)
            return;
        return onSnapshot(query(collection(db(), 'notifications'), where('uid', '==', uid), where('createdAt', '>=', Date.now() - 30 * 86400000), orderBy('createdAt', 'desc')), s => { setItems(s.docs.map(d => ({ id: d.id, ...d.data() }) as Notification)); setLoaded(uid); }, e => setError(e.message));
    }, [uid]);
    return { items: items.filter(n => n.uid === uid && n.expiresAt > now), error, ready: !!uid && loaded === uid };
}
