"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { getFMWorkOrders } from "@/services/fm.service";
import { useWorkTypes } from "@/hooks/useWorkTypes";
import { teamToWorkType } from "@/types";
import { toDate, cn } from "@/lib/utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  TrendingUp,
  Wrench,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Package,
  Users,
} from "lucide-react";

const THAI_MONTHS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

function formatDurationHours(hours: number): string {
  if (!isFinite(hours) || hours <= 0) return "-";
  if (hours < 24) return `${hours.toFixed(1)} ชม.`;
  const days = Math.floor(hours / 24);
  const remHours = Math.round(hours % 24);
  return remHours > 0 ? `${days} วัน ${remHours} ชม.` : `${days} วัน`;
}

export default function KpiPage() {
  const { stoxyUser } = useAuth();
  const isAdmin =
    stoxyUser?.role === "admin" ||
    stoxyUser?.role === "manager" ||
    stoxyUser?.role === "supervisor";

  const { inventoryWorkTypes } = useWorkTypes();
  const { data: workOrders = [], isLoading } = useQuery({
    queryKey: ["fm_workorders", "kpi"],
    queryFn: getFMWorkOrders,
    staleTime: 1000 * 60 * 2,
  });

  const now = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number | "all">(now.getMonth() + 1);
  const [selectedWorkType, setSelectedWorkType] = useState<string>("all");

  const availableYears = useMemo(() => {
    const years = new Set<number>([now.getFullYear(), now.getFullYear() - 1]);
    for (const w of workOrders) {
      const d = toDate(w.createdAt || w.requestDate);
      if (d) years.add(d.getFullYear());
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [workOrders, now]);

  const kpi = useMemo(() => {
    const baseOrders =
      selectedWorkType === "all"
        ? workOrders
        : workOrders.filter((w) => teamToWorkType(w.workType) === selectedWorkType);

    const inPeriod = (ts: any) => {
      const d = toDate(ts);
      if (!d) return false;
      if (d.getFullYear() !== selectedYear) return false;
      if (selectedMonth !== "all" && d.getMonth() + 1 !== selectedMonth) return false;
      return true;
    };

    const incomingInPeriod = baseOrders.filter((w) => inPeriod(w.createdAt || w.requestDate));
    const completedInPeriod = baseOrders.filter(
      (w) =>
        w.status === "completed" &&
        inPeriod((w as any).completedAt || w.approvedAt || w.updatedAt || w.createdAt)
    );

    const closeRate =
      incomingInPeriod.length > 0
        ? Math.min(100, Math.round((completedInPeriod.length / incomingInPeriod.length) * 100))
        : completedInPeriod.length > 0
        ? 100
        : 0;

    // MTTR (Mean Time To Resolution) in hours
    const durationsHours: number[] = [];
    for (const w of completedInPeriod) {
      const start = toDate(w.createdAt || w.requestDate);
      const end = toDate((w as any).completedAt || w.approvedAt || w.updatedAt);
      if (start && end && end.getTime() >= start.getTime()) {
        durationsHours.push((end.getTime() - start.getTime()) / (1000 * 60 * 60));
      }
    }
    const avgMttrHours =
      durationsHours.length > 0
        ? durationsHours.reduce((a, b) => a + b, 0) / durationsHours.length
        : 0;

    // Active backlog & Aging (> 7 days)
    const activeBacklog = baseOrders.filter(
      (w) =>
        w.status === "pending" ||
        w.status === "waiting_parts" ||
        w.status === "pending_review" ||
        w.status === "rejected"
    );
    const nowMs = Date.now();
    const agingOver7 = activeBacklog.filter((w) => {
      const d = toDate(w.createdAt || w.requestDate);
      return d && (nowMs - d.getTime()) / 86400000 >= 7;
    });

    // Work type breakdown chart
    const wtList = Array.from(
      new Set([
        ...inventoryWorkTypes,
        ...baseOrders.map((w) => teamToWorkType(w.workType)),
      ])
    );
    const workTypeChart = wtList.map((wt) => ({
      name: wt.replace(/^งาน/, ""),
      fullName: wt,
      เข้าใหม่: incomingInPeriod.filter((w) => teamToWorkType(w.workType) === wt).length,
      ปิดงาน: completedInPeriod.filter((w) => teamToWorkType(w.workType) === wt).length,
    }));

    // Monthly chart (for selectedYear)
    const monthlyChart = THAI_MONTHS.map((mLabel, idx) => {
      const mNum = idx + 1;
      const mIn = baseOrders.filter((w) => {
        const d = toDate(w.createdAt || w.requestDate);
        return d && d.getFullYear() === selectedYear && d.getMonth() + 1 === mNum;
      }).length;
      const mOut = baseOrders.filter((w) => {
        if (w.status !== "completed") return false;
        const d = toDate((w as any).completedAt || w.approvedAt || w.updatedAt);
        return d && d.getFullYear() === selectedYear && d.getMonth() + 1 === mNum;
      }).length;
      return { name: mLabel, เข้าใหม่: mIn, ปิดงาน: mOut };
    });

    // Technician performance table
    const techMap = new Map<
      string,
      { name: string; completed: number; active: number; totalHours: number; durationCount: number }
    >();
    const ensureTech = (name: string) => {
      if (!techMap.has(name)) {
        techMap.set(name, { name, completed: 0, active: 0, totalHours: 0, durationCount: 0 });
      }
      return techMap.get(name)!;
    };

    for (const w of completedInPeriod) {
      const tName = (w.assignedTechnicianName || w.submittedByName || "ไม่ระบุช่าง").trim();
      const row = ensureTech(tName);
      row.completed += 1;
      const start = toDate(w.createdAt || w.requestDate);
      const end = toDate((w as any).completedAt || w.approvedAt || w.updatedAt);
      if (start && end && end.getTime() >= start.getTime()) {
        row.totalHours += (end.getTime() - start.getTime()) / (1000 * 60 * 60);
        row.durationCount += 1;
      }
    }
    for (const w of activeBacklog) {
      const tName = (w.assignedTechnicianName || "ยังไม่ระบุช่าง").trim();
      const row = ensureTech(tName);
      row.active += 1;
    }

    const techRows = Array.from(techMap.values()).sort(
      (a, b) => b.completed - a.completed || b.active - a.active
    );

    // Top 10 parts used in completed orders in period
    const partMap = new Map<
      string,
      { code: string; name: string; unit: string; totalQty: number; orderCount: number }
    >();
    for (const w of completedInPeriod) {
      if (!w.items || w.items.length === 0) continue;
      for (const item of w.items) {
        const key = item.itemCode || item.itemId || item.itemName;
        if (!partMap.has(key)) {
          partMap.set(key, {
            code: item.itemCode || "-",
            name: item.itemName,
            unit: item.unit || "ชิ้น",
            totalQty: 0,
            orderCount: 0,
          });
        }
        const p = partMap.get(key)!;
        p.totalQty += item.quantity || 0;
        p.orderCount += 1;
      }
    }
    const topParts = Array.from(partMap.values())
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 10);

    return {
      incomingCount: incomingInPeriod.length,
      completedCount: completedInPeriod.length,
      closeRate,
      avgMttrHours,
      activeCount: activeBacklog.length,
      agingOver7Count: agingOver7.length,
      workTypeChart,
      monthlyChart,
      techRows,
      topParts,
    };
  }, [workOrders, selectedYear, selectedMonth, selectedWorkType, inventoryWorkTypes]);

  if (!isAdmin) {
    return (
      <AppShell title="KPI สรุปผล">
        <div className="text-center py-24 text-gray-400">เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</div>
      </AppShell>
    );
  }

  return (
    <AppShell title="KPI สรุปผลซ่อมบำรุง">
      <div className="space-y-6 pb-16">
        {/* Header + Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#1D4ED8]" />
              KPI สรุปผลงานซ่อมบำรุง (FM)
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              ติดตามอัตราการปิดงาน เวลาแก้ไขเฉลี่ย (MTTR) ผลงานช่าง และอะไหล่ที่ใช้บ่อย
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) =>
                setSelectedMonth(e.target.value === "all" ? "all" : Number(e.target.value))
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100"
            >
              <option value="all">ทั้งปี</option>
              {THAI_MONTHS.map((m, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  เดือน {m}
                </option>
              ))}
            </select>

            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  พ.ศ. {y + 543}
                </option>
              ))}
            </select>

            <select
              value={selectedWorkType}
              onChange={(e) => setSelectedWorkType(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100"
            >
              <option value="all">ทุกประเภทงาน</option>
              {inventoryWorkTypes.map((wt) => (
                <option key={wt} value={wt}>
                  {wt}
                </option>
              ))}
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-gray-100 dark:bg-gray-800 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>ใบงานเข้าใหม่</span>
                  <Wrench className="w-4 h-4 text-[#1D4ED8]" />
                </div>
                <p className="text-2xl font-black text-gray-900 dark:text-white">
                  {kpi.incomingCount}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5">ใบงานในช่วงที่เลือก</p>
              </div>

              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>ปิดงานสำเร็จ</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  {kpi.completedCount}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  อัตราปิดงาน <strong>{kpi.closeRate}%</strong>
                </p>
              </div>

              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>เวลาปิดงานเฉลี่ย (MTTR)</span>
                  <Clock className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-xl sm:text-2xl font-black text-gray-900 dark:text-white">
                  {formatDurationHours(kpi.avgMttrHours)}
                </p>
                <p className="text-[11px] text-gray-400 mt-0.5">เฉลี่ยจากใบงานที่ปิดแล้ว</p>
              </div>

              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-4">
                <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
                  <span>งานค้างสะสมปัจจุบัน</span>
                  <AlertTriangle
                    className={cn(
                      "w-4 h-4",
                      kpi.agingOver7Count > 0 ? "text-rose-500" : "text-gray-400"
                    )}
                  />
                </div>
                <p className="text-2xl font-black text-gray-900 dark:text-white">
                  {kpi.activeCount}
                </p>
                <p className="text-[11px] mt-0.5">
                  {kpi.agingOver7Count > 0 ? (
                    <span className="text-rose-600 font-semibold">
                      ค้างเกิน 7 วัน: {kpi.agingOver7Count} งาน
                    </span>
                  ) : (
                    <span className="text-emerald-600">ไม่มีงานค้างเกิน 7 วัน</span>
                  )}
                </p>
              </div>
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-4">
                  เข้าใหม่ vs ปิดงานสำเร็จ (แยกตามประเภทงาน)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={kpi.workTypeChart}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="เข้าใหม่" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="ปิดงาน" fill="#10B981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-4">
                  แนวโน้มรายเดือน (พ.ศ. {selectedYear + 543})
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={kpi.monthlyChart}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="เข้าใหม่" fill="#60A5FA" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="ปิดงาน" fill="#10B981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Technician Performance & Top Parts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Technician Table */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-3">
                  <Users className="w-4 h-4 text-[#1D4ED8]" />
                  สรุปผลงานตามผู้ดำเนินการ
                </h3>
                {kpi.techRows.length === 0 ? (
                  <p className="text-xs text-gray-400 py-8 text-center">ยังไม่มีข้อมูลผู้ดำเนินการในช่วงนี้</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-100 dark:border-gray-800 text-gray-500">
                          <th className="text-left py-2 font-semibold">ผู้ดำเนินการ</th>
                          <th className="text-right py-2 font-semibold">ปิดงาน</th>
                          <th className="text-right py-2 font-semibold">งานค้าง</th>
                          <th className="text-right py-2 font-semibold">เวลาเฉลี่ย</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60">
                        {kpi.techRows.map((t) => (
                          <tr key={t.name}>
                            <td className="py-2 font-medium text-gray-900 dark:text-white">{t.name}</td>
                            <td className="py-2 text-right font-bold text-emerald-600">{t.completed}</td>
                            <td className="py-2 text-right font-semibold text-amber-600">{t.active}</td>
                            <td className="py-2 text-right text-gray-500">
                              {t.durationCount > 0
                                ? formatDurationHours(t.totalHours / t.durationCount)
                                : "-"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Top 10 Parts Used */}
              <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-3">
                  <Package className="w-4 h-4 text-orange-500" />
                  10 อันดับอุปกรณ์ที่เบิกใช้ในใบงาน FM สูงสุด
                </h3>
                {kpi.topParts.length === 0 ? (
                  <p className="text-xs text-gray-400 py-8 text-center">ยังไม่มีการเบิกใช้อุปกรณ์ในช่วงนี้</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-gray-100 dark:border-gray-800 text-gray-500">
                          <th className="text-left py-2 font-semibold">อุปกรณ์</th>
                          <th className="text-right py-2 font-semibold">ใช้ใน (ใบงาน)</th>
                          <th className="text-right py-2 font-semibold">จำนวนรวม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60">
                        {kpi.topParts.map((p) => (
                          <tr key={`${p.code}-${p.name}`}>
                            <td className="py-2">
                              <span className="font-mono text-[10px] text-[#1D4ED8] mr-1.5">
                                {p.code}
                              </span>
                              <span className="font-medium text-gray-900 dark:text-white">
                                {p.name}
                              </span>
                            </td>
                            <td className="py-2 text-right text-gray-500">{p.orderCount}</td>
                            <td className="py-2 text-right font-bold text-gray-900 dark:text-white">
                              {p.totalQty} {p.unit}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
