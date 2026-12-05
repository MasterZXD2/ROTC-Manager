"use client";

import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getAuth, initializeAuth, browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, type Firestore } from "firebase/firestore";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
};

const useEmulators = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_FIREBASE_USE_EMULATORS === "true" && config.projectId.startsWith("demo-");

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

export function firebaseApp(): FirebaseApp {
  if (app) return app;
  app = getApps()[0] ?? initializeApp(config);
  return app;
}

export function auth(): Auth {
  if (!authInstance) {
    authInstance = useEmulators ? initializeAuth(firebaseApp(), {persistence:browserLocalPersistence, popupRedirectResolver:browserPopupRedirectResolver}) : getAuth(firebaseApp());
    if (useEmulators) connectAuthEmulator(authInstance, "http://127.0.0.1:9099", {disableWarnings:true});
  }
  return authInstance;
}

export function db(): Firestore {
  if (!dbInstance) {
    dbInstance = getFirestore(firebaseApp());
    if (useEmulators) connectFirestoreEmulator(dbInstance, "127.0.0.1", 8080);
  }
  return dbInstance;
}

export function googleProvider(): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  return p;
}

export { getFunctions, httpsCallable } from "firebase/functions";
