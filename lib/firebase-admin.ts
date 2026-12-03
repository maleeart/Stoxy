import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";

let adminApp: App | null = null;

export function getAdminApp(): App {
  if (adminApp) return adminApp;
  const existing = getApps();
  if (existing.length > 0) {
    adminApp = existing[0];
    return adminApp;
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountJson) {
    const parsed = JSON.parse(serviceAccountJson);
    adminApp = initializeApp({
      credential: cert(parsed),
    });
    return adminApp;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firebase Admin is not configured. Set FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY."
    );
  }

  adminApp = initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
  return adminApp;
}

export function getAdminDb(): Firestore {
  return getFirestore(getAdminApp());
}

/** Verify Firebase ID token via Firebase Auth REST API and ensure user is admin or manager */
export async function verifyAdminRequest(req: Request): Promise<{ uid: string; role: string } | null> {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!token || !apiKey) return null;

    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const uid = data?.users?.[0]?.localId;
    if (!uid) return null;

    const db = getAdminDb();
    const userSnap = await db.collection("users").doc(uid).get();
    const role = userSnap.data()?.role;
    if (role !== "admin" && role !== "manager") return null;

    return { uid, role };
  } catch {
    return null;
  }
}

/** Fetch group name from LINE Group Summary API */
export async function fetchLineGroupName(groupId: string): Promise<string> {
  const fallback = `กลุ่ม LINE (${groupId.slice(0, 8)})`;
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || !groupId) return fallback;

  try {
    const res = await fetch(`https://api.line.me/v2/bot/group/${encodeURIComponent(groupId)}/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return fallback;
    const data = await res.json();
    return (data?.groupName || "").trim() || fallback;
  } catch {
    return fallback;
  }
}

/** One-time auto-migration: if line_groups is empty and legacy LINE_GROUP_ID exists, seed it */
export async function ensureLegacyLineGroupsSeeded(db: Firestore): Promise<void> {
  const existingSnap = await db.collection("line_groups").limit(1).get();
  if (!existingSnap.empty) return;

  const legacyIds = (process.env.LINE_GROUP_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (legacyIds.length === 0) return;

  const settingsSnap = await db.collection("settings").doc("line_summary").get();
  const sData = settingsSnap.exists ? (settingsSnap.data() as any) : {};
  const legacyWorkTypes = Array.isArray(sData?.workTypesFilter) ? sData.workTypesFilter : [];

  await Promise.all(
    legacyIds.map(async (groupId) => {
      const groupName = await fetchLineGroupName(groupId);
      await db.collection("line_groups").doc(groupId).set({
        groupId,
        groupName,
        isActive: true,
        isEnabled: true,
        workTypesFilter: legacyWorkTypes,
        ...(sData?.lastMorningSentDate ? { lastMorningSentDate: sData.lastMorningSentDate } : {}),
        ...(sData?.lastEveningSentDate ? { lastEveningSentDate: sData.lastEveningSentDate } : {}),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    })
  );
}
