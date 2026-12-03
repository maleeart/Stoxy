"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getFMWorkOrders } from "@/services/fm.service";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/hooks/useAuth";
import {
  ArrowLeft,
  Bell,
  Clock,
  ExternalLink,
  Eye,
  Loader2,
  Save,
  Send,
  Sun,
  Moon,
} from "lucide-react";
import { toast } from "sonner";
import { cn, formatDate, toDate } from "@/lib/utils";
import { WORK_TYPE_OPTIONS, teamToWorkType, type FMWorkOrderStatus } from "@/types";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  FM_STATUS_OPTIONS,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";

const REF = doc(db, "settings", "line_summary");

const MORNING_TIMES = ["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"];
const EVENING_TIMES = ["15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00"];

export default function LineSummarySettingsPage() {
  const { stoxyUser } = useAuth();
  const router = useRouter();
  const isAdmin = stoxyUser?.role === "admin" || stoxyUser?.role === "manager";

  const [settings, setSettings] = useState<LineSummarySettings>(DEFAULT_LINE_SUMMARY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingMode, setTestingMode] = useState<"morning" | "evening" | null>(null);
  const [previewMode, setPreviewMode] = useState<"morning" | "evening">("morning");

  const { data: fmWorkOrders = [] } = useQuery({
    queryKey: ["fm_workorders", "line_preview"],
    queryFn: getFMWorkOrders,
    staleTime: 1000 * 60 * 2,
  });

  const previewData = useMemo(() => {
    const todayStr = new Date().toDateString();
    let orders = fmWorkOrders;
    if (settings.workTypesFilter && settings.workTypesFilter.length > 0) {
      const allowed = new Set(settings.workTypesFilter);
      orders = orders.filter((w) => allowed.has(teamToWorkType(w.workType)));
    }

    const statusCounts: Record<string, number> = {
      pending: orders.filter((w) => w.status === "pending").length,
      waiting_parts: orders.filter((w) => w.status === "waiting_parts").length,
      pending_review: orders.filter((w) => w.status === "pending_review").length,
      completed: orders.filter((w) => w.status === "completed").length,
      rejected: orders.filter((w) => w.status === "rejected").length,
    };

    const newTodayCount = orders.filter((w) => {
      const d = toDate(w.createdAt || w.requestDate);
      return d && d.toDateString() === todayStr;
    }).length;

    const completedTodayCount = orders.filter((w) => {
      if (w.status !== "completed") return false;
      const d = toDate(w.approvedAt || w.completedAt || w.updatedAt);
      return d && d.toDateString() === todayStr;
    }).length;

    const statusesToShow: FMWorkOrderStatus[] =
      previewMode === "morning"
        ? (settings.morningStatuses?.length ? settings.morningStatuses : ["pending"])
        : (settings.eveningStatuses?.length ? settings.eveningStatuses : ["pending", "waiting_parts", "pending_review"]);

    const statusSet = new Set(statusesToShow);
    const matchingOrders = orders.filter((w) => statusSet.has(w.status));

    const wtSet = new Set<string>();
    for (const w of matchingOrders) wtSet.add(teamToWorkType(w.workType));
    const workTypeBreakdown = Array.from(wtSet).map((wt) => {
      const wtOrders = matchingOrders.filter((w) => teamToWorkType(w.workType) === wt);
      if (previewMode === "morning") {
        return { workType: wt, detail: `${wtOrders.length} ใบงาน` };
      }
      const p = wtOrders.filter((w) => w.status === "pending").length;
      const wp = wtOrders.filter((w) => w.status === "waiting_parts").length;
      const pr = wtOrders.filter((w) => w.status === "pending_review").length;
      const ct = orders.filter(
        (w) =>
          w.status === "completed" &&
          teamToWorkType(w.workType) === wt &&
          (() => {
            const d = toDate(w.approvedAt || w.completedAt || w.updatedAt);
            return d && d.toDateString() === todayStr;
          })()
      ).length;
      return { workType: wt, detail: `รอ ${p} | รอของ ${wp} | ตรวจ ${pr} | เสร็จ ${ct}` };
    });

    const maxShow = Math.min(settings.morningMaxItems || 15, 5);
    return {
      statusCounts,
      newTodayCount,
      completedTodayCount,
      statusesToShow,
      matchingOrders,
      displayOrders: matchingOrders.slice(0, maxShow),
      workTypeBreakdown,
    };
  }, [fmWorkOrders, settings, previewMode]);

  useEffect(() => {
    getDoc(REF)
      .then((snap) => {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        if (snap.exists()) {
          const data = snap.data() as Partial<LineSummarySettings>;
          setSettings({
            ...DEFAULT_LINE_SUMMARY_SETTINGS,
            ...data,
            appBaseUrl: data.appBaseUrl || origin,
          });
        } else {
          setSettings({
            ...DEFAULT_LINE_SUMMARY_SETTINGS,
            appBaseUrl: origin,
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  if (!isAdmin) {
    return (
      <AppShell title="แจ้งเตือน LINE">
        <div className="text-center py-24 text-gray-400">เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</div>
      </AppShell>
    );
  }

  function toggleStatus(target: "morningStatuses" | "eveningStatuses", st: FMWorkOrderStatus) {
    setSettings((prev) => {
      const current = prev[target] || [];
      const exists = current.includes(st);
      const next = exists ? current.filter((x) => x !== st) : [...current, st];
      if (next.length === 0) {
        toast.error("ต้องเลือกอย่างน้อย 1 สถานะ");
        return prev;
      }
      return { ...prev, [target]: next };
    });
  }

  function toggleWorkType(wt: string) {
    setSettings((prev) => {
      const current = prev.workTypesFilter || [];
      const next = current.includes(wt) ? current.filter((x) => x !== wt) : [...current, wt];
      return { ...prev, workTypesFilter: next };
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      await setDoc(REF, settings, { merge: true });
      toast.success("บันทึกการตั้งค่าแจ้งเตือน LINE เรียบร้อยแล้ว");
    } catch {
      toast.error("เกิดข้อผิดพลาดในการบันทึก");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestSend(mode: "morning" | "evening") {
    setTestingMode(mode);
    try {
      // Save current settings first so test reflects latest edits
      await setDoc(REF, settings, { merge: true });
      const res = await fetch("/api/settings/line-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(`ส่งทดสอบรอบ${mode === "morning" ? "เช้า" : "เย็น"}เข้ากลุ่ม LINE แล้ว (${data.matched ?? 0} ใบงาน)`);
      } else {
        toast.error(data.error || "ส่งไม่สำเร็จ กรุณาตรวจสอบ ENV ใน Vercel");
      }
    } catch {
      toast.error("ไม่สามารถส่งข้อความทดสอบได้");
    } finally {
      setTestingMode(null);
    }
  }

  return (
    <AppShell title="ตั้งค่าแจ้งเตือน LINE">
      <div className="max-w-6xl mx-auto space-y-5 pb-10">
        <div className="flex items-center justify-between gap-3">
          <button
            onClick={() => router.push("/settings")}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> ตั้งค่า
          </button>
          <button
            onClick={handleSave}
            disabled={saving || loading}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-[#1D4ED8] text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors shadow-xs"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่า"}
          </button>
        </div>

        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#1D4ED8]" />
            ตั้งค่าแจ้งเตือนและสรุปใบงาน FM ทาง LINE
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            กำหนดเวลาส่ง ข้อความ กลุ่มสถานะที่แสดง และปุ่มลิงก์เข้าดูรายละเอียดบน Stoxy
          </p>
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-36 bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Settings Form */}
            <div className="lg:col-span-7 space-y-5">
            {/* Master Toggle */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-gray-900 dark:text-white">เปิดใช้งานการส่งสรุปรายวันอัตโนมัติ</p>
                <p className="text-xs text-gray-400 mt-0.5">ส่งเข้ากลุ่ม LINE ตามเวลาที่กำหนดด้านล่าง (เวลาไทย UTC+7)</p>
              </div>
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, enabled: !s.enabled }))}
                className={cn(
                  "px-4 py-1.5 rounded-full text-xs font-bold transition-all",
                  settings.enabled
                    ? "bg-emerald-500 text-white"
                    : "bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                )}
              >
                {settings.enabled ? "เปิดใช้งาน" : "ปิดอยู่"}
              </button>
            </div>

            {/* Morning Card */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-amber-200/70 dark:border-amber-900/50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 flex items-center justify-center">
                    <Sun className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">รอบเช้า (แจ้งเตือนงานค้าง)</h3>
                    <p className="text-xs text-gray-400">กำหนดเวลาและกลุ่มสถานะที่จะส่งช่วงเช้า</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, morningEnabled: !s.morningEnabled }))}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-bold transition-all",
                    settings.morningEnabled
                      ? "bg-amber-500 text-white"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                  )}
                >
                  {settings.morningEnabled ? "เปิด" : "ปิด"}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                    <Clock className="w-3 h-3 inline mr-1" /> เวลาส่งรอบเช้า
                  </label>
                  <select
                    value={settings.morningTime}
                    onChange={(e) => setSettings((s) => ({ ...s, morningTime: e.target.value }))}
                    className="input-field"
                  >
                    {MORNING_TIMES.map((t) => (
                      <option key={t} value={t}>{t} น.</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                    จำนวนรายการสูงสุดในข้อความ
                  </label>
                  <select
                    value={settings.morningMaxItems}
                    onChange={(e) => setSettings((s) => ({ ...s, morningMaxItems: Number(e.target.value) }))}
                    className="input-field"
                  >
                    {[5, 10, 15, 20].map((n) => (
                      <option key={n} value={n}>{n} รายการ</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  หัวข้อข้อความรอบเช้า
                </label>
                <input
                  value={settings.morningTitle}
                  onChange={(e) => setSettings((s) => ({ ...s, morningTitle: e.target.value }))}
                  placeholder="แจ้งเตือนใบงาน FM ประจำเช้า"
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
                  กลุ่มสถานะที่ต้องการแจ้งเตือนรอบเช้า
                </label>
                <div className="flex flex-wrap gap-2">
                  {FM_STATUS_OPTIONS.map((st) => {
                    const active = settings.morningStatuses.includes(st.value);
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => toggleStatus("morningStatuses", st.value)}
                        className={cn(
                          "px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all",
                          active
                            ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                            : "bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700"
                        )}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleTestSend("morning")}
                  disabled={testingMode !== null}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl transition-colors disabled:opacity-50"
                >
                  {testingMode === "morning" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  ทดสอบส่งรอบเช้าทันที
                </button>
              </div>
            </div>

            {/* Evening Card */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-blue-200/70 dark:border-blue-900/50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-[#1D4ED8] dark:text-blue-300 flex items-center justify-center">
                    <Moon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">รอบเย็น (สรุปประจำวัน)</h3>
                    <p className="text-xs text-gray-400">สรุปงานเข้าใหม่ เสร็จสิ้นวันนี้ และยอดคงค้าง</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, eveningEnabled: !s.eveningEnabled }))}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-bold transition-all",
                    settings.eveningEnabled
                      ? "bg-[#1D4ED8] text-white"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                  )}
                >
                  {settings.eveningEnabled ? "เปิด" : "ปิด"}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                    <Clock className="w-3 h-3 inline mr-1" /> เวลาส่งรอบเย็น
                  </label>
                  <select
                    value={settings.eveningTime}
                    onChange={(e) => setSettings((s) => ({ ...s, eveningTime: e.target.value }))}
                    className="input-field"
                  >
                    {EVENING_TIMES.map((t) => (
                      <option key={t} value={t}>{t} น.</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                    หัวข้อข้อความรอบเย็น
                  </label>
                  <input
                    value={settings.eveningTitle}
                    onChange={(e) => setSettings((s) => ({ ...s, eveningTitle: e.target.value }))}
                    placeholder="สรุปใบงาน FM ประจำวัน"
                    className="input-field"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
                  กลุ่มสถานะยอดคงค้างที่แสดงในรอบเย็น
                </label>
                <div className="flex flex-wrap gap-2">
                  {FM_STATUS_OPTIONS.map((st) => {
                    const active = settings.eveningStatuses.includes(st.value);
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => toggleStatus("eveningStatuses", st.value)}
                        className={cn(
                          "px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all",
                          active
                            ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                            : "bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700"
                        )}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => handleTestSend("evening")}
                  disabled={testingMode !== null}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl transition-colors disabled:opacity-50"
                >
                  {testingMode === "evening" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  ทดสอบส่งรอบเย็นทันที
                </button>
              </div>
            </div>

            {/* Content & Action Button */}
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 space-y-4">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">เนื้อหา & ปุ่มกดดูรายละเอียด</h3>

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-gray-800 dark:text-gray-200">แสดงสรุปแยกตามประเภทงาน</p>
                  <p className="text-[11px] text-gray-400">แยกยอดงานไฟฟ้า, งานระบบปรับอากาศ ฯลฯ ใน Bubble</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, includeWorkTypeBreakdown: !s.includeWorkTypeBreakdown }))}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-bold transition-all",
                    settings.includeWorkTypeBreakdown
                      ? "bg-emerald-500 text-white"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                  )}
                >
                  {settings.includeWorkTypeBreakdown ? "แสดง" : "ซ่อน"}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
                  กรองเฉพาะประเภทงาน (ถ้าไม่เลือก = รวมทุกประเภทงาน)
                </label>
                <div className="flex flex-wrap gap-2">
                  {WORK_TYPE_OPTIONS.map((wt) => {
                    const active = settings.workTypesFilter.includes(wt);
                    return (
                      <button
                        key={wt}
                        type="button"
                        onClick={() => toggleWorkType(wt)}
                        className={cn(
                          "px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all",
                          active
                            ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                            : "bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700"
                        )}
                      >
                        {wt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-gray-100 dark:border-gray-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1">
                      <ExternalLink className="w-3.5 h-3.5 text-[#1D4ED8]" /> ปุ่มกดเข้าดูรายละเอียดใบงาน FM
                    </p>
                    <p className="text-[11px] text-gray-400">ปุ่มด้านท้าย Bubble สำหรับกดเปิดหน้าใบงาน FM บน Stoxy</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, showActionButton: !s.showActionButton }))}
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-bold transition-all",
                      settings.showActionButton
                        ? "bg-[#1D4ED8] text-white"
                        : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                    )}
                  >
                    {settings.showActionButton ? "แสดงปุ่ม" : "ซ่อนปุ่ม"}
                  </button>
                </div>

                {settings.showActionButton && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        ข้อความบนปุ่ม
                      </label>
                      <input
                        value={settings.buttonLabel}
                        onChange={(e) => setSettings((s) => ({ ...s, buttonLabel: e.target.value }))}
                        placeholder="ดูรายละเอียดใบงาน FM"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        ลิงก์เว็บ Stoxy (ต้องขึ้นต้นด้วย https://)
                      </label>
                      <input
                        value={settings.appBaseUrl}
                        onChange={(e) => setSettings((s) => ({ ...s, appBaseUrl: e.target.value }))}
                        placeholder="https://stoxy-xxxx.vercel.app"
                        className="input-field font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                  หมายเหตุเพิ่มเติมด้านท้ายข้อความ (ถ้ามี)
                </label>
                <input
                  value={settings.customFooterNote}
                  onChange={(e) => setSettings((s) => ({ ...s, customFooterNote: e.target.value }))}
                  placeholder="เช่น กรุณาอัปเดตสถานะใบงานหลังดำเนินการเสร็จสิ้น"
                  className="input-field"
                />
              </div>
            </div>
            </div>

            {/* Right: Live LINE Bubble Preview */}
            <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-[#1D4ED8]" /> ตัวอย่างข้อความใน LINE
                  </span>
                  <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-0.5 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewMode("morning")}
                      className={cn(
                        "px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1",
                        previewMode === "morning"
                          ? "bg-white dark:bg-gray-700 text-amber-600 shadow-xs"
                          : "text-gray-500 dark:text-gray-400"
                      )}
                    >
                      <Sun className="w-3 h-3" /> รอบเช้า
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode("evening")}
                      className={cn(
                        "px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1",
                        previewMode === "evening"
                          ? "bg-white dark:bg-gray-700 text-[#1D4ED8] dark:text-blue-300 shadow-xs"
                          : "text-gray-500 dark:text-gray-400"
                      )}
                    >
                      <Moon className="w-3 h-3" /> รอบเย็น
                    </button>
                  </div>
                </div>

                {/* LINE Chat Canvas */}
                <div className="rounded-2xl bg-[#8CABD9] dark:bg-slate-800 p-3.5 space-y-2">
                  {/* Bot Sender Row */}
                  <div className="flex items-center gap-2">
                    <img
                      src="/icons/icon-192.png"
                      alt="Stoxy"
                      className="w-7 h-7 rounded-full border border-white/60 bg-white object-cover shrink-0"
                    />
                    <span className="text-xs font-semibold text-white drop-shadow-xs">
                      Stoxy · {previewMode === "morning" ? settings.morningTime : settings.eveningTime} น.
                    </span>
                  </div>

                  {/* Flex Bubble */}
                  <div className="rounded-2xl overflow-hidden shadow-md bg-white text-gray-900 border border-blue-900/10">
                    {/* Header */}
                    <div className="bg-[#1D4ED8] px-4 py-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-block bg-[#FBBF24] text-[#0F172A] text-[10px] font-extrabold px-2 py-0.5 rounded">
                          {previewMode === "morning" ? "☀️ STOXY MORNING" : "🌆 STOXY EVENING"}
                        </span>
                        <span className="text-[11px] text-blue-100">
                          {new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-white leading-snug">
                        {(previewMode === "morning" ? settings.morningTitle : settings.eveningTitle) || "สรุปใบงาน FM"}
                      </p>
                    </div>

                    {/* Body */}
                    <div className="p-3.5 space-y-3 bg-white">
                      {/* KPI Status Tiles */}
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                        {FM_STATUS_OPTIONS.filter((s) => previewData.statusesToShow.includes(s.value))
                          .slice(0, 4)
                          .map((st) => (
                            <div
                              key={st.value}
                              style={{ backgroundColor: st.bgHex, color: st.textHex }}
                              className="rounded-lg py-2 px-1 text-center"
                            >
                              <p className="text-base font-extrabold leading-none">
                                {previewData.statusCounts[st.value] ?? 0}
                              </p>
                              <p className="text-[10px] font-bold mt-1 leading-tight">{st.shortLabel}</p>
                            </div>
                          ))}
                      </div>

                      {/* Evening Today Strip */}
                      {previewMode === "evening" && (
                        <div className="grid grid-cols-2 divide-x divide-blue-200 bg-[#EFF6FF] rounded-lg py-2 text-center">
                          <div>
                            <p className="text-[10px] text-slate-500">แจ้งใหม่วันนี้</p>
                            <p className="text-xs font-bold text-[#1D4ED8]">{previewData.newTodayCount} ใบงาน</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-500">เสร็จสิ้นวันนี้</p>
                            <p className="text-xs font-bold text-[#047857]">{previewData.completedTodayCount} ใบงาน</p>
                          </div>
                        </div>
                      )}

                      {/* Work Type Breakdown */}
                      {settings.includeWorkTypeBreakdown && previewData.workTypeBreakdown.length > 0 && (
                        <div className="bg-[#F8FAFC] border border-slate-200 rounded-lg p-2.5 space-y-1">
                          <p className="text-[11px] font-bold text-slate-800">แยกตามประเภทงาน</p>
                          {previewData.workTypeBreakdown.map((wt) => (
                            <div key={wt.workType} className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-slate-600 truncate">• {wt.workType}</span>
                              <span className="font-bold text-[#1D4ED8] shrink-0">{wt.detail}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Sample Work Order Cards */}
                      {previewData.displayOrders.length === 0 ? (
                        <div className="bg-[#ECFDF5] rounded-lg py-3 px-2 text-center">
                          <p className="text-xs font-bold text-[#047857]">✅ ไม่มีใบงานค้างในสถานะที่เลือกครับ</p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold text-slate-500">
                            รายการใบงาน ({previewData.matchingOrders.length} ใบงาน)
                          </p>
                          {previewData.displayOrders.map((w) => {
                            const stMeta = FM_STATUS_OPTIONS.find((s) => s.value === w.status) || FM_STATUS_OPTIONS[0];
                            return (
                              <div
                                key={w.id}
                                className="border border-slate-200 rounded-lg p-2 space-y-0.5 bg-white"
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="text-[11px] font-bold text-[#1D4ED8] truncate">
                                    FM-{w.workOrderNumber} · {teamToWorkType(w.workType)}
                                  </span>
                                  <span
                                    style={{ backgroundColor: stMeta.bgHex, color: stMeta.textHex }}
                                    className="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0"
                                  >
                                    {stMeta.shortLabel}
                                  </span>
                                </div>
                                <p className="text-[11px] font-bold text-slate-900 line-clamp-1">{w.title}</p>
                                <p className="text-[10px] text-slate-500 truncate">
                                  📍 {w.location || "-"} · {formatDate(w.requestDate)}
                                  {w.status === "waiting_parts" && w.repDocNumber ? ` · ${w.repDocNumber}` : ""}
                                </p>
                              </div>
                            );
                          })}
                          {previewData.matchingOrders.length > previewData.displayOrders.length && (
                            <p className="text-[10px] text-slate-400 text-center pt-0.5">
                              ...และอีก {previewData.matchingOrders.length - previewData.displayOrders.length} ใบงาน
                            </p>
                          )}
                        </div>
                      )}

                      {settings.customFooterNote.trim() && (
                        <p className="text-[11px] text-slate-600 pt-1">{settings.customFooterNote.trim()}</p>
                      )}
                    </div>

                    {/* Footer Button */}
                    {settings.showActionButton && (
                      <div className="bg-[#F8FAFC] px-3.5 py-2.5 border-t border-slate-100">
                        <div className="w-full py-2 bg-[#1D4ED8] text-white text-xs font-bold rounded-lg text-center">
                          {settings.buttonLabel || "ดูรายละเอียดใบงาน FM"}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
