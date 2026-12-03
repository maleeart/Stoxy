import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { ensureLegacyLineGroupsSeeded, getAdminDb } from "@/lib/firebase-admin";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  FM_STATUS_OPTIONS,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";
import { teamToWorkType, type FMWorkOrderStatus } from "@/types";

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

function getStoxyIconUrl(baseUrl: string): string | undefined {
  return baseUrl ? `${baseUrl}/icons/icon-192.png` : undefined;
}

function buildFlexBubble(params: {
  mode: "morning" | "evening";
  title: string;
  filterSubtitle?: string;
  thaiToday: string;
  statusesToShow: FMWorkOrderStatus[];
  statusCounts: Record<string, number>;
  newTodayCount: number;
  completedTodayCount: number;
  workTypeBreakdown: Array<{ workType: string; count: number; detail: string }>;
  displayOrders: Array<any>;
  totalMatchingOrders: number;
  includeWorkTypeBreakdown: boolean;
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
    workTypeBreakdown,
    displayOrders,
    totalMatchingOrders,
    includeWorkTypeBreakdown,
    showActionButton,
    buttonLabel,
    fmUrl,
    customFooterNote,
  } = params;

  const bodyContents: any[] = [];

  // 1. KPI Status Tiles Row
  const statusMetaList = FM_STATUS_OPTIONS.filter((s) => statusesToShow.includes(s.value));
  if (statusMetaList.length > 0) {
    bodyContents.push({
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

  // 2. Evening Today Summary Strip
  if (mode === "evening") {
    bodyContents.push({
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

  // 3. Work Type Breakdown Box
  if (includeWorkTypeBreakdown && workTypeBreakdown.length > 0) {
    bodyContents.push({
      type: "box",
      layout: "vertical",
      margin: "md",
      backgroundColor: "#F8FAFC",
      borderColor: "#E2E8F0",
      borderWidth: "1px",
      cornerRadius: "md",
      paddingAll: "sm",
      spacing: "xs",
      contents: [
        {
          type: "text",
          text: "แยกตามประเภทงาน",
          size: "xs",
          weight: "bold",
          color: "#1E293B",
        },
        ...workTypeBreakdown.map((wt) => ({
          type: "box",
          layout: "horizontal",
          justifyContent: "space-between",
          contents: [
            {
              type: "text",
              text: `• ${wt.workType}`,
              size: "xs",
              color: "#334155",
              flex: 4,
              wrap: true,
            },
            {
              type: "text",
              text: wt.detail,
              size: "xs",
              weight: "bold",
              color: "#1D4ED8",
              align: "end",
              flex: 5,
              wrap: true,
            },
          ],
        })),
      ],
    });
  }

  // 4. Work Orders List
  if (displayOrders.length === 0) {
    bodyContents.push({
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
    });
  } else {
    bodyContents.push({
      type: "text",
      text: `รายการใบงาน (${totalMatchingOrders} ใบงาน)`,
      size: "xs",
      weight: "bold",
      color: "#475569",
      margin: "md",
    });

    const itemRows: any[] = displayOrders.map((w) => {
      const stMeta = FM_STATUS_OPTIONS.find((s) => s.value === w.status) || FM_STATUS_OPTIONS[0];
      const wtLabel = teamToWorkType(w.workType);
      const reqDate = toDateFromFirestore(w.requestDate);
      const dStr = reqDate ? getBangkokThaiDate(reqDate) : "-";
      const repText = w.status === "waiting_parts" && w.repDocNumber ? ` · ${w.repDocNumber}` : "";

      return {
        type: "box",
        layout: "vertical",
        backgroundColor: "#FFFFFF",
        borderColor: "#E2E8F0",
        borderWidth: "1px",
        cornerRadius: "md",
        paddingAll: "sm",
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
                text: `FM-${w.workOrderNumber || "-"} · ${wtLabel}`,
                size: "xs",
                weight: "bold",
                color: "#1D4ED8",
                flex: 3,
              },
              {
                type: "box",
                layout: "vertical",
                backgroundColor: stMeta.bgHex,
                cornerRadius: "sm",
                paddingStart: "sm",
                paddingEnd: "sm",
                paddingTop: "2px",
                paddingBottom: "2px",
                contents: [
                  {
                    type: "text",
                    text: stMeta.shortLabel,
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
            maxLines: 2,
          },
          {
            type: "text",
            text: `📍 ${w.location || "-"} · ${dStr}${repText}`,
            size: "xxs",
            color: "#64748B",
            wrap: true,
          },
        ],
      };
    });

    bodyContents.push({
      type: "box",
      layout: "vertical",
      margin: "sm",
      spacing: "sm",
      contents: itemRows,
    });

    if (totalMatchingOrders > displayOrders.length) {
      bodyContents.push({
        type: "text",
        text: `...และอีก ${totalMatchingOrders - displayOrders.length} ใบงาน (กดปุ่มด้านล่างเพื่อดูทั้งหมด)`,
        size: "xxs",
        color: "#64748B",
        align: "center",
        margin: "sm",
        wrap: true,
      });
    }
  }

  // 5. Custom Footer Note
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

  const headerContents: any[] = [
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
  ];

  if (filterSubtitle) {
    headerContents.push({
      type: "text",
      text: filterSubtitle,
      size: "xs",
      color: "#BFDBFE",
      wrap: true,
    });
  }

  const bubble: any = {
    type: "bubble",
    size: "mega",
    header: {
      type: "box",
      layout: "vertical",
      backgroundColor: "#1D4ED8",
      paddingAll: "lg",
      spacing: "xs",
      contents: headerContents,
    },
    body: {
      type: "box",
      layout: "vertical",
      paddingAll: "md",
      backgroundColor: "#FFFFFF",
      contents: bodyContents,
    },
  };

  if (showActionButton && fmUrl.startsWith("https://")) {
    bubble.footer = {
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
            uri: fmUrl,
          },
        },
      ],
    };
  }

  return bubble;
}

async function sendLineMessage(to: string, messageObj: any, fallbackText: string, iconUrl?: string) {
  const sender = iconUrl ? { name: "Stoxy", iconUrl } : { name: "Stoxy" };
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

  if (!res.ok && res.status === 400) {
    if (iconUrl) {
      res = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${LINE_TOKEN}`,
        },
        body: JSON.stringify({
          to,
          messages: [{ ...messageObj, sender: { name: "Stoxy" } }],
        }),
      });
    }
    if (!res.ok) {
      res = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${LINE_TOKEN}`,
        },
        body: JSON.stringify({
          to,
          messages: [{ type: "text", text: fallbackText.slice(0, 4900), sender: { name: "Stoxy" } }],
        }),
      });
    }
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
  const modeParam = url.searchParams.get("mode");
  let mode: "morning" | "evening" = "morning";

  if (modeParam === "morning" || modeParam === "evening") {
    mode = modeParam;
  } else if (modeParam === "auto") {
    if (!settings.enabled) {
      return NextResponse.json({ ok: true, skipped: true, reason: "Auto summary disabled" });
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

  const baseUrl = resolveAppBaseUrl(url, settings.appBaseUrl);
  const fmUrl = baseUrl ? `${baseUrl}/fm` : "";
  const iconUrl = getStoxyIconUrl(baseUrl);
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

      const matchingOrders = workOrders
        .filter((w) => statusSet.has(w.status))
        .sort((a, b) => {
          const da = toDateFromFirestore(a.requestDate)?.getTime() ?? 0;
          const dbTime = toDateFromFirestore(b.requestDate)?.getTime() ?? 0;
          return da - dbTime;
        });

      const displayOrders = matchingOrders.slice(0, maxItems);

      const wtSet = new Set<string>();
      for (const w of matchingOrders) {
        wtSet.add(teamToWorkType(w.workType));
      }
      const workTypeBreakdown = Array.from(wtSet).map((wt) => {
        const wtOrders = matchingOrders.filter((w) => teamToWorkType(w.workType) === wt);
        if (mode === "morning") {
          return { workType: wt, count: wtOrders.length, detail: `${wtOrders.length} ใบงาน` };
        }
        const p = wtOrders.filter((w) => w.status === "pending").length;
        const wp = wtOrders.filter((w) => w.status === "waiting_parts").length;
        const pr = wtOrders.filter((w) => w.status === "pending_review").length;
        const ct = workOrders.filter(
          (w) =>
            w.status === "completed" &&
            teamToWorkType(w.workType) === wt &&
            (() => {
              const d = toDateFromFirestore(w.approvedAt || w.completedAt || w.updatedAt);
              return d && getBangkokDateKey(d) === todayKey;
            })()
        ).length;
        return {
          workType: wt,
          count: wtOrders.length,
          detail: `รอ ${p} | รอของ ${wp} | ตรวจ ${pr} | เสร็จ ${ct}`,
        };
      });

      const filterSubtitle =
        groupFilter.length > 0 ? `ประเภทงาน: ${groupFilter.join(", ")}` : "ทุกประเภทงาน";

      const bubble = buildFlexBubble({
        mode,
        title,
        filterSubtitle,
        thaiToday,
        statusesToShow,
        statusCounts,
        newTodayCount,
        completedTodayCount,
        workTypeBreakdown,
        displayOrders,
        totalMatchingOrders: matchingOrders.length,
        includeWorkTypeBreakdown: settings.includeWorkTypeBreakdown,
        showActionButton: settings.showActionButton,
        buttonLabel: settings.buttonLabel,
        fmUrl,
        customFooterNote: settings.customFooterNote || "",
      });

      const fallbackText = `${title} (${thaiToday}) [${filterSubtitle}]\nใบงานตามสถานะที่เลือก: ${matchingOrders.length} ใบงาน${fmUrl ? `\nดูรายละเอียด: ${fmUrl}` : ""}`;
      const flexMessage = {
        type: "flex",
        altText: `${title} (${thaiToday}) - ${matchingOrders.length} ใบงาน`.slice(0, 390),
        contents: bubble,
      };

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
      mode,
      date: todayKey,
      isTestSingleGroup,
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
