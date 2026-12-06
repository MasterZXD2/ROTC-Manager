"use client";
import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export function codeExpiresAt(data: any): number {
  return data.issuedAt?.toMillis() + data.ttlMs || data.expiresAt;
}
export async function createAccessCode(collection: string, data: Record<string, unknown>, ttlMs: number) {
  for (let attempt=0;attempt<8;attempt++) {
    const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%900000+100000);
    const ref=doc(db(),collection,code);
    const created=await runTransaction(db(),async tx=>{
      if((await tx.get(ref)).exists())return false;
      tx.set(ref,{...data,code,issuedAt:serverTimestamp(),ttlMs});return true;
    });
    if(created)return {code,expiresAt:codeExpiresAt((await getDocFromServer(ref)).data())};
  }
  throw Error('สุ่มรหัสซ้ำ กรุณาลองใหม่');
}
