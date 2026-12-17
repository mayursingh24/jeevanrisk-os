// Firebase web SDK (public config only). Used for sign-in and live Firestore listeners (read-only).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, query, where, onSnapshot }
  from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export let auth, db;
let isDemo = false;
const demoAuthCallbacks = new Set();

export function initFirebase(cfg) {
  isDemo = false;
  const fb = initializeApp(cfg);
  auth = getAuth(fb);
  db = getFirestore(fb);
}

export function initDemoFirebase() {
  isDemo = true;
  auth = { currentUser: null, _token: "" };
  db = null;
}

const demoUser = (email) => {
  const uid = "demo-" + (email.split("@")[0].replace(/[^a-zA-Z0-9_-]/g, "-") || "user");
  const token = `${uid}|${email}|1`;
  auth._token = token;
  auth.currentUser = { uid, email, getIdToken: async () => token };
};

export const watchAuth = (cb) => {
  if (isDemo) {
    demoAuthCallbacks.add(cb);
    cb(auth.currentUser);
    return () => demoAuthCallbacks.delete(cb);
  }
  return onAuthStateChanged(auth, cb);
};

export const signInEmail = async (e, p) => {
  if (!isDemo) return (await signInWithEmailAndPassword(auth, e, p)).user;
  if (!p || p.length < 6) throw { code: "auth/weak-password" };
  demoUser(e);
  demoAuthCallbacks.forEach((cb) => cb(auth.currentUser));
  return auth.currentUser;
};

export const signUpEmail = async (e, p) => {
  if (!isDemo) return (await createUserWithEmailAndPassword(auth, e, p)).user;
  if (!p || p.length < 6) throw { code: "auth/weak-password" };
  demoUser(e);
  demoAuthCallbacks.forEach((cb) => cb(auth.currentUser));
  return auth.currentUser;
};

export const signInGoogle = async () => {
  if (!isDemo) return (await signInWithPopup(auth, new GoogleAuthProvider())).user;
  demoUser("demo@gmail.com");
  demoAuthCallbacks.forEach((cb) => cb(auth.currentUser));
  return auth.currentUser;
};

export const resetPassword = async (email) => {
  if (!isDemo) return sendPasswordResetEmail(auth, email);
};

export const logout = async () => {
  if (isDemo) {
    auth.currentUser = null;
    auth._token = "";
    demoAuthCallbacks.forEach((cb) => cb(null));
    return;
  }
  await signOut(auth);
};

export const refreshToken = async () => auth.currentUser?.getIdToken(true);

// filters: [["field", "==", value], ...]. Returns an unsubscribe function.
export function listen(col, filters, onDocs, onError) {
  if (isDemo) {
    let stopped = false;
    const poll = async () => {
      if (stopped) return;
      try {
        const params = filters.map((f) => `where=${encodeURIComponent(`${f[0]}|${f[1]}|${f[2]}`)}`).join("&");
        const token = auth._token;
        const res = await fetch(`/api/demo/listen/${encodeURIComponent(col)}${params ? `?${params}` : ""}`,
          { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Listener failed");
        onDocs(data.docs || []);
      } catch (err) {
        onError?.(err);
      }
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => { stopped = true; clearInterval(timer); };
  }
  const q = query(collection(db, col), ...filters.map((f) => where(...f)));
  return onSnapshot(q, (snap) => onDocs(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
}

const MESSAGES = {
  "auth/invalid-credential": "Email or password is not correct.",
  "auth/wrong-password": "Email or password is not correct.",
  "auth/user-not-found": "Email or password is not correct.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/weak-password": "Use a password with at least 6 characters.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
};
export const authMessage = (err) => MESSAGES[err?.code] || err?.message || "Sign-in failed. Try again.";
