import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { ensureLegacyLineGroupsSeeded, getAdminDb } from "@/lib/firebase-admin";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  FM_STATUS_OPTIONS,
  getFMStatusActionTimestamp,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";
import { teamToWorkType, type FMWorkOrderStatus } from "@/types";
import { getThaiPublicHolidays } from "@/lib/thai-holidays";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

function getBangkokMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return h * 60 + m;
}

function getBangkokDayOfWeek(date: Date): number {
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Bangkok",
    weekday: "short",
  }).format(date);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[short] ?? date.getDay();
}

function parseHHmmToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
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

function resolveAppBaseUrl(reqUrl: URL, settingsBaseUrl?: string): string {
  const cleanSettings = (settingsBaseUrl || "").trim().replace(/\/$/, "");
  if (cleanSettings.startsWith("https://")) return cleanSettings;

  const customEnv = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  if (customEnv.startsWith("https://")) return customEnv;

  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "";
  if (prodHost) return prodHost.replace(/\/$/, "");

  if (reqUrl.protocol === "https:") return reqUrl.origin.replace(/\/$/, "");
  return "";
}

function getWaitingPartsLabel(w: { status?: string; repDocNumber?: string; waitingPartsReason?: string }): string {
  if (w.status !== "waiting_parts") return "";
  const rep = String(w.repDocNumber || "").trim();
  if (rep) return rep;
  const reason = String(w.waitingPartsReason || "").trim();
  if (!reason) return "";
  return reason.length > 18 ? `${reason.slice(0, 18)}…` : reason;
}

function buildOrderRows(
  orders: any[],
  isSingleWorkTypeFilter: boolean
): any[] {
  return orders.map((w) => {
    const stMeta = FM_STATUS_OPTIONS.find((s) => s.value === w.status) || FM_STATUS_OPTIONS[0];
    const wtLabel = teamToWorkType(w.workType);
    const reqDate = toDateFromFirestore(w.requestDate);
    const dStr = reqDate ? getBangkokThaiDate(reqDate) : "-";
    const waitingLabel = getWaitingPartsLabel(w);
    const badgeText = waitingLabel || stMeta.shortLabel;
    const codeLabel = isSingleWorkTypeFilter
      ? `FM-${w.workOrderNumber || "-"}`
      : `FM-${w.workOrderNumber || "-"} · ${wtLabel}`;

    return {
      type: "box",
      layout: "vertical",
      backgroundColor: "#F8FAFC",
      borderColor: "#E2E8F0",
      borderWidth: "1px",
      cornerRadius: "md",
      paddingAll: "xs",
      paddingStart: "sm",
      paddingEnd: "sm",
      contents: [
        {
          type: "box",
          layout: "horizontal",
          justifyContent: "space-between",
          alignItems: "center",
          contents: [
            {
              type: "text",
              text: codeLabel,
              size: "xs",
              weight: "bold",
              color: "#1D4ED8",
              flex: 1,
            },
            {
              type: "box",
              layout: "vertical",
              flex: 0,
              backgroundColor: stMeta.bgHex,
              cornerRadius: "sm",
              paddingStart: "sm",
              paddingEnd: "sm",
              paddingTop: "1px",
              paddingBottom: "1px",
              contents: [
                {
                  type: "text",
                  text: badgeText,
                  size: "xxs",
                  weight: "bold",
                  color: stMeta.textHex,
                },
              ],
            },
          ],
        },
        {
          type: "text",
          text: String(w.title || "-"),
          size: "xs",
          weight: "bold",
          color: "#0F172A",
          wrap: true,
          maxLines: 1,
        },
        {
          type: "text",
          text: `📍 ${w.location || "-"} · ${dStr}`,
          size: "xxs",
          color: "#64748B",
          wrap: true,
          maxLines: 1,
        },
      ],
    };
  });
}

function buildFlexContents(params: {
  mode: "morning" | "evening";
  title: string;
  filterSubtitle: string;
  thaiToday: string;
  statusesToShow: FMWorkOrderStatus[];
  statusCounts: Record<string, number>;
  newTodayCount: number;
  completedTodayCount: number;
  matchingOrders: Array<any>;
  maxItems: number;
  showActionButton: boolean;
  buttonLabel: string;
  fmUrl: string;
  customFooterNote: string;
}) {
  const {
    mode,
    title,
    filterSubtitle,
    thaiToday,
    statusesToShow,
    statusCounts,
    newTodayCount,
    completedTodayCount,
    matchingOrders,
    maxItems,
    showActionButton,
    buttonLabel,
    fmUrl,
    customFooterNote,
  } = params;

  const statusMetaList = FM_STATUS_OPTIONS.filter((s) => statusesToShow.includes(s.value));
  const activeSections = statusMetaList
    .map((stMeta) => ({
      stMeta,
      orders: matchingOrders.filter((w) => w.status === stMeta.value),
    }))
    .filter((sec) => sec.orders.length > 0);

  const bubbleSize = "giga";
  const isSingleWorkTypeFilter = filterSubtitle.startsWith("ประเภทงาน:") && !filterSubtitle.includes(",");

  const makeFooter = () =>
    showActionButton && fmUrl.startsWith("https://")
      ? {
          type: "box",
          layout: "vertical",
          paddingAll: "md",
          backgroundColor: "#F8FAFC",
          contents: [
            {
              type: "button",
              style: "primary",
              color: "#1D4ED8",
              height: "sm",
              action: {
                type: "uri",
                label: (buttonLabel || "ดูรายละเอียดใบงาน FM").slice(0, 40),
                uri: `${fmUrl}?openExternalBrowser=1`,
              },
            },
          ],
        }
      : undefined;

  const makeMainHeader = () => ({
    type: "box",
    layout: "vertical",
    backgroundColor: "#1D4ED8",
    paddingAll: "lg",
    spacing: "xs",
    contents: [
      {
        type: "box",
        layout: "horizontal",
        justifyContent: "space-between",
        alignItems: "center",
        contents: [
          {
            type: "box",
            layout: "vertical",
            backgroundColor: "#FBBF24",
            cornerRadius: "sm",
            paddingStart: "sm",
            paddingEnd: "sm",
            paddingTop: "2px",
            paddingBottom: "2px",
            contents: [
              {
                type: "text",
                text: mode === "morning" ? "☀️ STOXY MORNING" : "🌆 STOXY EVENING",
                size: "xxs",
                weight: "bold",
                color: "#0F172A",
              },
            ],
          },
          {
            type: "text",
            text: thaiToday,
            size: "xs",
            color: "#DBEAFE",
            align: "end",
          },
        ],
      },
      {
        type: "text",
        text: title || (mode === "morning" ? "แจ้งเตือนใบงาน FM" : "สรุปใบงาน FM ประจำวัน"),
        size: "lg",
        weight: "bold",
        color: "#FFFFFF",
        wrap: true,
        margin: "sm",
      },
      {
        type: "text",
        text: filterSubtitle,
        size: "xs",
        color: "#BFDBFE",
        wrap: true,
      },
    ],
  });

  const makeKpiAndEveningStrip = () => {
    const contents: any[] = [];
    if (statusMetaList.length > 0) {
      contents.push({
        type: "box",
        layout: "horizontal",
        spacing: "sm",
        contents: statusMetaList.slice(0, 4).map((st) => ({
          type: "box",
          layout: "vertical",
          flex: 1,
          backgroundColor: st.bgHex,
          cornerRadius: "md",
          paddingAll: "sm",
          alignItems: "center",
          contents: [
            {
              type: "text",
              text: String(statusCounts[st.value] ?? 0),
              size: "xl",
              weight: "bold",
              color: st.textHex,
              align: "center",
            },
            {
              type: "text",
              text: st.shortLabel,
              size: "xxs",
              weight: "bold",
              color: st.textHex,
              align: "center",
              wrap: true,
            },
          ],
        })),
      });
    }

    if (mode === "evening") {
      contents.push({
        type: "box",
        layout: "horizontal",
        margin: "md",
        backgroundColor: "#EFF6FF",
        cornerRadius: "md",
        paddingAll: "sm",
        spacing: "sm",
        contents: [
          {
            type: "box",
            layout: "vertical",
            flex: 1,
            contents: [
              { type: "text", text: "แจ้งใหม่วันนี้", size: "xxs", color: "#64748B", align: "center" },
              { type: "text", text: `${newTodayCount} ใบงาน`, size: "sm", weight: "bold", color: "#1D4ED8", align: "center" },
            ],
          },
          { type: "separator", color: "#BFDBFE" },
          {
            type: "box",
            layout: "vertical",
            flex: 1,
            contents: [
              { type: "text", text: "เสร็จสิ้นวันนี้", size: "xxs", color: "#64748B", align: "center" },
              { type: "text", text: `${completedTodayCount} ใบงาน`, size: "sm", weight: "bold", color: "#047857", align: "center" },
            ],
          },
        ],
      });
    }
    return contents;
  };

  // Case 1: Empty (no matching orders across selected statuses)
  if (activeSections.length === 0) {
    const bodyContents: any[] = [
      ...makeKpiAndEveningStrip(),
      {
        type: "box",
        layout: "vertical",
        margin: "md",
        backgroundColor: "#ECFDF5",
        cornerRadius: "md",
        paddingAll: "md",
        contents: [
          {
            type: "text",
            text: "✅ ไม่มีใบงานค้างในสถานะที่เลือกครับ",
            size: "sm",
            weight: "bold",
            color: "#047857",
            align: "center",
            wrap: true,
          },
        ],
      },
    ];
    if (customFooterNote.trim()) {
      bodyContents.push({
        type: "text",
        text: customFooterNote.trim(),
        size: "xs",
        color: "#475569",
        margin: "md",
        wrap: true,
      });
    }
    const bubble: any = {
      type: "bubble",
      size: "mega",
      header: makeMainHeader(),
      body: { type: "box", layout: "vertical", paddingAll: "md", backgroundColor: "#FFFFFF", contents: bodyContents },
    };
    const footer = makeFooter();
    if (footer) bubble.footer = footer;
    return bubble;
  }

  // Case 2: Build 1 bubble per active status (single bubble if 1, carousel if 2+)
  const bubbles = activeSections.slice(0, 10).map((sec, idx) => {
    const isFirst = idx === 0;
    const sliced = sec.orders.slice(0, maxItems);
    const bodyContents: any[] = [];

    if (isFirst) {
      bodyContents.push(...makeKpiAndEveningStrip());
    }

    bodyContents.push({
      type: "text",
      text: `${sec.stMeta.label} (${sec.orders.length} ใบงาน)`,
      size: "xs",
      weight: "bold",
      color: sec.stMeta.textHex,
      margin: isFirst ? "md" : "none",
    });

    bodyContents.push({
      type: "box",
      layout: "vertical",
      margin: "xs",
      spacing: "xs",
      contents: buildOrderRows(sliced, isSingleWorkTypeFilter),
    });

    if (sec.orders.length > sliced.length) {
      bodyContents.push({
        type: "text",
        text: `...และอีก ${sec.orders.length - sliced.length} ใบงาน (กดปุ่มด้านล่างเพื่อดูทั้งหมด)`,
        size: "xxs",
        color: "#64748B",
        align: "center",
        margin: "sm",
        wrap: true,
      });
    }

    if (isFirst && customFooterNote.trim()) {
      bodyContents.push({
        type: "text",
        text: customFooterNote.trim(),
        size: "xs",
        color: "#475569",
        margin: "md",
        wrap: true,
      });
    }

    const header = isFirst
      ? makeMainHeader()
      : {
          type: "box",
          layout: "vertical",
          backgroundColor: sec.stMeta.textHex,
          paddingAll: "lg",
          spacing: "xs",
          contents: [
            {
              type: "box",
              layout: "horizontal",
              justifyContent: "space-between",
              alignItems: "center",
              contents: [
                {
                  type: "text",
                  text: `หน้าที่ ${idx + 1}/${activeSections.length}`,
                  size: "xxs",
                  weight: "bold",
                  color: "#FFFFFF",
                },
                {
                  type: "text",
                  text: thaiToday,
                  size: "xs",
                  color: "#FFFFFF",
                  align: "end",
                },
              ],
            },
            {
              type: "text",
              text: `${sec.stMeta.label} (${sec.orders.length})`,
              size: "lg",
              weight: "bold",
              color: "#FFFFFF",
              wrap: true,
              margin: "sm",
            },
            {
              type: "text",
              text: filterSubtitle,
              size: "xs",
              color: "#F8FAFC",
              wrap: true,
            },
          ],
        };

    const bubble: any = {
      type: "bubble",
      size: bubbleSize,
      header,
      body: {
        type: "box",
        layout: "vertical",
        paddingAll: "md",
        backgroundColor: "#FFFFFF",
        contents: bodyContents,
      },
    };

    const footer = makeFooter();
    if (footer) bubble.footer = footer;
    return bubble;
  });

  if (bubbles.length === 1) {
    return bubbles[0];
  }

  return {
    type: "carousel",
    contents: bubbles,
  };
}

async function sendLineMessage(
  to: string,
  messageObj: any,
  fallbackText: string,
  iconUrl?: string
) {
  const sender = iconUrl ? { name: "Stoxy FM", iconUrl } : { name: "Stoxy FM" };

  let res = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LINE_TOKEN}`,
    },
    body: JSON.stringify({
      to,
      messages: [{ ...messageObj, sender }],
    }),
  });

  if (!res.ok && res.status === 400 && iconUrl) {
    res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LINE_TOKEN}`,
      },
      body: JSON.stringify({
        to,
        messages: [{ ...messageObj, sender: { name: "Stoxy FM" } }],
      }),
    });
  }

  if (!res.ok && res.status === 400) {
    res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LINE_TOKEN}`,
      },
      body: JSON.stringify({
        to,
        messages: [{ type: "text", text: fallbackText.slice(0, 4900), sender: { name: "Stoxy FM" } }],
      }),
    });
  }
  return res;
}

async function handleSummary(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const bypassSecretHeader = req.headers.get("x-internal-test") === "true";

  if (cronSecret && !bypassSecretHeader) {
    const authHeader = req.headers.get("authorization") || "";
    const querySecret = url.searchParams.get("secret") || "";
    if (authHeader !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  if (!LINE_TOKEN) {
    return NextResponse.json({ ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN is not configured" }, { status: 500 });
  }

  const db = getAdminDb();
  await ensureLegacyLineGroupsSeeded(db);

  const settingsSnap = await db.collection("settings").doc("line_summary").get();
  const settings: LineSummarySettings = {
    ...DEFAULT_LINE_SUMMARY_SETTINGS,
    ...(settingsSnap.exists ? (settingsSnap.data() as Partial<LineSummarySettings>) : {}),
  };

  const now = new Date();
  const todayKey = getBangkokDateKey(now);
  const thaiToday = getBangkokThaiDate(now);
  const currentMinutes = getBangkokMinutes(now);

  const targetGroupIdParam = (url.searchParams.get("groupId") || "").trim();
  const isTestSingleGroup = Boolean(targetGroupIdParam);
  const isDryRun = url.searchParams.get("dryRun") === "1";
  const modeParam = url.searchParams.get("mode");
  let mode: "morning" | "evening" = "morning";

  if (modeParam === "morning" || modeParam === "evening") {
    mode = modeParam;
  } else if (modeParam === "auto") {
    if (!settings.enabled) {
      return NextResponse.json({ ok: true, skipped: true, reason: "Auto summary disabled" });
    }
    const bypassDates = Array.isArray(settings.bypassDates) ? settings.bypassDates : [];
    const isBypassed = bypassDates.includes(todayKey);

    if (!isBypassed) {
      const holidayDates = Array.isArray(settings.holidayDates) ? settings.holidayDates : [];
      if (holidayDates.includes(todayKey)) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: `Skipped holiday (${todayKey})`,
        });
      }

      if (settings.skipThaiHolidays ?? true) {
        const thaiHolidays = await getThaiPublicHolidays();
        const matchHoliday = thaiHolidays.find((h) => h.date === todayKey);
        if (matchHoliday) {
          return NextResponse.json({
            ok: true,
            skipped: true,
            reason: `Skipped Thai public holiday: ${matchHoliday.name} (${todayKey})`,
          });
        }
      }

      const activeDays = Array.isArray(settings.activeDays)
        ? settings.activeDays
        : [0, 1, 2, 3, 4, 5, 6];
      const bangkokDow = getBangkokDayOfWeek(now);
      if (!activeDays.includes(bangkokDow)) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: `Skipped day of week (${bangkokDow})`,
        });
      }
    }
    const morningTarget = parseHHmmToMinutes(settings.morningTime) ?? 8 * 60 + 30;
    const eveningTarget = parseHHmmToMinutes(settings.eveningTime) ?? 17 * 60;

    const inMorningWindow =
      settings.morningEnabled && currentMinutes >= morningTarget && currentMinutes < morningTarget + 45;
    const inEveningWindow =
      settings.eveningEnabled && currentMinutes >= eveningTarget && currentMinutes < eveningTarget + 45;

    if (inMorningWindow) {
      mode = "morning";
    } else if (inEveningWindow) {
      mode = "evening";
    } else {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Not within scheduled window",
        currentMinutes,
        morningTarget,
        eveningTarget,
      });
    }
  } else {
    mode = currentMinutes < 12 * 60 ? "morning" : "evening";
  }

  // Resolve target groups
  let targetGroups: LineGroupConfig[] = [];

  if (isTestSingleGroup) {
    const gSnap = await db.collection("line_groups").doc(targetGroupIdParam).get();
    if (!gSnap.exists) {
      return NextResponse.json({ ok: false, error: "ไม่พบข้อมูลกลุ่ม LINE ที่เลือก" }, { status: 404 });
    }
    const gData = gSnap.data() as LineGroupConfig;
    if (gData.isActive === false) {
      return NextResponse.json({ ok: false, error: "บอทไม่ได้อยู่ในกลุ่มนี้แล้ว" }, { status: 400 });
    }
    targetGroups = [{ ...gData, groupId: gSnap.id }];
  } else {
    const groupsSnap = await db.collection("line_groups").get();
    const enabledGroups = groupsSnap.docs
      .map((d) => ({ ...(d.data() as LineGroupConfig), groupId: d.id }))
      .filter((g) => g.isActive === true && g.isEnabled === true);

    if (enabledGroups.length === 0) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "ยังไม่มีกลุ่ม LINE ที่เปิดรับสรุปรายวันใน /settings/line",
      });
    }

    if (modeParam === "auto") {
      targetGroups = enabledGroups.filter((g) =>
        mode === "morning" ? g.lastMorningSentDate !== todayKey : g.lastEveningSentDate !== todayKey
      );
      if (targetGroups.length === 0) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "ส่งสรุปรอบนี้ให้ครบทุกกลุ่มแล้วในวันนี้",
        });
      }
    } else {
      targetGroups = enabledGroups;
    }
  }

  const woSnap = await db.collection("fm_workorders").get();
  const allWorkOrders = woSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const statusesToShow: FMWorkOrderStatus[] =
    mode === "morning"
      ? (settings.morningStatuses?.length ? settings.morningStatuses : ["pending"])
      : (settings.eveningStatuses?.length ? settings.eveningStatuses : ["pending", "waiting_parts", "pending_review"]);
  const statusSet = new Set(statusesToShow);
  const maxItems = Math.max(1, Math.min(20, settings.morningMaxItems || 15));

  const rawBaseUrl = resolveAppBaseUrl(url, settings.appBaseUrl);
  let baseUrl = rawBaseUrl;
  try {
    if (rawBaseUrl) baseUrl = new URL(rawBaseUrl).origin;
  } catch {
    baseUrl = rawBaseUrl;
  }
  const fmUrl = baseUrl ? `${baseUrl}/fm` : "";
  const iconUrl = baseUrl && baseUrl.startsWith("https://") ? `${baseUrl}/icons/icon-192.png` : undefined;
  const title = mode === "morning" ? settings.morningTitle : settings.eveningTitle;

  const pushResults = await Promise.all(
    targetGroups.map(async (group) => {
      const groupFilter = Array.isArray(group.workTypesFilter) ? group.workTypesFilter : [];
      const workOrders =
        groupFilter.length > 0
          ? allWorkOrders.filter((w) => groupFilter.includes(teamToWorkType(w.workType)))
          : allWorkOrders;

      const statusCounts: Record<string, number> = {
        pending: workOrders.filter((w) => w.status === "pending").length,
        waiting_parts: workOrders.filter((w) => w.status === "waiting_parts").length,
        pending_review: workOrders.filter((w) => w.status === "pending_review").length,
        completed: workOrders.filter((w) => w.status === "completed").length,
        rejected: workOrders.filter((w) => w.status === "rejected").length,
      };

      const newTodayCount = workOrders.filter((w) => {
        const d = toDateFromFirestore(w.createdAt || w.requestDate);
        return d && getBangkokDateKey(d) === todayKey;
      }).length;

      const completedTodayCount = workOrders.filter((w) => {
        if (w.status !== "completed") return false;
        const d = toDateFromFirestore(w.approvedAt || w.completedAt || w.updatedAt);
        return d && getBangkokDateKey(d) === todayKey;
      }).length;

      const getStatusActionMs = (w: any) =>
        toDateFromFirestore(getFMStatusActionTimestamp(w))?.getTime() ?? 0;

      const matchingOrders = workOrders
        .filter((w) => statusSet.has(w.status))
        .sort((a, b) => getStatusActionMs(b) - getStatusActionMs(a));

      const filterSubtitle =
        groupFilter.length > 0 ? `ประเภทงาน: ${groupFilter.join(", ")}` : "ทุกประเภทงาน";

      const flexContents = buildFlexContents({
        mode,
        title,
        filterSubtitle,
        thaiToday,
        statusesToShow,
        statusCounts,
        newTodayCount,
        completedTodayCount,
        matchingOrders,
        maxItems,
        showActionButton: settings.showActionButton,
        buttonLabel: settings.buttonLabel,
        fmUrl,
        customFooterNote: settings.customFooterNote || "",
      });

      const fallbackText = `${title} (${thaiToday}) [${filterSubtitle}]\nใบงานตามสถานะที่เลือก: ${matchingOrders.length} ใบงาน${fmUrl ? `\nดูรายละเอียด: ${fmUrl}` : ""}`;
      const flexMessage = {
        type: "flex",
        altText: `${title} (${thaiToday}) - ${matchingOrders.length} ใบงาน`.slice(0, 390),
        contents: flexContents,
      };

      if (isDryRun) {
        // Verify bot membership in this group via read-only summary endpoint (sends nothing)
        const summaryRes = await fetch(
          `https://api.line.me/v2/bot/group/${encodeURIComponent(group.groupId)}/summary`,
          {
            headers: { Authorization: `Bearer ${LINE_TOKEN}` },
            cache: "no-store",
          }
        );
        const summaryData = summaryRes.ok ? await summaryRes.json() : null;
        return {
          to: group.groupId,
          groupName: summaryData?.groupName || group.groupName,
          botInGroup: summaryRes.ok,
          matched: matchingOrders.length,
          flexType: flexContents?.type || "unknown",
          status: summaryRes.status,
          ok: summaryRes.ok,
          body: summaryRes.ok ? "DRY_RUN_READY" : await summaryRes.text(),
        };
      }

      const res = await sendLineMessage(group.groupId, flexMessage, fallbackText, iconUrl);
      const bodyText = await res.text();

      if (res.ok && !isTestSingleGroup) {
        await db
          .collection("line_groups")
          .doc(group.groupId)
          .set(
            {
              ...(mode === "morning"
                ? { lastMorningSentDate: todayKey }
                : { lastEveningSentDate: todayKey }),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
      }

      return {
        to: group.groupId,
        groupName: group.groupName,
        matched: matchingOrders.length,
        status: res.status,
        ok: res.ok,
        body: bodyText,
      };
    })
  );

  const allOk = pushResults.every((r) => r.ok);
  const totalMatched = pushResults.reduce((s, r) => s + r.matched, 0);

  return NextResponse.json(
    {
      ok: allOk,
      dryRun: isDryRun || undefined,
      mode,
      date: todayKey,
      isTestSingleGroup,
      ...(isDryRun
        ? {
            schedule: {
              enabled: settings.enabled,
              morningEnabled: settings.morningEnabled,
              morningTime: settings.morningTime,
              eveningEnabled: settings.eveningEnabled,
              eveningTime: settings.eveningTime,
              activeDays: settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6],
              skipThaiHolidays: settings.skipThaiHolidays ?? true,
              webhookForwardEnabled: settings.webhookForwardEnabled ?? true,
              webhookForwardUrls: settings.webhookForwardUrls ?? [],
            },
          }
        : {}),
      matched: pushResults.length === 1 ? pushResults[0].matched : totalMatched,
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
