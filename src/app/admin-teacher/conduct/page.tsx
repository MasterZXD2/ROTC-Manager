"use client";
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
export default function Page(){const router=useRouter();useEffect(()=>router.replace('/admin-teacher?tab=conduct'),[router]);return <p>กำลังเปิดคะแนนความประพฤติ…</p>;}
