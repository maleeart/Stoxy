import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";

const LINE_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

function getBangkokDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getBangkokThaiDate(date: Date): string {
  return date.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function toDateFromFirestore(ts: any): Date | null {
  if (!ts) return null;
  if (typeof ts.toDate === "function") {
    try {
      return ts.toDate();
    } catch {
      return null;
    }
  }
  if (ts._seconds != null) {
    return new Date(ts._seconds * 1000);
  }
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}

function normalizeWorkTypeLabel(raw?: string | null): string {
  const s = (raw || "").trim();
  if (!s) return "งานไฟฟ้า";
  if (s.includes("ปรับอากาศ") || s.includes("แอร์")) return "งานระบบปรับอากาศ";
  if (s.includes("ประปา")) return "งานประปา";
  if (s.includes("ไฟฟ้า")) return "งานไฟฟ้า";
  return s;
}

function getStoxyIconUrl(reqUrl: URL): string | undefined {
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "";
  const customBase = process.env.NEXT_PUBLIC_APP_URL || prodHost;
  const origin = customBase || (reqUrl.protocol === "https:" ? reqUrl.origin : "");
  return origin ? `${origin.replace(/\/$/, "")}/icons/icon-192.png` : undefined;
}

async function sendLinePush(to: string, text: string, iconUrl?: string) {
  const sender = iconUrl ? { name: "Stoxy", iconUrl } : { name: "Stoxy" };
  const res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LINE_TOKEN}`,
    },
    body: JSON.stringify({
      to,
      messages: [{ type: "text", text: text.slice(0, 4900), sender }],
    }),
  });
  return res;
}

async function pushToLine(toList: string[], text: string, iconUrl?: string) {
  const results = await Promise.all(
    toList.map(async (to) => {
      let res = await sendLinePush(to, text, iconUrl);
      // Fallback without iconUrl if LINE rejects the icon URL
      if (!res.ok && iconUrl && res.status === 400) {
        res = await sendLinePush(to, text, undefined);
      }
      const bodyText = await res.text();
      return { to, status: res.status, ok: res.ok, body: bodyText };
    })
  );
  return results;
}

async function handleSummary(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  if (cronSecret) {
    const authHeader = req.headers.get("authorization") || "";
    const querySecret = url.searchParams.get("secret") || "";
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  if (!LINE_TOKEN) {
    return NextResponse.json({ ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN is not configured" }, { status: 500 });
  }

  const groupIds = (process.env.LINE_GROUP_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (groupIds.length === 0) {
    return NextResponse.json(
      { ok: false, error: "LINE_GROUP_ID is not configured" },
      { status: 400 }
    );
  }

  const now = new Date();
  const bangkokHour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Bangkok",
      hour: "numeric",
      hour12: false,
    }).format(now)
  );
  const modeParam = url.searchParams.get("mode");
  const mode = modeParam === "morning" || modeParam === "evening"
    ? modeParam
    : bangkokHour < 12
    ? "morning"
    : "evening";

  const todayKey = getBangkokDateKey(now);
  const thaiToday = getBangkokThaiDate(now);

  const db = getAdminDb();
  const snap = await db.collection("fm_workorders").get();
  const workOrders = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const pendingOrders = workOrders
    .filter((w) => w.status === "pending")
    .sort((a, b) => {
      const da = toDateFromFirestore(a.requestDate)?.getTime() ?? 0;
      const dbTime = toDateFromFirestore(b.requestDate)?.getTime() ?? 0;
      return da - dbTime;
    });
  const waitingPartsOrders = workOrders.filter((w) => w.status === "waiting_parts");
  const pendingReviewOrders = workOrders.filter((w) => w.status === "pending_review");
  const rejectedOrders = workOrders.filter((w) => w.status === "rejected");

  let message = "";

  if (mode === "morning") {
    const lines: string[] = [
      `☀️ [Stoxy] แจ้งเตือนใบงาน FM รอดำเนินการ`,
      `📅 วันที่ ${thaiToday}`,
      `──────────────`,
    ];

    if (pendingOrders.length === 0) {
      lines.push(`✅ ไม่มีใบงานสถานะ "รอดำเนินการ" ค้างอยู่ครับ`);
    } else {
      lines.push(`🟡 รอดำเนินการทั้งหมด: ${pendingOrders.length} ใบงาน`);

      // Group count by workType
      const byType = new Map<string, number>();
      for (const w of pendingOrders) {
        const wt = normalizeWorkTypeLabel(w.workType);
        byType.set(wt, (byType.get(wt) ?? 0) + 1);
      }
      const typeSummary = Array.from(byType.entries())
        .map(([wt, cnt]) => `${wt} (${cnt})`)
        .join(" | ");
      lines.push(`📌 แยกประเภท: ${typeSummary}`);
      lines.push("");

      const maxShow = 15;
      pendingOrders.slice(0, maxShow).forEach((w, idx) => {
        const wt = normalizeWorkTypeLabel(w.workType);
        const reqDate = toDateFromFirestore(w.requestDate);
        const dStr = reqDate ? getBangkokThaiDate(reqDate) : "-";
        lines.push(`${idx + 1}. FM-${w.workOrderNumber} [${wt}]`);
        lines.push(`   ${w.title || "-"} (${w.location || "-"}) · ${dStr}`);
      });

      if (pendingOrders.length > maxShow) {
        lines.push(`...และอีก ${pendingOrders.length - maxShow} ใบงาน`);
      }
    }

    const extraParts: string[] = [];
    if (waitingPartsOrders.length > 0) extraParts.push(`⏳ รอของ: ${waitingPartsOrders.length}`);
    if (pendingReviewOrders.length > 0) extraParts.push(`🔍 รอตรวจสอบ: ${pendingReviewOrders.length}`);
    if (rejectedOrders.length > 0) extraParts.push(`↩️ ส่งกลับแก้ไข: ${rejectedOrders.length}`);
    if (extraParts.length > 0) {
      lines.push("");
      lines.push(extraParts.join(" | "));
    }

    message = lines.join("\n");
  } else {
    // Evening summary
    const newToday = workOrders.filter((w) => {
      const d = toDateFromFirestore(w.createdAt || w.requestDate);
      return d && getBangkokDateKey(d) === todayKey;
    });
    const completedToday = workOrders.filter((w) => {
      if (w.status !== "completed") return false;
      const d = toDateFromFirestore(w.approvedAt || w.completedAt || w.updatedAt);
      return d && getBangkokDateKey(d) === todayKey;
    });

    const lines: string[] = [
      `🌆 [Stoxy] สรุปใบงาน FM ประจำวัน`,
      `📅 วันที่ ${thaiToday}`,
      `──────────────`,
      `📥 แจ้งงานใหม่วันนี้: ${newToday.length} ใบงาน`,
      `✅ เสร็จสิ้นวันนี้: ${completedToday.length} ใบงาน`,
      ``,
      `📊 ยอดคงค้างปัจจุบัน:`,
      `• 🟡 รอดำเนินการ: ${pendingOrders.length} ใบงาน`,
      `• 🟠 รอของ/จัดซื้อ: ${waitingPartsOrders.length} ใบงาน`,
      `• 🟣 รอตรวจสอบ: ${pendingReviewOrders.length} ใบงาน`,
    ];

    if (rejectedOrders.length > 0) {
      lines.push(`• 🔴 ส่งกลับแก้ไข: ${rejectedOrders.length} ใบงาน`);
    }

    // Breakdown by work type
    const workTypesSet = new Set<string>();
    for (const w of [...pendingOrders, ...waitingPartsOrders, ...pendingReviewOrders, ...completedToday, ...newToday]) {
      workTypesSet.add(normalizeWorkTypeLabel(w.workType));
    }

    if (workTypesSet.size > 0) {
      lines.push("");
      lines.push(`📌 แยกตามประเภทงาน:`);
      for (const wt of Array.from(workTypesSet)) {
        const p = pendingOrders.filter((w) => normalizeWorkTypeLabel(w.workType) === wt).length;
        const wp = waitingPartsOrders.filter((w) => normalizeWorkTypeLabel(w.workType) === wt).length;
        const pr = pendingReviewOrders.filter((w) => normalizeWorkTypeLabel(w.workType) === wt).length;
        const ct = completedToday.filter((w) => normalizeWorkTypeLabel(w.workType) === wt).length;
        lines.push(`• ${wt}: รอดำเนิน ${p} | รอของ ${wp} | รอตรวจ ${pr} | เสร็จวันนี้ ${ct}`);
      }
    }

    message = lines.join("\n");
  }

  const iconUrl = getStoxyIconUrl(url);
  const pushResults = await pushToLine(groupIds, message, iconUrl);
  const allOk = pushResults.every((r) => r.ok);

  return NextResponse.json(
    {
      ok: allOk,
      mode,
      date: todayKey,
      counts: {
        pending: pendingOrders.length,
        waiting_parts: waitingPartsOrders.length,
        pending_review: pendingReviewOrders.length,
      },
      pushResults,
    },
    { status: allOk ? 200 : 502 }
  );
}

export async function GET(req: Request) {
  try {
    return await handleSummary(req);
  } catch (err: any) {
    console.error("[FM Summary Cron] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  return GET(req);
}
