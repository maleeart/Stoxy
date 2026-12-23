"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  Calendar,
  Clock,
  ExternalLink,
  Eye,
  Loader2,
  Moon,
  RefreshCw,
  Save,
  Send,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn, formatDate, toDate } from "@/lib/utils";
import { teamToWorkType, type FMWorkOrderStatus } from "@/types";
import { useWorkTypes } from "@/hooks/useWorkTypes";
import {
  DEFAULT_LINE_SUMMARY_SETTINGS,
  FM_STATUS_OPTIONS,
  WEEKDAY_OPTIONS,
  getFMStatusActionTimestamp,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";

const REF = doc(db, "settings", "line_summary");

const MORNING_TIMES = ["07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00"];
const EVENING_TIMES = ["15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00"];

export default function LineSummarySettingsPage() {
  const { firebaseUser, stoxyUser } = useAuth();
  const router = useRouter();
  const isAdmin = stoxyUser?.role === "admin" || stoxyUser?.role === "manager";
  const { inventoryWorkTypes } = useWorkTypes();

  const [settings, setSettings] = useState<LineSummarySettings>(DEFAULT_LINE_SUMMARY_SETTINGS);
  const [groups, setGroups] = useState<LineGroupConfig[]>([]);
  const [groupsError, setGroupsError] = useState<string>("");
  const [manualGroupId, setManualGroupId] = useState<string>("");
  const [addingManualGroup, setAddingManualGroup] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [refreshingGroups, setRefreshingGroups] = useState(false);
  const [savingGroupIds, setSavingGroupIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [testingMode, setTestingMode] = useState<"morning" | "evening" | null>(null);
  const [previewMode, setPreviewMode] = useState<"morning" | "evening">("morning");
  const [newHolidayDate, setNewHolidayDate] = useState<string>("");
  const [upcomingHolidays, setUpcomingHolidays] = useState<Array<{ date: string; name: string }>>([]);
  const [newForwardUrl, setNewForwardUrl] = useState<string>("");
  const [pingingUrl, setPingingUrl] = useState<string | null>(null);
  const [lineQuota, setLineQuota] = useState<{
    quotaType: string;
    limit: number | null;
    used: number;
    botName: string | null;
    basicId: string | null;
  } | null>(null);
  const [loadingQuota, setLoadingQuota] = useState(false);

  const { data: fmWorkOrders = [] } = useQuery({
    queryKey: ["fm_workorders", "line_preview"],
    queryFn: getFMWorkOrders,
    staleTime: 1000 * 60 * 2,
  });

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (!firebaseUser) return {};
    const token = await firebaseUser.getIdToken();
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
  }, [firebaseUser]);

  const loadGroups = useCallback(
    async (refreshNames = false) => {
      if (!firebaseUser) return;
      if (refreshNames) setRefreshingGroups(true);
      setGroupsError("");
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/settings/line-groups${refreshNames ? "?refresh=1" : ""}`, {
          headers,
        });
        const rawText = await res.text();
        let data: any = null;
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(`HTTP ${res.status} (${rawText.slice(0, 80).replace(/<[^>]+>/g, " ").trim()})`);
        }
        if (data.ok && Array.isArray(data.groups)) {
          setGroups(data.groups);
          setSelectedGroupId((prev) => {
            if (prev && data.groups.some((g: LineGroupConfig) => g.groupId === prev && g.isActive)) {
              return prev;
            }
            const firstEnabled = data.groups.find((g: LineGroupConfig) => g.isActive && g.isEnabled);
            const firstActive = data.groups.find((g: LineGroupConfig) => g.isActive);
            return firstEnabled?.groupId || firstActive?.groupId || "";
          });
          if (refreshNames) toast.success("อัปเดตรายชื่อกลุ่ม LINE เรียบร้อยแล้ว");
        } else {
          const msg = data?.error || `HTTP ${res.status}`;
          setGroupsError(msg);
          if (refreshNames) toast.error(msg);
        }
      } catch (err: any) {
        const msg = err?.message || "ไม่สามารถโหลดรายชื่อกลุ่มได้";
        setGroupsError(msg);
        if (refreshNames) toast.error(msg);
      } finally {
        if (refreshNames) setRefreshingGroups(false);
      }
    },
    [firebaseUser, getAuthHeaders]
  );

  const loadQuota = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingQuota(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/settings/line-quota", { headers });
      const data = await res.json();
      if (data?.ok) {
        setLineQuota({
          quotaType: data.quotaType,
          limit: data.limit,
          used: data.used,
          botName: data.botName,
          basicId: data.basicId,
        });
      }
    } catch {
      // ignore quota display errors silently
    } finally {
      setLoadingQuota(false);
    }
  }, [firebaseUser, getAuthHeaders]);

  useEffect(() => {
    if (!firebaseUser || !isAdmin) {
      setLoading(false);
      return;
    }
    Promise.all([
      getDoc(REF).then((snap) => {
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
      }),
      loadGroups(false),
      loadQuota(),
      getAuthHeaders()
        .then((headers) => fetch("/api/settings/thai-holidays", { headers }))
        .then((r) => r.json())
        .then((d) => {
          if (d?.ok && Array.isArray(d.holidays)) {
            setUpcomingHolidays(d.holidays);
          }
        })
        .catch(() => {}),
    ]).finally(() => setLoading(false));
  }, [firebaseUser, isAdmin, loadGroups, loadQuota, getAuthHeaders]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.groupId === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const previewData = useMemo(() => {
    const todayStr = new Date().toDateString();
    const activeFilter = selectedGroup?.workTypesFilter || [];
    const orders =
      activeFilter.length > 0
        ? fmWorkOrders.filter((w) => activeFilter.includes(teamToWorkType(w.workType)))
        : fmWorkOrders;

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
        ? settings.morningStatuses?.length
          ? settings.morningStatuses
          : ["pending"]
        : settings.eveningStatuses?.length
        ? settings.eveningStatuses
        : ["pending", "waiting_parts", "pending_review"];

    const getStatusActionMs = (w: (typeof fmWorkOrders)[number]) =>
      toDate(getFMStatusActionTimestamp(w) as any)?.getTime() ?? 0;

    const statusSet = new Set(statusesToShow);
    const matchingOrders = orders
      .filter((w) => statusSet.has(w.status))
      .sort((a, b) => getStatusActionMs(b) - getStatusActionMs(a));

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
    const filterSubtitle =
      activeFilter.length > 0 ? `ประเภทงาน: ${activeFilter.join(", ")}` : "ทุกประเภทงาน";

    const activeSections = FM_STATUS_OPTIONS.filter((s) => statusSet.has(s.value))
      .map((stMeta) => {
        const stOrders = matchingOrders.filter((w) => w.status === stMeta.value);
        return {
          stMeta,
          orders: stOrders,
          displayOrders: stOrders.slice(0, maxShow),
        };
      })
      .filter((sec) => sec.orders.length > 0)
      .slice(0, 10);

    return {
      statusCounts,
      newTodayCount,
      completedTodayCount,
      statusesToShow,
      matchingOrders,
      displayOrders: matchingOrders.slice(0, maxShow),
      activeSections,
      workTypeBreakdown,
      filterSubtitle,
    };
  }, [fmWorkOrders, settings, previewMode, selectedGroup]);

  if (!isAdmin) {
    return (
      <AppShell title="แจ้งเตือน LINE">
        <div className="text-center py-24 text-gray-400">เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</div>
      </AppShell>
    );
  }

  async function patchGroup(
    groupId: string,
    patch: Partial<Pick<LineGroupConfig, "isEnabled" | "workTypesFilter" | "receiveMode">>
  ) {
    setGroups((prev) =>
      prev.map((g) => (g.groupId === groupId ? { ...g, ...patch } : g))
    );
    setSavingGroupIds((prev) => new Set(prev).add(groupId));
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/settings/line-groups", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ groupId, ...patch }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
    } catch {
      toast.error("บันทึกการตั้งค่ากลุ่มไม่สำเร็จ");
      loadGroups(false);
    } finally {
      setSavingGroupIds((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
  }

  async function handleAddManualGroup() {
    const gid = manualGroupId.trim();
    if (!gid.startsWith("C")) {
      toast.error("Group ID ต้องขึ้นต้นด้วยตัว C (เช่น C1234abcd...)");
      return;
    }
    setAddingManualGroup(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/settings/line-groups", {
        method: "POST",
        headers,
        body: JSON.stringify({ groupId: gid }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      toast.success(`เพิ่มกลุ่ม "${data.groupName}" เรียบร้อยแล้ว`);
      setManualGroupId("");
      await loadGroups(false);
    } catch (err: any) {
      toast.error(err?.message || "เพิ่มกลุ่มไม่สำเร็จ");
    } finally {
      setAddingManualGroup(false);
    }
  }

  async function handleDeleteInactiveGroup(groupId: string, groupName: string) {
    if (!confirm(`ลบรายการกลุ่ม "${groupName}" ออกจากประวัติ?`)) return;
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/settings/line-groups?groupId=${encodeURIComponent(groupId)}`, {
        method: "DELETE",
        headers,
      });
      const data = await res.json();
      if (data.ok) {
        setGroups((prev) => prev.filter((g) => g.groupId !== groupId));
        toast.success("ลบรายการกลุ่มแล้ว");
      }
    } catch {
      toast.error("ลบไม่สำเร็จ");
    }
  }

  function toggleGroupWorkType(group: LineGroupConfig, wt: string) {
    const current = group.workTypesFilter || [];
    const next = current.includes(wt) ? current.filter((x) => x !== wt) : [...current, wt];
    patchGroup(group.groupId, { workTypesFilter: next });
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
    if (!selectedGroup || !selectedGroup.isActive) {
      toast.error("กรุณาเลือกกลุ่ม LINE ที่บอทอยู่ในกลุ่มก่อนกดส่งทดสอบครับ");
      return;
    }
    setTestingMode(mode);
    try {
      await setDoc(REF, settings, { merge: true });
      const headers = await getAuthHeaders();
      const res = await fetch("/api/settings/line-test", {
        method: "POST",
        headers,
        body: JSON.stringify({ mode, groupId: selectedGroup.groupId }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(
          `ส่งทดสอบรอบ${mode === "morning" ? "เช้า" : "เย็น"}เข้ากลุ่ม "${selectedGroup.groupName}" แล้ว (${data.matched ?? 0} ใบงาน)`
        );
      } else {
        toast.error(data.error || "ส่งไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า");
      }
    } catch {
      toast.error("ไม่สามารถส่งข้อความทดสอบได้");
    } finally {
      setTestingMode(null);
    }
  }

  const activeGroups = groups.filter((g) => g.isActive);
  const enabledGroupsCount = activeGroups.filter((g) => g.isEnabled).length;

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
            ตั้งค่าแจ้งเตือนและสรุปใบงาน FM ทาง LINE (รองรับหลายกลุ่ม)
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            เชิญบอทเข้ากลุ่มเพื่อลงทะเบียนอัตโนมัติ แยกประเภทงานอิสระต่อกลุ่ม พร้อมดูตัวอย่างและทดสอบส่งรายกลุ่ม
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
              {/* LINE Monthly Quota Bar */}
              {lineQuota && (
                <div className="bg-white dark:bg-gray-900 rounded-2xl border border-blue-200/70 dark:border-blue-900/50 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                        โควต้าข้อความ LINE ประจำเดือนนี้
                        {lineQuota.botName
                          ? ` · บอท ${lineQuota.botName}${lineQuota.basicId ? ` (${lineQuota.basicId})` : ""}`
                          : ""}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                        {lineQuota.limit != null
                          ? `ใช้ไปแล้ว ${lineQuota.used.toLocaleString()} / ${lineQuota.limit.toLocaleString()} ข้อความ (คงเหลือ ${Math.max(0, lineQuota.limit - lineQuota.used).toLocaleString()} ข้อความ · รวมทุกระบบที่ใช้บอทนี้)`
                          : `ใช้ไปแล้ว ${lineQuota.used.toLocaleString()} ข้อความในเดือนนี้ (แพ็กเกจไม่จำกัด)`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={loadQuota}
                      disabled={loadingQuota}
                      title="รีเฟรชยอดโควต้า LINE"
                      className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 shrink-0"
                    >
                      <RefreshCw className={cn("w-3.5 h-3.5", loadingQuota && "animate-spin")} />
                    </button>
                  </div>
                  {lineQuota.limit != null && lineQuota.limit > 0 && (
                    <div className="w-full h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                      <div
                        style={{
                          width: `${Math.min(100, Math.round((lineQuota.used / lineQuota.limit) * 100))}%`,
                        }}
                        className={cn(
                          "h-full rounded-full transition-all",
                          lineQuota.used / lineQuota.limit >= 0.9
                            ? "bg-rose-500"
                            : lineQuota.used / lineQuota.limit >= 0.75
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        )}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Master Toggle */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-gray-900 dark:text-white">เปิดใช้งานการส่งสรุปรายวันอัตโนมัติ</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    ส่งเข้ากลุ่มที่เปิดรับสรุป ({enabledGroupsCount}/{activeGroups.length} กลุ่ม) ตามเวลาไทย UTC+7
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1">
                    💡 พิมพ์ <code className="px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 font-bold">fm</code> (หรือ <code className="px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 font-bold">BD</code>) ในกลุ่ม LINE เพื่อเรียกดูสรุปฟรี 0 โควตาได้ตลอดเวลา (แม้ปิดส่งอัตโนมัติไว้)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, enabled: !s.enabled }))}
                  className={cn(
                    "px-4 py-1.5 rounded-full text-xs font-bold transition-all shrink-0",
                    settings.enabled
                      ? "bg-emerald-500 text-white"
                      : "bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                  )}
                >
                  {settings.enabled ? "เปิดใช้งาน" : "ปิดอยู่"}
                </button>
              </div>

              {/* Manage LINE Groups Card */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/50 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 flex items-center justify-center">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                        จัดการกลุ่ม LINE ปลายทาง ({groups.length})
                      </h3>
                      <p className="text-xs text-gray-400">
                        เปิด/ปิดการรับสรุป และเลือกประเภทงานที่ต้องการรับของแต่ละกลุ่ม
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadGroups(true)}
                    disabled={refreshingGroups}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 rounded-xl transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5", refreshingGroups && "animate-spin")} />
                    รีเฟรชชื่อกลุ่ม
                  </button>
                </div>

                {groupsError && (
                  <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                    โหลดข้อมูลกลุ่มไม่สำเร็จ: {groupsError}
                  </div>
                )}

                {groups.length === 0 ? (
                  <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-dashed border-gray-200 dark:border-gray-700 p-5 text-center space-y-2">
                    <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                      ยังไม่มีกลุ่ม LINE ที่ลงทะเบียนในระบบ
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      เชิญบอท Stoxy เข้ากลุ่ม LINE (หรือพิมพ์ข้อความในกลุ่มที่มีบอทอยู่แล้ว 1 ครั้ง โดยเปิด Use webhook ใน LINE Developers Console) หรือเพิ่ม Group ID ด้วยตนเองด้านล่างครับ
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {groups.map((group) => {
                      const isSelected = selectedGroupId === group.groupId;
                      const isSavingThis = savingGroupIds.has(group.groupId);
                      const isAllWorkTypes = !group.workTypesFilter || group.workTypesFilter.length === 0;

                      return (
                        <div
                          key={group.groupId}
                          onClick={() => group.isActive && setSelectedGroupId(group.groupId)}
                          className={cn(
                            "rounded-xl border p-4 space-y-3 transition-all",
                            !group.isActive
                              ? "bg-gray-50/70 dark:bg-gray-800/30 border-gray-200 dark:border-gray-800 opacity-70"
                              : isSelected
                              ? "bg-blue-50/40 dark:bg-blue-950/20 border-[#1D4ED8] ring-1 ring-[#1D4ED8]/30 cursor-pointer"
                              : "bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 hover:border-blue-300 cursor-pointer"
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                  {group.groupName}
                                </p>
                                <span
                                  className={cn(
                                    "text-[10px] font-bold px-2 py-0.5 rounded-full",
                                    group.isActive
                                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                      : "bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-400"
                                  )}
                                >
                                  {group.isActive ? "บอทอยู่ในกลุ่ม" : "ออกจากกลุ่มแล้ว"}
                                </span>
                                {isSelected && group.isActive && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-[#1D4ED8] dark:bg-blue-900/50 dark:text-blue-300">
                                    กำลังดูตัวอย่าง
                                  </span>
                                )}
                                {isSavingThis && <Loader2 className="w-3 h-3 animate-spin text-gray-400" />}
                              </div>
                              <p className="text-[11px] font-mono text-gray-400 mt-0.5">
                                ID: {group.groupId.slice(0, 10)}...{group.groupId.slice(-6)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                              {!group.isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteInactiveGroup(group.groupId, group.groupName)}
                                  className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                                  title="ลบรายการกลุ่มที่ออกแล้ว"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={!group.isActive}
                                onClick={() => patchGroup(group.groupId, { isEnabled: !group.isEnabled })}
                                className={cn(
                                  "px-3 py-1 rounded-full text-xs font-bold transition-all disabled:opacity-40",
                                  group.isEnabled && group.isActive
                                    ? "bg-emerald-500 text-white"
                                    : "bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
                                )}
                              >
                                {group.isEnabled && group.isActive ? "เปิดรับสรุป" : "ปิดรับสรุป"}
                              </button>
                            </div>
                          </div>

                          {group.isActive && (
                            <div onClick={(e) => e.stopPropagation()} className="space-y-3">
                              <div>
                                <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                                  ช่วงเวลาที่รับสรุปของกลุ่มนี้:
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                  {(
                                    [
                                      { value: "both", label: "ทั้งเช้าและเย็น" },
                                      { value: "morning", label: "☀️ เฉพาะรอบเช้า" },
                                      { value: "evening", label: "🌆 เฉพาะรอบเย็น" },
                                    ] as const
                                  ).map((opt) => {
                                    const currentMode = group.receiveMode || "both";
                                    const active = currentMode === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => patchGroup(group.groupId, { receiveMode: opt.value })}
                                        className={cn(
                                          "px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                                          active
                                            ? "bg-emerald-600 text-white border-emerald-600"
                                            : "bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700"
                                        )}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div>
                              <p className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                                ประเภทงานที่จะส่งเข้ากลุ่มนี้:
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => patchGroup(group.groupId, { workTypesFilter: [] })}
                                  className={cn(
                                    "px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                                    isAllWorkTypes
                                      ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                                      : "bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700"
                                  )}
                                >
                                  ทุกประเภทงาน
                                </button>
                                {inventoryWorkTypes.map((wt) => {
                                  const active = group.workTypesFilter?.includes(wt);
                                  return (
                                    <button
                                      key={wt}
                                      type="button"
                                      onClick={() => toggleGroupWorkType(group, wt)}
                                      className={cn(
                                        "px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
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
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Manual Add Group ID fallback */}
                <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row gap-2">
                  <input
                    value={manualGroupId}
                    onChange={(e) => setManualGroupId(e.target.value)}
                    placeholder="เพิ่มด้วย Group ID เอง (เช่น C1234abcd...)"
                    className="input-field font-mono text-xs flex-1"
                  />
                  <button
                    type="button"
                    onClick={handleAddManualGroup}
                    disabled={addingManualGroup || !manualGroupId.trim()}
                    className="px-3.5 py-2 text-xs font-bold bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 text-white rounded-xl transition-colors disabled:opacity-40 shrink-0"
                  >
                    {addingManualGroup ? "กำลังเพิ่ม..." : "+ เพิ่มกลุ่ม"}
                  </button>
                </div>
              </div>

              {/* Webhook Forwarder Card (Shared LINE Bot across apps e.g. BD Report) */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-indigo-200/70 dark:border-indigo-900/50 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                      <ExternalLink className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                        ส่งต่อ Webhook ไปยังระบบอื่น (เช่น BD Report)
                      </h3>
                      <p className="text-xs text-gray-400">
                        ใช้บอทตัวเดียวร่วมกันหลายเว็บ เมื่อบอทเข้ากลุ่มใหม่ ชื่อกลุ่มจะขึ้นทั้ง 2 ระบบอัตโนมัติ
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        webhookForwardEnabled: !(s.webhookForwardEnabled ?? true),
                      }))
                    }
                    className={cn(
                      "px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0",
                      (settings.webhookForwardEnabled ?? true)
                        ? "bg-indigo-600 text-white"
                        : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                    )}
                  >
                    {(settings.webhookForwardEnabled ?? true) ? "เปิดส่งต่อ" : "ปิดอยู่"}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={newForwardUrl}
                    onChange={(e) => setNewForwardUrl(e.target.value)}
                    placeholder="https://<โดเมน-bdreport>/api/line-webhook"
                    className="input-field font-mono text-xs flex-1"
                  />
                  <button
                    type="button"
                    disabled={!newForwardUrl.trim()}
                    onClick={() => {
                      const u = newForwardUrl.trim();
                      if (!u.startsWith("https://")) {
                        toast.error("URL ต้องขึ้นต้นด้วย https://");
                        return;
                      }
                      if (
                        typeof window !== "undefined" &&
                        u.replace(/\/$/, "") === `${window.location.origin}/api/line-webhook`
                      ) {
                        toast.error("ห้ามใส่ URL Webhook ของ Stoxy เองครับ");
                        return;
                      }
                      setSettings((s) => {
                        const prev = s.webhookForwardUrls ?? [];
                        if (prev.includes(u)) return s;
                        return { ...s, webhookForwardUrls: [...prev, u] };
                      });
                      setNewForwardUrl("");
                      toast.info("เพิ่ม URL แล้ว อย่าลืมกด 'บันทึกการตั้งค่า' ด้านล่างนะครับ");
                    }}
                    className="px-3.5 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl transition-colors disabled:opacity-40 shrink-0"
                  >
                    + เพิ่ม URL
                  </button>
                </div>

                {(settings.webhookForwardUrls?.length ?? 0) > 0 && (
                  <div className="space-y-2">
                    {(settings.webhookForwardUrls ?? []).map((u) => (
                      <div
                        key={u}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-gray-800/60 border border-slate-200 dark:border-gray-700 px-3 py-2"
                      >
                        <span className="font-mono text-xs text-slate-700 dark:text-gray-200 truncate">
                          {u}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={pingingUrl === u}
                            onClick={async () => {
                              setPingingUrl(u);
                              try {
                                const headers = await getAuthHeaders();
                                const res = await fetch("/api/settings/line-quota", {
                                  method: "POST",
                                  headers,
                                  body: JSON.stringify({ targetUrl: u }),
                                });
                                const data = await res.json();
                                if (data?.ok) {
                                  toast.success(`เชื่อมต่อสำเร็จ (HTTP ${data.status})`);
                                } else {
                                  toast.error(data?.error || "ทดสอบเชื่อมต่อไม่สำเร็จ");
                                }
                              } catch {
                                toast.error("ไม่สามารถทดสอบเชื่อมต่อได้");
                              } finally {
                                setPingingUrl(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-700 hover:bg-indigo-50 text-indigo-700 dark:text-indigo-300 disabled:opacity-50"
                          >
                            {pingingUrl === u ? "กำลังทดสอบ..." : "ทดสอบ Ping"}
                          </button>
                          <button
                            type="button"
                            aria-label={`ลบ ${u}`}
                            onClick={() =>
                              setSettings((s) => ({
                                ...s,
                                webhookForwardUrls: (s.webhookForwardUrls ?? []).filter((x) => x !== u),
                              }))
                            }
                            className="p-1 text-gray-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Schedule Days & Special Holidays Card */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                        วันส่งแจ้งเตือน & วันหยุดพิเศษ
                      </h3>
                      <p className="text-xs text-gray-400">
                        เลือกวันประจำสัปดาห์ที่ต้องการส่ง และกำหนดวันที่ต้องการงดส่งชั่วคราว
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          activeDays: [1, 5],
                          morningDays: [1],
                          eveningDays: [5],
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                    >
                      เช้า จ. / เย็น ศ.
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          activeDays: [1, 2, 3, 4, 5],
                          morningDays: [1, 2, 3, 4, 5],
                          eveningDays: [1, 2, 3, 4, 5],
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300"
                    >
                      จ.–ศ.
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          activeDays: [0, 1, 2, 3, 4, 5, 6],
                          morningDays: [0, 1, 2, 3, 4, 5, 6],
                          eveningDays: [0, 1, 2, 3, 4, 5, 6],
                        }))
                      }
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300"
                    >
                      ทุกวัน
                    </button>
                  </div>
                </div>

                {/* Weekday Toggles */}
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const currentDays = settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                    const active = currentDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        title={day.label}
                        onClick={() =>
                          setSettings((s) => {
                            const prev = s.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                            const next = prev.includes(day.value)
                              ? prev.filter((d) => d !== day.value)
                              : [...prev, day.value];
                            return { ...s, activeDays: next };
                          })
                        }
                        className={cn(
                          "py-2 rounded-xl text-xs font-bold border transition-all text-center",
                          active
                            ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                            : "bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700"
                        )}
                      >
                        {day.short}
                      </button>
                    );
                  })}
                </div>

                {/* Auto Thai Public Holidays + Upcoming Preview with 1-click Bypass */}
                <div className="pt-3 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-gray-800 dark:text-gray-100">
                        งดส่งวันหยุดนักขัตฤกษ์ไทยอัตโนมัติ
                      </p>
                      <p className="text-[11px] text-gray-400">
                        อ้างอิงปฏิทินวันหยุดประเทศไทย (Google Calendar) ไม่แสดงรกทั้งปี
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((s) => ({
                          ...s,
                          skipThaiHolidays: !(s.skipThaiHolidays ?? true),
                        }))
                      }
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-bold transition-all shrink-0",
                        (settings.skipThaiHolidays ?? true)
                          ? "bg-emerald-600 text-white"
                          : "bg-gray-200 dark:bg-gray-700 text-gray-500"
                      )}
                    >
                      {(settings.skipThaiHolidays ?? true) ? "เปิด" : "ปิด"}
                    </button>
                  </div>

                  {(settings.skipThaiHolidays ?? true) && upcomingHolidays.length > 0 && (
                    <div className="rounded-xl bg-slate-50 dark:bg-gray-800/60 border border-slate-200/80 dark:border-gray-700 p-2.5 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-gray-400">
                        วันหยุดนักขัตฤกษ์ถัดไป ({upcomingHolidays.length} วันใกล้สุด)
                      </p>
                      {upcomingHolidays.map((h) => {
                        const d = new Date(`${h.date}T00:00:00`);
                        const label = isNaN(d.getTime())
                          ? h.date
                          : d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
                        const isBypassed = (settings.bypassDates ?? []).includes(h.date);
                        return (
                          <div
                            key={h.date}
                            className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-gray-900 rounded-lg px-2.5 py-1.5 border border-slate-200/70 dark:border-gray-700"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-bold text-slate-800 dark:text-gray-100">{label}</span>
                              <span className="text-slate-500 dark:text-gray-400 ml-1.5">{h.name}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSettings((s) => {
                                  const prev = s.bypassDates ?? [];
                                  const next = prev.includes(h.date)
                                    ? prev.filter((x) => x !== h.date)
                                    : [...prev, h.date].sort();
                                  return { ...s, bypassDates: next };
                                })
                              }
                              className={cn(
                                "shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-all",
                                isBypassed
                                  ? "bg-blue-600 text-white border-blue-600"
                                  : "bg-slate-100 dark:bg-gray-800 text-slate-600 dark:text-gray-300 border-slate-200 dark:border-gray-700 hover:bg-blue-50"
                              )}
                            >
                              {isBypassed ? "✓ Bypass (ส่งปกติ)" : "ส่งตามปกติ"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Special Holidays & Manual Bypass Dates */}
                <div className="pt-3 border-t border-gray-100 dark:border-gray-800 space-y-2.5">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">
                    กำหนดวันหยุดพิเศษ / วันทำงานชดเชย (Bypass) เอง
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="date"
                      value={newHolidayDate}
                      onChange={(e) => setNewHolidayDate(e.target.value)}
                      className="input-field text-xs flex-1"
                    />
                    <button
                      type="button"
                      disabled={!newHolidayDate}
                      onClick={() => {
                        if (!newHolidayDate) return;
                        setSettings((s) => {
                          const prev = s.holidayDates ?? [];
                          return {
                            ...s,
                            holidayDates: prev.includes(newHolidayDate)
                              ? prev
                              : [...prev, newHolidayDate].sort(),
                            bypassDates: (s.bypassDates ?? []).filter((x) => x !== newHolidayDate),
                          };
                        });
                        setNewHolidayDate("");
                      }}
                      className="px-3 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-xl transition-colors disabled:opacity-40 shrink-0"
                    >
                      + งดส่งวันนี้
                    </button>
                    <button
                      type="button"
                      disabled={!newHolidayDate}
                      onClick={() => {
                        if (!newHolidayDate) return;
                        setSettings((s) => {
                          const prev = s.bypassDates ?? [];
                          return {
                            ...s,
                            bypassDates: prev.includes(newHolidayDate)
                              ? prev
                              : [...prev, newHolidayDate].sort(),
                            holidayDates: (s.holidayDates ?? []).filter((x) => x !== newHolidayDate),
                          };
                        });
                        setNewHolidayDate("");
                      }}
                      className="px-3 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors disabled:opacity-40 shrink-0"
                    >
                      + ส่งวันนี้ (Bypass)
                    </button>
                  </div>

                  {(() => {
                    const todayIso = new Intl.DateTimeFormat("en-CA", {
                      timeZone: "Asia/Bangkok",
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                    }).format(new Date());
                    const activeHolidays = (settings.holidayDates ?? []).filter((d) => d >= todayIso);
                    const activeBypass = (settings.bypassDates ?? []).filter((d) => d >= todayIso);
                    if (activeHolidays.length === 0 && activeBypass.length === 0) return null;

                    const formatShortThai = (dateStr: string) => {
                      const d = new Date(`${dateStr}T00:00:00`);
                      return isNaN(d.getTime())
                        ? dateStr
                        : d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
                    };

                    return (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {activeHolidays.map((dateStr) => (
                          <span
                            key={`h-${dateStr}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-semibold"
                          >
                            งดส่ง: {formatShortThai(dateStr)}
                            <button
                              type="button"
                              aria-label={`ลบวันหยุด ${dateStr}`}
                              onClick={() =>
                                setSettings((s) => ({
                                  ...s,
                                  holidayDates: (s.holidayDates ?? []).filter((x) => x !== dateStr),
                                }))
                              }
                              className="hover:text-rose-900 dark:hover:text-rose-100"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                        {activeBypass.map((dateStr) => (
                          <span
                            key={`b-${dateStr}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-semibold"
                          >
                            Bypass: {formatShortThai(dateStr)}
                            <button
                              type="button"
                              aria-label={`ลบวัน Bypass ${dateStr}`}
                              onClick={() =>
                                setSettings((s) => ({
                                  ...s,
                                  bypassDates: (s.bypassDates ?? []).filter((x) => x !== dateStr),
                                }))
                              }
                              className="hover:text-blue-900 dark:hover:text-blue-100"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                </div>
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
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
                    วันส่งรอบเช้า (เลือกแยกจากรอบเย็นได้)
                  </label>
                  <div className="grid grid-cols-7 gap-1.5">
                    {WEEKDAY_OPTIONS.map((day) => {
                      const currentDays =
                        settings.morningDays ?? settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                      const active = currentDays.includes(day.value);
                      return (
                        <button
                          key={`m-${day.value}`}
                          type="button"
                          title={day.label}
                          onClick={() =>
                            setSettings((s) => {
                              const prev =
                                s.morningDays ?? s.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                              const next = prev.includes(day.value)
                                ? prev.filter((d) => d !== day.value)
                                : [...prev, day.value];
                              return { ...s, morningDays: next };
                            })
                          }
                          className={cn(
                            "py-1.5 rounded-xl text-xs font-bold border transition-all text-center",
                            active
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700"
                          )}
                        >
                          {day.short}
                        </button>
                      );
                    })}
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
                    วันส่งรอบเย็น (เลือกแยกจากรอบเช้าได้)
                  </label>
                  <div className="grid grid-cols-7 gap-1.5">
                    {WEEKDAY_OPTIONS.map((day) => {
                      const currentDays =
                        settings.eveningDays ?? settings.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                      const active = currentDays.includes(day.value);
                      return (
                        <button
                          key={`e-${day.value}`}
                          type="button"
                          title={day.label}
                          onClick={() =>
                            setSettings((s) => {
                              const prev =
                                s.eveningDays ?? s.activeDays ?? [0, 1, 2, 3, 4, 5, 6];
                              const next = prev.includes(day.value)
                                ? prev.filter((d) => d !== day.value)
                                : [...prev, day.value];
                              return { ...s, eveningDays: next };
                            })
                          }
                          className={cn(
                            "py-1.5 rounded-xl text-xs font-bold border transition-all text-center",
                            active
                              ? "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                              : "bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-700"
                          )}
                        >
                          {day.short}
                        </button>
                      );
                    })}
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
              </div>

              {/* Content & Action Button */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 space-y-4">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">เนื้อหา & ปุ่มกดดูรายละเอียด</h3>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-gray-800 dark:text-gray-200">แสดงสรุปแยกตามประเภทงาน</p>
                    <p className="text-[11px] text-gray-400">แยกยอดตามประเภทงานในกล่องสรุปของ Bubble</p>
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

            {/* Right: Live LINE Bubble Preview & Per-Group Test */}
            <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-3">
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4 space-y-3.5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-[#1D4ED8]" /> ตัวอย่างข้อความ & ทดสอบส่ง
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

                {/* Target Group Selector for Preview & Test */}
                <div className="space-y-2 bg-gray-50 dark:bg-gray-800/60 p-3 rounded-xl border border-gray-100 dark:border-gray-700">
                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300">
                    เลือกกลุ่มเป้าหมายสำหรับดูตัวอย่าง / ทดสอบส่ง:
                  </label>
                  <select
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    disabled={activeGroups.length === 0}
                    className="input-field text-xs"
                  >
                    {activeGroups.length === 0 ? (
                      <option value="">— ยังไม่มีกลุ่มที่บอทอยู่ —</option>
                    ) : (
                      activeGroups.map((g) => (
                        <option key={g.groupId} value={g.groupId}>
                          {g.groupName} ({g.workTypesFilter?.length ? g.workTypesFilter.join(", ") : "ทุกประเภทงาน"})
                        </option>
                      ))
                    )}
                  </select>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleTestSend("morning")}
                      disabled={testingMode !== null || !selectedGroup}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl transition-colors disabled:opacity-40"
                    >
                      {testingMode === "morning" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      ส่งทดสอบเช้า
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTestSend("evening")}
                      disabled={testingMode !== null || !selectedGroup}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl transition-colors disabled:opacity-40"
                    >
                      {testingMode === "evening" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      ส่งทดสอบเย็น
                    </button>
                  </div>
                </div>

                {/* LINE Chat Canvas */}
                <div className="rounded-2xl bg-[#8CABD9] dark:bg-slate-800 p-3.5 space-y-2">
                  {/* Bot Sender Row */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src="/icons/icon-192.png"
                        alt="Stoxy"
                        className="w-7 h-7 rounded-full border border-white/60 bg-white object-cover shrink-0"
                      />
                      <span className="text-xs font-semibold text-white drop-shadow-xs truncate">
                        Stoxy &rarr; {selectedGroup?.groupName || "กลุ่มตัวอย่าง"}
                      </span>
                    </div>
                    <span className="text-[11px] text-white/90 shrink-0">
                      {previewMode === "morning" ? settings.morningTime : settings.eveningTime} น.
                    </span>
                  </div>

                  {/* Flex Bubble / Carousel */}
                  {(() => {
                    const renderOrderCard = (w: (typeof fmWorkOrders)[number]) => {
                      const stMeta = FM_STATUS_OPTIONS.find((s) => s.value === w.status) || FM_STATUS_OPTIONS[0];
                      const rep = String(w.repDocNumber || "").trim();
                      const reason = String(w.waitingPartsReason || "").trim();
                      const waitingLabel =
                        w.status === "waiting_parts"
                          ? rep || (reason.length > 18 ? `${reason.slice(0, 18)}…` : reason)
                          : "";
                      return (
                        <div
                          key={w.id}
                          className="border border-slate-200 rounded-lg px-2.5 py-1.5 space-y-0.5 bg-[#F8FAFC]"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-bold text-[#1D4ED8] truncate">
                              FM-{w.workOrderNumber}
                              {selectedGroup?.workTypesFilter?.length === 1 ? "" : ` · ${teamToWorkType(w.workType)}`}
                            </span>
                            <span
                              style={{ backgroundColor: stMeta.bgHex, color: stMeta.textHex }}
                              className="text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 max-w-[48%] truncate"
                            >
                              {waitingLabel || stMeta.shortLabel}
                            </span>
                          </div>
                          <p className="text-[11px] font-bold text-slate-900 line-clamp-1">{w.title}</p>
                          <p className="text-[10px] text-slate-500 truncate">
                            📍 {w.location || "-"} · {formatDate(w.requestDate)}
                          </p>
                          {w.status === "rejected" && w.rejectedReason?.trim() && (
                            <p className="text-[10px] font-semibold text-[#BE123C] line-clamp-2">
                              ↩️ เหตุผล: {w.rejectedReason.trim()}
                            </p>
                          )}
                        </div>
                      );
                    };

                    const renderFooterButton = () =>
                      settings.showActionButton ? (
                        <div className="bg-[#F8FAFC] px-3.5 py-2.5 border-t border-slate-100">
                          <div className="w-full py-2 bg-[#1D4ED8] text-white text-xs font-bold rounded-lg text-center">
                            {settings.buttonLabel || "ดูรายละเอียดใบงาน FM"}
                          </div>
                        </div>
                      ) : null;

                    const isCarousel = previewData.activeSections.length >= 2;
                    const firstSection = previewData.activeSections[0];

                    if (!isCarousel) {
                      return (
                        <div className="rounded-2xl overflow-hidden shadow-md bg-white text-gray-900 border border-blue-900/10">
                          {/* Header */}
                          <div className="bg-[#1D4ED8] px-4 py-3.5 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-block bg-[#FBBF24] text-[#0F172A] text-[10px] font-extrabold px-2 py-0.5 rounded">
                                {previewMode === "morning" ? "☀️ STOXY MORNING" : "🌆 STOXY EVENING"}
                              </span>
                              <span className="text-[11px] text-blue-100">
                                {new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}
                              </span>
                            </div>
                            <p className="text-sm font-bold text-white leading-snug pt-0.5">
                              {(previewMode === "morning" ? settings.morningTitle : settings.eveningTitle) || "สรุปใบงาน FM"}
                            </p>
                            <p className="text-[11px] text-blue-200">{previewData.filterSubtitle}</p>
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
                                {previewData.displayOrders.map(renderOrderCard)}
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

                          {renderFooterButton()}
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-blue-100/90 px-1">
                          <span>เลื่อนซ้าย-ขวาเพื่อดูแยกตามสถานะ</span>
                          <span className="font-semibold bg-white/15 px-2 py-0.5 rounded-full">
                            {previewData.activeSections.length} การ์ด
                          </span>
                        </div>
                        <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory">
                          {/* Card 1: Overview + First Active Status */}
                          <div className="min-w-[82%] w-[82%] shrink-0 snap-start rounded-2xl overflow-hidden shadow-md bg-white text-gray-900 border border-blue-900/10 flex flex-col">
                            <div className="bg-[#1D4ED8] px-4 py-3.5 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-block bg-[#FBBF24] text-[#0F172A] text-[10px] font-extrabold px-2 py-0.5 rounded">
                                  {previewMode === "morning" ? "☀️ STOXY MORNING" : "🌆 STOXY EVENING"}
                                </span>
                                <span className="text-[11px] text-blue-100">
                                  {new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}
                                </span>
                              </div>
                              <p className="text-sm font-bold text-white leading-snug pt-0.5">
                                {(previewMode === "morning" ? settings.morningTitle : settings.eveningTitle) || "สรุปใบงาน FM"}
                              </p>
                              <p className="text-[11px] text-blue-200">{previewData.filterSubtitle}</p>
                            </div>

                            <div className="p-3.5 space-y-3 bg-white flex-1">
                              <div className="grid grid-cols-3 gap-1.5">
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

                              <div className="space-y-1.5">
                                <p className="text-[11px] font-bold text-slate-700">
                                  {firstSection.stMeta.label} ({firstSection.orders.length} ใบงาน)
                                </p>
                                {firstSection.displayOrders.map(renderOrderCard)}
                                {firstSection.orders.length > firstSection.displayOrders.length && (
                                  <p className="text-[10px] text-slate-400 text-center pt-0.5">
                                    ...และอีก {firstSection.orders.length - firstSection.displayOrders.length} ใบงาน
                                  </p>
                                )}
                              </div>

                              {settings.customFooterNote.trim() && (
                                <p className="text-[11px] text-slate-600 pt-1">{settings.customFooterNote.trim()}</p>
                              )}
                            </div>

                            {renderFooterButton()}
                          </div>

                          {/* Card 2+: Remaining Active Statuses */}
                          {previewData.activeSections.slice(1).map((sec, idx) => (
                            <div
                              key={sec.stMeta.value}
                              className="min-w-[82%] w-[82%] shrink-0 snap-start rounded-2xl overflow-hidden shadow-md bg-white text-gray-900 border border-blue-900/10 flex flex-col"
                            >
                              <div
                                style={{ backgroundColor: sec.stMeta.textHex }}
                                className="px-4 py-3.5 space-y-1"
                              >
                                <span className="text-[10px] font-semibold text-white/80">
                                  หน้าที่ {idx + 2}/{previewData.activeSections.length}
                                </span>
                                <p className="text-sm font-bold text-white leading-snug">
                                  {sec.stMeta.label} ({sec.orders.length} ใบงาน)
                                </p>
                                <p className="text-[11px] text-white/85">{previewData.filterSubtitle}</p>
                              </div>

                              <div className="p-3.5 space-y-1.5 bg-white flex-1">
                                {sec.displayOrders.map(renderOrderCard)}
                                {sec.orders.length > sec.displayOrders.length && (
                                  <p className="text-[10px] text-slate-400 text-center pt-0.5">
                                    ...และอีก {sec.orders.length - sec.displayOrders.length} ใบงาน
                                  </p>
                                )}
                              </div>

                              {renderFooterButton()}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
