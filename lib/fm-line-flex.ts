import {
  FM_STATUS_OPTIONS,
  getFMStatusActionTimestamp,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";
import { teamToWorkType, type FMWorkOrderStatus } from "@/types";

export function getBangkokDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function getBangkokThaiDate(date: Date): string {
  return date.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function getBangkokMinutes(date: Date): number {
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

export function getBangkokDayOfWeek(date: Date): number {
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

export function parseHHmmToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function toDateFromFirestore(ts: any): Date | null {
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

export function resolveCleanAppOrigin(reqUrl: URL, settingsBaseUrl?: string): string {
  let raw = "";
  const cleanSettings = (settingsBaseUrl || "").trim().replace(/\/$/, "");
  const customEnv = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`.replace(/\/$/, "")
    : "";

  if (cleanSettings.startsWith("https://")) raw = cleanSettings;
  else if (customEnv.startsWith("https://")) raw = customEnv;
  else if (prodHost) raw = prodHost;
  else if (reqUrl.protocol === "https:") raw = reqUrl.origin.replace(/\/$/, "");

  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return raw;
  }
}

function getWaitingPartsLabel(w: {
  status?: string;
  repDocNumber?: string;
  waitingPartsReason?: string;
}): string {
  if (w.status !== "waiting_parts") return "";
  const rep = String(w.repDocNumber || "").trim();
  if (rep) return rep;
  const reason = String(w.waitingPartsReason || "").trim();
  if (!reason) return "";
  return reason.length > 18 ? `${reason.slice(0, 18)}…` : reason;
}

function buildOrderRows(orders: any[], isSingleWorkTypeFilter: boolean): any[] {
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
        ...(w.status === "rejected" && String(w.rejectedReason || "").trim()
          ? [
              {
                type: "text",
                text: `↩️ เหตุผล: ${String(w.rejectedReason).trim()}`,
                size: "xxs",
                weight: "bold",
                color: "#BE123C",
                wrap: true,
                maxLines: 2,
              },
            ]
          : []),
      ],
    };
  });
}

export function buildFlexContents(params: {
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
  const isSingleWorkTypeFilter =
    filterSubtitle.startsWith("ประเภทงาน:") && !filterSubtitle.includes(",");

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
              {
                type: "text",
                text: `${newTodayCount} ใบงาน`,
                size: "sm",
                weight: "bold",
                color: "#1D4ED8",
                align: "center",
              },
            ],
          },
          { type: "separator", color: "#BFDBFE" },
          {
            type: "box",
            layout: "vertical",
            flex: 1,
            contents: [
              { type: "text", text: "เสร็จสิ้นวันนี้", size: "xxs", color: "#64748B", align: "center" },
              {
                type: "text",
                text: `${completedTodayCount} ใบงาน`,
                size: "sm",
                weight: "bold",
                color: "#047857",
                align: "center",
              },
            ],
          },
        ],
      });
    }
    return contents;
  };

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
  }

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

export function buildGroupFMSummaryPayload(params: {
  allWorkOrders: any[];
  groupWorkTypesFilter?: string[];
  settings: LineSummarySettings;
  mode: "morning" | "evening";
  reqUrl: URL;
  now?: Date;
}) {
  const { allWorkOrders, groupWorkTypesFilter, settings, mode, reqUrl } = params;
  const now = params.now || new Date();
  const todayKey = getBangkokDateKey(now);
  const thaiToday = getBangkokThaiDate(now);

  const statusesToShow: FMWorkOrderStatus[] =
    mode === "morning"
      ? settings.morningStatuses?.length
        ? settings.morningStatuses
        : ["pending"]
      : settings.eveningStatuses?.length
      ? settings.eveningStatuses
      : ["pending", "waiting_parts", "pending_review"];
  const statusSet = new Set(statusesToShow);
  const maxItems = Math.max(1, Math.min(20, settings.morningMaxItems || 15));

  const baseUrl = resolveCleanAppOrigin(reqUrl, settings.appBaseUrl);
  const fmUrl = baseUrl ? `${baseUrl}/fm` : "";
  const iconUrl =
    baseUrl && baseUrl.startsWith("https://") ? `${baseUrl}/icons/icon-192.png` : undefined;
  const title = mode === "morning" ? settings.morningTitle : settings.eveningTitle;

  const groupFilter = Array.isArray(groupWorkTypesFilter) ? groupWorkTypesFilter : [];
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

  return {
    flexMessage,
    flexContents,
    fallbackText,
    iconUrl,
    matchedCount: matchingOrders.length,
    todayKey,
  };
}
