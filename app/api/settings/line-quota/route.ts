import crypto from "crypto";
import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN is not configured" },
      { status: 500 }
    );
  }

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const [quotaRes, usageRes, infoRes] = await Promise.all([
      fetch("https://api.line.me/v2/bot/message/quota", { headers, cache: "no-store" }),
      fetch("https://api.line.me/v2/bot/message/quota/consumption", { headers, cache: "no-store" }),
      fetch("https://api.line.me/v2/bot/info", { headers, cache: "no-store" }),
    ]);

    const quotaData = quotaRes.ok ? await quotaRes.json() : null;
    const usageData = usageRes.ok ? await usageRes.json() : null;
    const infoData = infoRes.ok ? await infoRes.json() : null;

    return NextResponse.json({
      ok: true,
      quotaType: quotaData?.type || "unknown", // "limited" | "none"
      limit: typeof quotaData?.value === "number" ? quotaData.value : null,
      used: typeof usageData?.totalUsage === "number" ? usageData.totalUsage : 0,
      botName: infoData?.displayName || null,
      basicId: infoData?.basicId || null,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to fetch LINE quota" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const targetUrl = String(body?.targetUrl || "").trim();
    if (!targetUrl.startsWith("https://")) {
      return NextResponse.json(
        { ok: false, error: "URL ต้องขึ้นต้นด้วย https://" },
        { status: 400 }
      );
    }

    const selfWebhook = `${new URL(req.url).origin.replace(/\/$/, "")}/api/line-webhook`;
    if (targetUrl.replace(/\/$/, "") === selfWebhook) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถใส่ URL Webhook ของ Stoxy เองได้ (ป้องกันการวนลูป)" },
        { status: 400 }
      );
    }

    const payload = JSON.stringify({ destination: "U00000000000000000000000000000000", events: [] });
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-stoxy-forwarded": "1",
    };

    const secret = process.env.LINE_CHANNEL_SECRET;
    if (secret) {
      headers["x-line-signature"] = crypto
        .createHmac("sha256", secret)
        .update(payload)
        .digest("base64");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: payload,
      signal: controller.signal,
    });
    clearTimeout(timer);

    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      error: res.ok ? undefined : `ปลายทางตอบกลับ HTTP ${res.status}`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "ไม่สามารถเชื่อมต่อ URL ปลายทางได้" },
      { status: 500 }
    );
  }
}
