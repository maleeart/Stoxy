import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BACKUP_COLLECTIONS = [
  "fm_workorders",
  "inventory_items",
  "borrow_records",
  "requisitions",
  "stock_movements",
  "settings",
  "line_groups",
  "users",
] as const;

function serializeValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val.toDate === "function") {
    try {
      return val.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (val._seconds != null) {
    return new Date(val._seconds * 1000).toISOString();
  }
  if (Array.isArray(val)) return val.map(serializeValue);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization") || "";
  const querySecret = url.searchParams.get("secret") || "";

  const isCronAuthorized =
    Boolean(cronSecret) &&
    (authHeader === `Bearer ${cronSecret}` || querySecret === cronSecret);

  const admin = isCronAuthorized ? null : await verifyAdminRequest(req);
  if (!isCronAuthorized && !admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getAdminDb();

    if (url.searchParams.get("meta") === "1") {
      const metaSnap = await db.collection("settings").doc("backup_meta").get();
      const data = metaSnap.exists ? serializeValue(metaSnap.data()) : null;
      return NextResponse.json({ ok: true, meta: data });
    }

    const snapshots = await Promise.all(
      BACKUP_COLLECTIONS.map(async (colName) => {
        const snap = await db.collection(colName).get();
        return {
          colName,
          docs: snap.docs.map((d) => ({
            id: d.id,
            ...serializeValue(d.data()),
          })),
        };
      })
    );

    const collections: Record<string, any[]> = {};
    const counts: Record<string, number> = {};
    for (const item of snapshots) {
      collections[item.colName] = item.docs;
      counts[item.colName] = item.docs.length;
    }

    const exportedAt = new Date().toISOString();
    await db
      .collection("settings")
      .doc("backup_meta")
      .set(
        {
          lastBackupAt: FieldValue.serverTimestamp(),
          lastBackupBy: admin ? `${admin.role}:${admin.uid.slice(0, 8)}` : (isCronAuthorized ? "cron" : "admin"),
          counts,
        },
        { merge: true }
      );

    const dateTag = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Bangkok",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    const payload = JSON.stringify(
      {
        app: "Stoxy",
        exportedAt,
        counts,
        collections,
      },
      null,
      2
    );

    return new NextResponse(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="stoxy-backup-${dateTag}.json"`,
      },
    });
  } catch (err: any) {
    console.error("[Backup API] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Backup failed" },
      { status: 500 }
    );
  }
}
