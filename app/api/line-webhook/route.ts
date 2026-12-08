import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { fetchLineGroupName, getAdminDb } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

async function replyLine(replyToken: string, text: string) {
  if (!TOKEN || !replyToken) return;
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: "text", text }],
    }),
  });
}

async function upsertActiveGroup(groupId: string, forceRefreshName = false): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection("line_groups").doc(groupId);
  const snap = await ref.get();

  if (!snap.exists) {
    const groupName = await fetchLineGroupName(groupId);
    await ref.set({
      groupId,
      groupName,
      isActive: true,
      isEnabled: false,
      workTypesFilter: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return groupName;
  }

  const data = snap.data() || {};
  const hasRealName = data.groupName && !String(data.groupName).startsWith("กลุ่ม LINE (");
  const needUpdate = forceRefreshName || !hasRealName || data.isActive !== true;

  if (!needUpdate) {
    return data.groupName;
  }

  const groupName = forceRefreshName || !hasRealName ? await fetchLineGroupName(groupId) : data.groupName;
  await ref.set(
    {
      groupId,
      groupName,
      isActive: true,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return groupName;
}

async function resolveForwardUrls(selfOrigin: string): Promise<string[]> {
  const urls = new Set<string>();

  const envRaw = process.env.LINE_WEBHOOK_FORWARD_URL || "";
  for (const part of envRaw.split(",")) {
    const u = part.trim();
    if (u.startsWith("https://")) urls.add(u);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collection("settings").doc("line_summary").get();
    if (snap.exists) {
      const data = snap.data() || {};
      if (data.webhookForwardEnabled !== false && Array.isArray(data.webhookForwardUrls)) {
        for (const item of data.webhookForwardUrls) {
          const u = String(item || "").trim();
          if (u.startsWith("https://")) urls.add(u);
        }
      }
    }
  } catch (err) {
    console.error("[LINE Webhook] Failed reading forward settings:", err);
  }

  const selfWebhook = `${selfOrigin.replace(/\/$/, "")}/api/line-webhook`;
  return Array.from(urls).filter((u) => u.replace(/\/$/, "") !== selfWebhook);
}

async function forwardWebhook(rawBody: string, signature: string | null, targetUrls: string[]) {
  if (targetUrls.length === 0) return;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-stoxy-forwarded": "1",
  };
  if (signature) {
    headers["x-line-signature"] = signature;
  }

  await Promise.allSettled(
    targetUrls.map(async (targetUrl) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const res = await fetch(targetUrl, {
          method: "POST",
          headers,
          body: rawBody,
          signal: controller.signal,
        });
        console.log(`[LINE Webhook] Forwarded to ${targetUrl} -> HTTP ${res.status}`);
      } catch (err) {
        console.error(`[LINE Webhook] Forward failed to ${targetUrl}:`, err);
      } finally {
        clearTimeout(timer);
      }
    })
  );
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "Stoxy LINE Webhook" });
}

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const body = rawBody ? JSON.parse(rawBody) : {};
    const events = Array.isArray(body?.events) ? body.events : [];

    for (const event of events) {
      const sourceType = event?.source?.type;
      const groupId = event?.source?.groupId;

      if (sourceType !== "group" || !groupId) continue;

      if (event.type === "join") {
        const groupName = await upsertActiveGroup(groupId, true);
        console.log(`[LINE Webhook] join groupId=${groupId} name=${groupName}`);
        continue;
      }

      if (event.type === "leave") {
        const db = getAdminDb();
        await db.collection("line_groups").doc(groupId).set(
          {
            groupId,
            isActive: false,
            isEnabled: false,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        console.log(`[LINE Webhook] leave groupId=${groupId}`);
        continue;
      }

      if (event.type === "message") {
        const text = (event?.message?.text ?? "").trim().toLowerCase();
        const isGroupIdCmd = text === "/groupid" || text === "groupid";
        const groupName = await upsertActiveGroup(groupId, isGroupIdCmd);

        if (isGroupIdCmd) {
          await replyLine(
            event.replyToken,
            `✅ ลงทะเบียนกลุ่ม "${groupName}" เข้าสู่ระบบ Stoxy เรียบร้อยแล้ว\n📌 Group ID: ${groupId}\n\nผู้ดูแลระบบสามารถเข้าไปเปิดรับสรุปรายวันและเลือกประเภทงานของกลุ่มนี้ได้ที่เมนู ตั้งค่า > แจ้งเตือน LINE (/settings/line) ครับ`
          );
        }
      }
    }

    // Forward raw webhook payload to secondary apps (e.g. BD Report) if not already forwarded
    if (req.headers.get("x-stoxy-forwarded") !== "1" && rawBody) {
      const selfOrigin = new URL(req.url).origin;
      const targetUrls = await resolveForwardUrls(selfOrigin);
      await forwardWebhook(rawBody, req.headers.get("x-line-signature"), targetUrls);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[LINE Webhook] Error:", err);
    return NextResponse.json({ ok: true });
  }
}
