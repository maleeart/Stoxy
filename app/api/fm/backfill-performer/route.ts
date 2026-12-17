import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection("fm_workorders").get();
    const now = Timestamp.now();

    const targets: Array<{ id: string; payload: Record<string, any> }> = [];

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Record<string, any>;
      if (typeof data.assignedTechnicianName === "string" && data.assignedTechnicianName.trim()) {
        continue;
      }
      if (
        data.status !== "completed" &&
        data.status !== "pending_review" &&
        data.status !== "waiting_parts"
      ) {
        continue;
      }

      const fallbackName =
        String(data.completedByName || "").trim() ||
        String(data.submittedByName || "").trim() ||
        String(data.waitingPartsByName || "").trim() ||
        String(data.approvedByName || "").trim() ||
        String(data.assignorName || "").trim();

      if (!fallbackName) continue;

      const fallbackId =
        String(data.completedBy || "").trim() ||
        String(data.submittedBy || "").trim() ||
        String(data.waitingPartsBy || "").trim() ||
        String(data.approvedBy || "").trim();

      const fallbackDate =
        data.completedAt ||
        data.submittedAt ||
        data.waitingPartsAt ||
        data.approvedAt ||
        data.createdAt ||
        now;

      targets.push({
        id: docSnap.id,
        payload: {
          assignedTechnicianName: fallbackName,
          ...(fallbackId ? { assignedTechnicianId: fallbackId } : {}),
          assignedDate: fallbackDate,
          updatedAt: now,
        },
      });
    }

    // Commit in chunks of 400 to avoid Firestore's 500-write batch limit
    for (let i = 0; i < targets.length; i += 400) {
      const batch = db.batch();
      for (const item of targets.slice(i, i + 400)) {
        batch.update(db.collection("fm_workorders").doc(item.id), item.payload);
      }
      await batch.commit();
    }

    return NextResponse.json({ ok: true, updated: targets.length });
  } catch (err: any) {
    console.error("backfill-performer error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Backfill failed" },
      { status: 500 }
    );
  }
}
