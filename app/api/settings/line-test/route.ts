import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const mode = body?.mode === "evening" ? "evening" : "morning";
    const groupId = String(body?.groupId || "").trim();
    if (!groupId) {
      return NextResponse.json(
        { ok: false, error: "กรุณาเลือกกลุ่ม LINE ที่ต้องการทดสอบส่งก่อนครับ" },
        { status: 400 }
      );
    }

    const reqUrl = new URL(req.url);
    const targetUrl = `${reqUrl.origin}/api/cron/fm-summary?mode=${mode}&groupId=${encodeURIComponent(groupId)}`;

    const headers: Record<string, string> = {};
    if (process.env.CRON_SECRET) {
      headers["Authorization"] = `Bearer ${process.env.CRON_SECRET}`;
    } else {
      headers["x-internal-test"] = "true";
    }

    const res = await fetch(targetUrl, {
      method: "GET",
      headers,
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to send test message" },
      { status: 500 }
    );
  }
}
