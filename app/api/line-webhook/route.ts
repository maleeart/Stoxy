import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { fetchLineGroupName, getAdminDb } from "@/lib/firebase-admin";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";
import { buildGroupFMSummaryPayload, getBangkokMinutes } from "@/lib/fm-line-flex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

async function replyLineMessages(replyToken: string, messages: any[]) {
  if (!TOKEN || !replyToken || messages.length === 0) return null;
  return fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({
      replyToken,
      messages,
    }),
  });
}

async function replyFMSummaryToGroup(
  reqUrl: URL,
  groupId: string,
  replyToken: string,
  modeHint?: "morning" | "evening"
) {
  if (!TOKEN || !replyToken) return;
  const db = getAdminDb();
  const [settingsSnap, groupSnap, woSnap] = await Promise.all([
    db.collection("settings").doc("line_summary").get(),
    db.collection("line_groups").doc(groupId).get(),
    db.collection("fm_workorders").get(),
  ]);

  const settings: LineSummarySettings = {
    ...DEFAULT_LINE_SUMMARY_SETTINGS,
    ...(settingsSnap.exists ? (settingsSnap.data() as Partial<LineSummarySettings>) : {}),
  };
  const groupData = groupSnap.exists ? (groupSnap.data() as Partial<LineGroupConfig>) : {};
  const allWorkOrders = woSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const now = new Date();
  const mode: "morning" | "evening" =
    modeHint || (getBangkokMinutes(now) < 12 * 60 ? "morning" : "evening");

  const { flexMessage, iconUrl } = buildGroupFMSummaryPayload({
    allWorkOrders,
    groupWorkTypesFilter: groupData.workTypesFilter,
    settings,
    mode,
    reqUrl,
    now,
  });

  const sender = iconUrl ? { name: "Stoxy FM", iconUrl } : { name: "Stoxy FM" };
  const res = await replyLineMessages(replyToken, [{ ...flexMessage, sender }]);
  if (res && !res.ok) {
    console.error("[LINE Webhook] FM reply failed:", res.status, await res.text());
  }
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

  const groupName =
    forceRefreshName || !hasRealName ? await fetchLineGroupName(groupId) : data.groupName;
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

function parseFMCommand(rawText: string): { isFM: boolean; mode?: "morning" | "evening" } {
  const normalized = rawText.trim().toLowerCase().replace(/\s+/g, " ");
  if (normalized === "fm" || normalized === "/fm") {
    return { isFM: true };
  }
  if (normalized === "fm เช้า" || normalized === "/fm เช้า") {
    return { isFM: true, mode: "morning" };
  }
  if (normalized === "fm เย็น" || normalized === "/fm เย็น" || normalized === "fm สรุป") {
    return { isFM: true, mode: "evening" };
  }
  return { isFM: false };
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "Stoxy LINE Webhook" });
}

export async function POST(req: Request) {
  try {
    const reqUrl = new URL(req.url);
    const rawBody = await req.text();
    const body = rawBody ? JSON.parse(rawBody) : {};
    const events = Array.isArray(body?.events) ? body.events : [];

    let allEventsWereStoxyCommands = events.length > 0;

    for (const event of events) {
      const sourceType = event?.source?.type;
      const groupId = event?.source?.groupId;

      if (sourceType !== "group" || !groupId) {
        allEventsWereStoxyCommands = false;
        continue;
      }

      if (event.type === "join") {
        allEventsWereStoxyCommands = false;
        const groupName = await upsertActiveGroup(groupId, true);
        console.log(`[LINE Webhook] join groupId=${groupId} name=${groupName}`);
        continue;
      }

      if (event.type === "leave") {
        allEventsWereStoxyCommands = false;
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
        const rawText = String(event?.message?.text ?? "").trim();
        const lowerText = rawText.toLowerCase();
        const isGroupIdCmd = lowerText === "/groupid" || lowerText === "groupid";
        const fmCmd = parseFMCommand(rawText);

        const groupName = await upsertActiveGroup(groupId, isGroupIdCmd);

        if (isGroupIdCmd) {
          await replyLineMessages(event.replyToken, [
            {
              type: "text",
              text: `✅ ลงทะเบียนกลุ่ม "${groupName}" เข้าสู่ระบบ Stoxy เรียบร้อยแล้ว\n📌 Group ID: ${groupId}\n\nผู้ดูแลระบบสามารถเข้าไปเปิดรับสรุปรายวันและเลือกประเภทงานของกลุ่มนี้ได้ที่เมนู ตั้งค่า > แจ้งเตือน LINE (/settings/line) ครับ`,
              sender: { name: "Stoxy FM" },
            },
          ]);
          continue;
        }

        if (fmCmd.isFM) {
          await replyFMSummaryToGroup(reqUrl, groupId, event.replyToken, fmCmd.mode);
          continue;
        }

        allEventsWereStoxyCommands = false;
      } else {
        allEventsWereStoxyCommands = false;
      }
    }

    // Forward raw webhook payload to secondary apps (e.g. BD Report) unless this was purely a Stoxy bot command ("fm" / "/groupid")
    if (req.headers.get("x-stoxy-forwarded") !== "1" && rawBody && !allEventsWereStoxyCommands) {
      const targetUrls = await resolveForwardUrls(reqUrl.origin);
      await forwardWebhook(rawBody, req.headers.get("x-line-signature"), targetUrls);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[LINE Webhook] Error:", err);
    return NextResponse.json({ ok: true });
  }
}
