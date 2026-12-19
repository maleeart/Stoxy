import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb, verifyAdminRequest } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface IncomingPmWorkOrder {
  workOrderNumber: string;
  workType?: string;
  title: string;
  description?: string;
  location: string;
  requesterName?: string;
  requesterDepartment?: string;
  assignedDepartment?: string;
  assignedTechnicianName?: string;
  notes?: string;
  requestDateISO?: string;
  useDateISO?: string;
}

function isSecretAuthorized(req: Request): boolean {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;
  const secrets = [process.env.PM_SYNC_SECRET, process.env.CRON_SECRET]
    .map((s) => (s || "").trim())
    .filter(Boolean);
  return secrets.length > 0 && secrets.includes(token);
}

function toTimestamp(iso?: string): Timestamp {
  if (iso) {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) return Timestamp.fromDate(d);
  }
  return Timestamp.now();
}

/**
 * POST /api/fm/create-pm-batch
 * Creates PM work orders in Firestore `fm_workorders` idempotently (skips existing workOrderNumber).
 * Intentionally does NOT send LINE notifications — Stoxy's scheduled FM summary picks them up automatically.
 */
export async function POST(req: Request) {
  try {
    const secretOk = isSecretAuthorized(req);
    const adminUser = secretOk ? null : await verifyAdminRequest(req);
    if (!secretOk && !adminUser) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized: ต้องใช้สิทธิ์ Admin หรือ PM_SYNC_SECRET / CRON_SECRET" },
        { status: 401 }
      );
    }

    const body = await req.json();
    const orders: IncomingPmWorkOrder[] = Array.isArray(body?.orders) ? body.orders : [];
    if (orders.length === 0) {
      return NextResponse.json({ ok: false, error: "ไม่มีรายการใบงาน PM ที่ส่งมา" }, { status: 400 });
    }

    const db = getAdminDb();
    const col = db.collection("fm_workorders");
    const now = Timestamp.now();
    const createdBy = adminUser?.uid || "veri-pm-sync";

    const created: Array<{ id: string; workOrderNumber: string; title: string }> = [];
    const skipped: Array<{ workOrderNumber: string; reason: string }> = [];

    for (const wo of orders) {
      const woNum = String(wo?.workOrderNumber || "").trim();
      const title = String(wo?.title || "").trim();
      if (!woNum || !title) {
        skipped.push({ workOrderNumber: woNum || "(ว่าง)", reason: "ข้อมูลไม่ครบ" });
        continue;
      }

      // Idempotency check: skip if this workOrderNumber already exists
      const dupSnap = await col.where("workOrderNumber", "==", woNum).limit(1).get();
      if (!dupSnap.empty) {
        skipped.push({ workOrderNumber: woNum, reason: "มีใบงานเลขที่นี้อยู่แล้ว" });
        continue;
      }

      const docData: Record<string, unknown> = {
        workOrderNumber: woNum,
        workType: wo.workType || "PM (บำรุงรักษาเชิงป้องกัน)",
        requestDate: toTimestamp(wo.requestDateISO),
        requesterName: wo.requesterName || "ระบบแผน PM ประจำปี (Veri)",
        requesterDepartment: wo.requesterDepartment || "หบท-ธ. กบห-ธ. ชธธ.",
        title,
        description: wo.description || "",
        location: wo.location || "กฟผ.สำนักงานไทรน้อย",
        status: "pending",
        items: [],
        createdBy,
        createdAt: now,
        updatedAt: now,
      };

      if (wo.useDateISO) docData.useDate = toTimestamp(wo.useDateISO);
      if (wo.assignedDepartment) docData.assignedDepartment = wo.assignedDepartment;
      if (wo.assignedTechnicianName) docData.assignedTechnicianName = wo.assignedTechnicianName;
      if (wo.notes) docData.notes = wo.notes;

      const ref = await col.add(docData);
      created.push({ id: ref.id, workOrderNumber: woNum, title });
    }

    return NextResponse.json({
      ok: true,
      createdCount: created.length,
      skippedCount: skipped.length,
      created,
      skipped,
    });
  } catch (err: unknown) {
    console.error("create-pm-batch error:", err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
