"use client";

import { useState, useMemo } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { useInventoryItems } from "@/hooks/useInventory";
import { useQuery } from "@tanstack/react-query";
import { getBorrowRecords } from "@/services/borrow.service";
import { getRecentMovements } from "@/services/inventory.service";
import { getRequisitions } from "@/services/requisition.service";
import { getAuditSessions } from "@/services/audit.service";
import { getFMWorkOrders } from "@/services/fm.service";
import {
  exportInventoryPDF, exportInventoryExcel,
  exportBorrowsPDF, exportBorrowsExcel,
  exportMovementsPDF, exportMovementsExcel,
  exportRequisitionsPDF, exportRequisitionsExcel,
  exportAuditPDF, exportAuditExcel,
  exportFMReportPDF, exportFMReportExcel,
} from "@/lib/export";
import { FileText, FileSpreadsheet, Package, ArrowLeftRight, Activity, PackageOpen, ShieldCheck, Wrench, Filter } from "lucide-react";
import { motion } from "framer-motion";
import { getItemWorkType, teamToWorkType } from "@/types";
import { useWorkTypes } from "@/hooks/useWorkTypes";
import { cn } from "@/lib/utils";

export default function ReportsPage() {
  const { inventoryWorkTypes } = useWorkTypes();
  const { data: items = [] } = useInventoryItems();
  const { data: borrows = [] } = useQuery({
    queryKey: ["borrow_records"],
    queryFn: () => getBorrowRecords(),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ["movements_all"],
    queryFn: () => getRecentMovements(500),
  });
  const { data: requisitions = [] } = useQuery({
    queryKey: ["requisitions_all"],
    queryFn: () => getRequisitions(),
  });
  const { data: auditSessions = [] } = useQuery({
    queryKey: ["audit_sessions_report"],
    queryFn: () => getAuditSessions(),
  });
  const { data: fmWorkOrders = [] } = useQuery({
    queryKey: ["fm_workorders_report"],
    queryFn: () => getFMWorkOrders(),
  });

  const [selectedWorkType, setSelectedWorkType] = useState<string>("all");
  const [invSortBy, setInvSortBy] = useState<"code" | "name" | "quantity" | "status">("code");
  const [selectedAuditId, setSelectedAuditId] = useState<string>("");
  const [selectedFMYear, setSelectedFMYear] = useState<string>("all");
  const [selectedFMMonth, setSelectedFMMonth] = useState<string>("all");

  const itemWorkTypeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.id, getItemWorkType(item));
    }
    return map;
  }, [items]);

  const workTypeLabel = selectedWorkType === "all" ? undefined : selectedWorkType;

  const filteredItems = useMemo(() => {
    if (selectedWorkType === "all") return items;
    return items.filter((i) => getItemWorkType(i) === selectedWorkType);
  }, [items, selectedWorkType]);

  const filteredBorrows = useMemo(() => {
    if (selectedWorkType === "all") return borrows;
    return borrows.filter((b) => (itemWorkTypeMap.get(b.itemId) || "งานไฟฟ้า") === selectedWorkType);
  }, [borrows, itemWorkTypeMap, selectedWorkType]);

  const filteredRequisitions = useMemo(() => {
    if (selectedWorkType === "all") return requisitions;
    return requisitions.filter((r) => (itemWorkTypeMap.get(r.itemId) || "งานไฟฟ้า") === selectedWorkType);
  }, [requisitions, itemWorkTypeMap, selectedWorkType]);

  const filteredMovements = useMemo(() => {
    if (selectedWorkType === "all") return movements;
    return movements.filter((m) => (itemWorkTypeMap.get(m.itemId) || "งานไฟฟ้า") === selectedWorkType);
  }, [movements, itemWorkTypeMap, selectedWorkType]);

  const activeAudit = auditSessions.find((s) => s.id === selectedAuditId) || auditSessions[0];
  const filteredAuditSession = useMemo(() => {
    if (!activeAudit || selectedWorkType === "all") return activeAudit;
    const allowedItemIds = new Set(filteredItems.map((i) => i.id));
    const allowedCodes = new Set(filteredItems.map((i) => i.code));
    return {
      ...activeAudit,
      items: (activeAudit.items || []).filter(
        (it) => allowedItemIds.has(it.itemId) || allowedCodes.has(it.itemCode)
      ),
    };
  }, [activeAudit, filteredItems, selectedWorkType]);

  const fmOrdersByWorkType = useMemo(() => {
    if (selectedWorkType === "all") return fmWorkOrders;
    return fmWorkOrders.filter(
      (w) => teamToWorkType(w.workType || "ทีมช่างไฟฟ้า") === selectedWorkType
    );
  }, [fmWorkOrders, selectedWorkType]);

  const fmYearOptions = useMemo(() => {
    const map = new Map<number, number>();
    for (const w of fmOrdersByWorkType) {
      const d = w.requestDate?.toDate ? w.requestDate.toDate() : null;
      if (d) {
        const y = d.getFullYear();
        map.set(y, (map.get(y) ?? 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([year, count]) => ({
        key: String(year),
        label: `ปี ${year + 543}`,
        count,
      }))
      .sort((a, b) => Number(b.key) - Number(a.key));
  }, [fmOrdersByWorkType]);

  const fmMonthOptions = useMemo(() => {
    const map = new Map<number, { label: string; count: number }>();
    for (const w of fmOrdersByWorkType) {
      const d = w.requestDate?.toDate ? w.requestDate.toDate() : null;
      if (d) {
        if (selectedFMYear !== "all" && String(d.getFullYear()) !== selectedFMYear) continue;
        const m = d.getMonth() + 1;
        const label = d.toLocaleDateString("th-TH", { month: "long" });
        const ex = map.get(m);
        if (ex) ex.count++;
        else map.set(m, { label, count: 1 });
      }
    }
    return Array.from(map.entries())
      .map(([m, val]) => ({ key: String(m), monthNum: m, label: val.label, count: val.count }))
      .sort((a, b) => a.monthNum - b.monthNum);
  }, [fmOrdersByWorkType, selectedFMYear]);

  const filteredFMOrders = useMemo(() => {
    return fmOrdersByWorkType.filter((w) => {
      const d = w.requestDate?.toDate ? w.requestDate.toDate() : null;
      if (selectedFMYear !== "all") {
        if (!d || String(d.getFullYear()) !== selectedFMYear) return false;
      }
      if (selectedFMMonth !== "all") {
        if (!d || String(d.getMonth() + 1) !== selectedFMMonth) return false;
      }
      return true;
    });
  }, [fmOrdersByWorkType, selectedFMYear, selectedFMMonth]);

  const fmPeriodLabel = useMemo(() => {
    if (selectedFMYear === "all" && selectedFMMonth === "all") return undefined;
    const monthLabel =
      selectedFMMonth !== "all"
        ? fmMonthOptions.find((m) => m.key === selectedFMMonth)?.label || `เดือน_${selectedFMMonth}`
        : "";
    const yearLabel = selectedFMYear !== "all" ? `ปี ${Number(selectedFMYear) + 543}` : "";
    return [monthLabel, yearLabel].filter(Boolean).join(" ");
  }, [selectedFMYear, selectedFMMonth, fmMonthOptions]);

  const reports = [
    {
      title: "รายงานคลังอุปกรณ์",
      description: `${filteredItems.length} รายการ${workTypeLabel ? ` (${workTypeLabel})` : ""}`,
      icon: <Package className="w-5 h-5 text-blue-700" />,
      iconBg: "bg-blue-100",
      accent: "border-l-4 border-blue-500",
      btnClass: "border-blue-200 text-blue-700 hover:bg-blue-50",
      actions: [
        { label: "PDF", icon: <FileText className="w-4 h-4" />, fn: () => exportInventoryPDF(filteredItems, invSortBy, workTypeLabel) },
        { label: "Excel", icon: <FileSpreadsheet className="w-4 h-4" />, fn: () => exportInventoryExcel(filteredItems, invSortBy, workTypeLabel) },
      ],
      extra: (
        <div className="mb-4">
          <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">เรียงลำดับตาม</label>
          <select
            value={invSortBy}
            onChange={(e) => setInvSortBy(e.target.value as any)}
            className="w-full text-xs font-semibold px-2 py-1.5 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-blue-500/20"
          >
            <option value="code">🔢 รหัสอุปกรณ์ (A-Z)</option>
            <option value="name">📝 ชื่ออุปกรณ์ (ก-ฮ / A-Z)</option>
            <option value="quantity">📦 คงเหลือมากที่สุด</option>
            <option value="status">🟢 สถานะ</option>
          </select>
        </div>
      )
    },
    {
      title: "รายงานการยืม-คืน",
      description: `${filteredBorrows.length} รายการ${workTypeLabel ? ` (${workTypeLabel})` : ""}`,
      icon: <ArrowLeftRight className="w-5 h-5 text-emerald-700" />,
      iconBg: "bg-emerald-100",
      accent: "border-l-4 border-emerald-500",
      btnClass: "border-emerald-200 text-emerald-700 hover:bg-emerald-50",
      actions: [
        { label: "PDF", icon: <FileText className="w-4 h-4" />, fn: () => exportBorrowsPDF(filteredBorrows, itemWorkTypeMap, workTypeLabel) },
        { label: "Excel", icon: <FileSpreadsheet className="w-4 h-4" />, fn: () => exportBorrowsExcel(filteredBorrows, itemWorkTypeMap) },
      ],
    },
    {
      title: "รายงานการเบิกวัสดุ",
      description: `${filteredRequisitions.length} รายการ${workTypeLabel ? ` (${workTypeLabel})` : ""}`,
      icon: <PackageOpen className="w-5 h-5 text-amber-700" />,
      iconBg: "bg-amber-100",
      accent: "border-l-4 border-amber-500",
      btnClass: "border-amber-200 text-amber-700 hover:bg-amber-50",
      actions: [
        { label: "PDF", icon: <FileText className="w-4 h-4" />, fn: () => exportRequisitionsPDF(filteredRequisitions, itemWorkTypeMap, workTypeLabel) },
        { label: "Excel", icon: <FileSpreadsheet className="w-4 h-4" />, fn: () => exportRequisitionsExcel(filteredRequisitions, itemWorkTypeMap) },
      ],
    },
    {
      title: "ประวัติการเคลื่อนไหว",
      description: `${filteredMovements.length} รายการล่าสุด${workTypeLabel ? ` (${workTypeLabel})` : ""}`,
      icon: <Activity className="w-5 h-5 text-purple-700" />,
      iconBg: "bg-purple-100",
      accent: "border-l-4 border-purple-500",
      btnClass: "border-purple-200 text-purple-700 hover:bg-purple-50",
      actions: [
        { label: "PDF", icon: <FileText className="w-4 h-4" />, fn: () => exportMovementsPDF(filteredMovements, itemWorkTypeMap, workTypeLabel) },
        { label: "Excel", icon: <FileSpreadsheet className="w-4 h-4" />, fn: () => exportMovementsExcel(filteredMovements, itemWorkTypeMap) },
      ],
    },
    {
      title: "สรุปผลตรวจนับสต็อก (Audit)",
      description: activeAudit
        ? `${activeAudit.name} (${activeAudit.status === "completed" ? "เสร็จสิ้น" : activeAudit.status === "pending_approval" ? "รออนุมัติ" : "กำลังนับ"})`
        : "ไม่พบข้อมูลรอบตรวจนับ",
      icon: <ShieldCheck className="w-5 h-5 text-indigo-700" />,
      iconBg: "bg-indigo-100",
      accent: "border-l-4 border-indigo-500",
      btnClass: "border-indigo-200 text-indigo-700 hover:bg-indigo-50",
      actions: [
        { label: "PDF", icon: <FileText className="w-4 h-4" />, fn: () => filteredAuditSession && exportAuditPDF(filteredAuditSession, filteredItems) },
        { label: "Excel", icon: <FileSpreadsheet className="w-4 h-4" />, fn: () => filteredAuditSession && exportAuditExcel(filteredAuditSession, filteredItems) },
      ],
      extra: auditSessions.length > 0 ? (
        <div className="mb-4">
          <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">
            เลือกรอบตรวจนับ / เดือนย้อนหลัง
          </label>
          <select
            value={selectedAuditId || activeAudit?.id || ""}
            onChange={(e) => setSelectedAuditId(e.target.value)}
            className="w-full text-xs font-semibold px-2 py-1.5 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500/20"
          >
            {auditSessions.map((s) => {
              const dateStr = s.startDate ? s.startDate.toDate().toLocaleDateString("th-TH", { month: "short", year: "2-digit" }) : "";
              const statusTag = s.status === "completed" ? "เสร็จสิ้น" : s.status === "pending_approval" ? "รออนุมัติ" : "กำลังนับ";
              return (
                <option key={s.id} value={s.id}>
                  📋 {s.name} ({dateStr}) [{statusTag}]
                </option>
              );
            })}
          </select>
        </div>
      ) : (
        <div className="mb-4 text-xs text-gray-400">ยังไม่มีรอบการตรวจนับในระบบ</div>
      ),
    },
    {
      title: "รายงานสรุปใบงานและอุปกรณ์ที่ใช้ (FM)",
      description: `${filteredFMOrders.length} ใบงาน (${filteredFMOrders.reduce((s, w) => s + (w.items?.length || 0), 0)} รายการอุปกรณ์ที่ใช้)`,
      icon: <Wrench className="w-5 h-5 text-amber-700" />,
      iconBg: "bg-amber-100",
      accent: "border-l-4 border-amber-500",
      btnClass: "border-amber-200 text-amber-700 hover:bg-amber-50",
      actions: [
        {
          label: "PDF",
          icon: <FileText className="w-4 h-4" />,
          fn: () => exportFMReportPDF(filteredFMOrders, fmPeriodLabel, workTypeLabel),
        },
        {
          label: "Excel",
          icon: <FileSpreadsheet className="w-4 h-4" />,
          fn: () => exportFMReportExcel(filteredFMOrders, fmPeriodLabel),
        },
      ],
      extra: (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">
              ปี (พ.ศ.)
            </label>
            <select
              value={selectedFMYear}
              onChange={(e) => {
                setSelectedFMYear(e.target.value);
                setSelectedFMMonth("all");
              }}
              className="w-full text-xs font-semibold px-2 py-1.5 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-amber-500/20"
            >
              <option value="all">ทุกปี ({fmOrdersByWorkType.length})</option>
              {fmYearOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">
              เดือน
            </label>
            <select
              value={selectedFMMonth}
              onChange={(e) => setSelectedFMMonth(e.target.value)}
              className="w-full text-xs font-semibold px-2 py-1.5 bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-amber-500/20"
            >
              <option value="all">ทุกเดือน</option>
              {fmMonthOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>
          </div>
        </div>
      ),
    },
  ];

  return (
    <AppShell title="รายงาน">
      <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">ส่งออกรายงาน</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">เลือกรูปแบบ PDF หรือ Excel แยกตามประเภทงานได้</p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5" /> ประเภทงาน:
          </span>
          <button
            type="button"
            onClick={() => setSelectedWorkType("all")}
            className={cn(
              "px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all",
              selectedWorkType === "all"
                ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs"
                : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50"
            )}
          >
            ทั้งหมด
          </button>
          {inventoryWorkTypes.map((wt) => (
            <button
              key={wt}
              type="button"
              onClick={() => setSelectedWorkType(wt)}
              className={cn(
                "px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all",
                selectedWorkType === wt
                  ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs"
                  : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50"
              )}
            >
              {wt}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4">
        {reports.map((r, i) => (
          <motion.div
            key={i}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08 }}
            className={`bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 ${r.accent} p-5 shadow-sm`}
          >
            <div className={`w-10 h-10 rounded-xl ${r.iconBg} flex items-center justify-center mb-3`}>
              {r.icon}
            </div>
            <h3 className="font-bold text-gray-900 dark:text-white mb-0.5">{r.title}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{r.description}</p>
            {"extra" in r && r.extra}
            <div className="flex gap-2">
              {r.actions.map((a, j) => (
                <button
                  key={j}
                  onClick={a.fn}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border rounded-xl transition-colors ${r.btnClass}`}
                >
                  {a.icon}
                  {a.label}
                </button>
              ))}
            </div>
          </motion.div>
        ))}
      </div>
    </AppShell>
  );
}
