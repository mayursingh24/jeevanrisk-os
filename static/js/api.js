import { auth } from "./firebase.js";

// Calls the Flask API with the signed-in user's Firebase ID token.
export async function api(path, { method = "GET", body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && auth.currentUser) headers.Authorization = "Bearer " + (await auth.currentUser.getIdToken());
  let res;
  try {
    res = await fetch("/api" + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error("Cannot reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status; err.code = data.code;
    throw err;
  }
  return data;
}
