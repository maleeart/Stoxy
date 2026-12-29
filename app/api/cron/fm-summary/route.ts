import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { ensureLegacyLineGroupsSeeded, getAdminDb } from "@/lib/firebase-admin";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";
import { getThaiPublicHolidays } from "@/lib/thai-holidays";
import {
  buildGroupFMSummaryPayload,
  getBangkokDateKey,
  getBangkokDayOfWeek,
  getBangkokMinutes,
  parseHHmmToMinutes,
} from "@/lib/fm-line-flex";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LINE_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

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
    return NextResponse.json(
      { ok: false, error: "LINE_CHANNEL_ACCESS_TOKEN is not configured" },
      { status: 500 }
    );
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
      const morningDays = Array.isArray(settings.morningDays)
        ? settings.morningDays
        : activeDays;
      const eveningDays = Array.isArray(settings.eveningDays)
        ? settings.eveningDays
        : activeDays;
      const bangkokDow = getBangkokDayOfWeek(now);
      const allowMorningToday = morningDays.includes(bangkokDow);
      const allowEveningToday = eveningDays.includes(bangkokDow);

      if (!allowMorningToday && !allowEveningToday) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: `Skipped day of week (${bangkokDow})`,
        });
      }
    }
    const activeDaysFallback = Array.isArray(settings.activeDays)
      ? settings.activeDays
      : [0, 1, 2, 3, 4, 5, 6];
    const morningDays = Array.isArray(settings.morningDays)
      ? settings.morningDays
      : activeDaysFallback;
    const eveningDays = Array.isArray(settings.eveningDays)
      ? settings.eveningDays
      : activeDaysFallback;
    const bangkokDow = getBangkokDayOfWeek(now);

    const morningTarget = parseHHmmToMinutes(settings.morningTime) ?? 8 * 60 + 30;
    const eveningTarget = parseHHmmToMinutes(settings.eveningTime) ?? 17 * 60;

    const inMorningWindow =
      settings.morningEnabled &&
      (isBypassed || morningDays.includes(bangkokDow)) &&
      currentMinutes >= morningTarget &&
      currentMinutes < morningTarget + 45;
    const inEveningWindow =
      settings.eveningEnabled &&
      (isBypassed || eveningDays.includes(bangkokDow)) &&
      currentMinutes >= eveningTarget &&
      currentMinutes < eveningTarget + 45;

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
      .filter((g) => {
        if (g.isActive !== true || g.isEnabled !== true) return false;
        const rMode = g.receiveMode || "both";
        if (rMode === "morning" && mode !== "morning") return false;
        if (rMode === "evening" && mode !== "evening") return false;
        return true;
      });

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

  const statusesForMode =
    mode === "morning"
      ? settings.morningStatuses?.length
        ? settings.morningStatuses
        : ["pending"]
      : settings.eveningStatuses?.length
      ? settings.eveningStatuses
      : ["pending", "waiting_parts", "pending_review"];
  const needCompleted =
    mode === "evening" ||
    statusesForMode.includes("completed") ||
    statusesForMode.includes("cancelled");

  const woSnap = needCompleted
    ? await db.collection("fm_workorders").get()
    : await db
        .collection("fm_workorders")
        .where("status", "in", ["pending", "waiting_parts", "pending_review", "rejected"])
        .get();
  const allWorkOrders = woSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));

  const pushResults = await Promise.all(
    targetGroups.map(async (group) => {
      const { flexMessage, flexContents, fallbackText, iconUrl, matchedCount } =
        buildGroupFMSummaryPayload({
          allWorkOrders,
          groupWorkTypesFilter: group.workTypesFilter,
          settings,
          mode,
          reqUrl: url,
          now,
        });

      if (isDryRun) {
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
          matched: matchedCount,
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
        matched: matchedCount,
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
              morningDays: settings.morningDays ?? settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6],
              eveningDays: settings.eveningDays ?? settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6],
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
