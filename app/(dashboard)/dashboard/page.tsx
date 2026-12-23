"use client";

import {
  Package, CheckCircle, ArrowLeftRight, AlertTriangle,
  Clock, Activity, TrendingUp, PackageOpen, History,
  Search, ChevronRight, ShieldCheck, ScanLine, Wrench,
  PackageSearch, Filter, Eye, EyeOff, SlidersHorizontal,
} from "lucide-react";
import { MobileHeader } from "@/components/layout/MobileHeader";
import { useDashboardStats, useRecentMovements } from "@/hooks/useInventory";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { formatRelative, cn, isOverdue } from "@/lib/utils";
import { AppShell } from "@/components/layout/AppShell";
import { getBorrowRecords } from "@/services/borrow.service";
import { getRequisitions, getMyRequisitions } from "@/services/requisition.service";
import { getAuditSessions } from "@/services/audit.service";
import { getFMWorkOrders } from "@/services/fm.service";
import { useActiveFMCount } from "@/hooks/useFMWorkOrders";
import { useRealtimeBorrows } from "@/hooks/useRealtimeBorrows";
import { useInventoryItems } from "@/hooks/useInventory";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from "recharts";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useHasActiveAudit } from "@/hooks/useMyAuditSessions";
import { getItemWorkType, teamToWorkType, type StockMovement } from "@/types";
import { useWorkTypes } from "@/hooks/useWorkTypes";

const movementTypeLabel: Record<string, string> = {
  borrow: "ยืม", return: "คืน",
  adjustment_in: "รับเข้า", adjustment_out: "จ่ายออก",
  requisition: "เบิก",
};
const movementTypeColor: Record<string, string> = {
  borrow: "bg-blue-100 text-blue-700",
  return: "bg-emerald-100 text-emerald-700",
  adjustment_in: "bg-green-100 text-green-700",
  adjustment_out: "bg-orange-100 text-orange-700",
  requisition: "bg-amber-100 text-amber-700",
};

function toDateSafe(ts: any): Date | null {
  if (!ts) return null;
  if (typeof ts.toDate === "function") {
    try {
      return ts.toDate();
    } catch {}
  }
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}

function buildChartData(
  movements: StockMovement[],
  requisitions: { createdAt?: any; approvedAt?: any; updatedAt?: any; status: string }[],
  fmWorkOrders: { approvedAt?: any; updatedAt?: any; status: string; completedWithoutItems?: boolean; items?: any[] }[],
  days: 7 | 30
) {
  const dayNames = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
  const today = new Date();

  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (days - 1 - i));
    const dateStr = d.toDateString();

    const dayMov = movements.filter((m) => {
      const mDate = toDateSafe(m.createdAt);
      return mDate !== null && mDate.toDateString() === dateStr;
    });

    const label = days === 7
      ? dayNames[d.getDay()]
      : `${d.getDate()}/${d.getMonth() + 1}`;

    const borrowCount = dayMov.filter((m) => m.type === "borrow").length;

    // Direct stock movements for requisition (includes both general requisitions and FM work orders)
    const reqMovementsCount = dayMov.filter((m) => m.type === "requisition").length;

    // Safety fallback: also count items from approved FM orders & general requisitions on this day
    const fmItemsCountOnDay = fmWorkOrders
      .filter((f) => {
        if (f.status !== "completed" || f.completedWithoutItems || !f.items?.length) return false;
        const appDate = toDateSafe(f.approvedAt || f.updatedAt);
        return appDate !== null && appDate.toDateString() === dateStr;
      })
      .reduce((sum, f) => sum + (f.items?.length || 0), 0);

    const normalReqItemsCountOnDay = requisitions.filter((r) => {
      if (r.status !== "approved") return false;
      const appDate = toDateSafe(r.approvedAt || r.updatedAt || r.createdAt);
      return appDate !== null && appDate.toDateString() === dateStr;
    }).length;

    const fallbackCount = fmItemsCountOnDay + normalReqItemsCountOnDay;
    const finalRequisitionCount = Math.max(reqMovementsCount, fallbackCount);

    return {
      day: label,
      ยืม: borrowCount,
      เบิก: finalRequisitionCount,
    };
  });
}

// ── Staff home ──────────────────────────────────────────────────────────────────
function StaffHome() {
  const { stoxyUser } = useAuth();
  const router = useRouter();
  const uid = stoxyUser?.uid ?? "";
  const role = stoxyUser?.role;
  const canRequisition = role !== "viewer" && role !== "supervisor";
  const { data: hasActiveAudit = false } = useHasActiveAudit(uid);
  const { data: activeFMCount = 0 } = useActiveFMCount(uid, role);
  const { allRecords } = useRealtimeBorrows();

  const myBorrowed = allRecords.filter(b => b.status === "borrowed" && b.borrowerId === uid);
  const myPendingBorrow = allRecords.filter(b => b.status === "pending_approval" && b.borrowerId === uid).length;

  const { data: myReqs = [] } = useQuery({
    queryKey: ["requisitions", "mine", uid],
    queryFn: () => getMyRequisitions(uid),
    enabled: !!uid && canRequisition,
  });
  const myPendingReq = myReqs.filter(r => r.status === "pending").length;
  const totalPendingMine = myPendingBorrow + myPendingReq;

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return "อรุณสวัสดิ์";
    if (h < 17) return "สวัสดีตอนบ่าย";
    return "สวัสดีตอนเย็น";
  };

  const quickItems: Array<{
    label: string;
    desc: string;
    icon: typeof Wrench;
    href: string;
    bg: string;
    text: string;
    iconBg: string;
    badge?: number;
    fullWidth?: boolean;
  }> = [
    { label: "ยืม-คืน", desc: "ยืมและแจ้งคืนอุปกรณ์", icon: ArrowLeftRight, href: "/borrow", bg: "bg-blue-100 dark:bg-blue-900/40", text: "text-blue-700 dark:text-blue-300", iconBg: "bg-white/60 dark:bg-white/10" },
    { label: "เบิกของ", desc: "เบิกอุปกรณ์สำหรับงาน", icon: PackageOpen, href: "/requisition", bg: "bg-amber-100 dark:bg-amber-900/40", text: "text-amber-700 dark:text-amber-300", iconBg: "bg-white/60 dark:bg-white/10" },
    { label: "คลัง", desc: "ดูรายการอุปกรณ์ทั้งหมด", icon: Package, href: "/inventory", bg: "bg-emerald-100 dark:bg-emerald-900/40", text: "text-emerald-700 dark:text-emerald-300", iconBg: "bg-white/60 dark:bg-white/10" },
    { label: "ประวัติ", desc: "ประวัติการใช้งาน", icon: History, href: "/history", bg: "bg-purple-100 dark:bg-purple-900/40", text: "text-purple-700 dark:text-purple-300", iconBg: "bg-white/60 dark:bg-white/10" },
    { label: "ใบแจ้งซ่อม (FM)", desc: "ดูและดำเนินการใบแจ้งซ่อม", icon: Wrench, href: "/fm", bg: "bg-orange-100 dark:bg-orange-900/40", text: "text-orange-700 dark:text-orange-300", iconBg: "bg-white/60 dark:bg-white/10", badge: activeFMCount, fullWidth: true },
  ];

  const now = new Date();

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-gray-900">
      <MobileHeader
        title="หน้าหลัก"
        actions={
          <>
            <button onClick={() => router.push("/scan")}
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-gray-50 active:scale-95 transition-all">
              <ScanLine className="w-5 h-5 text-gray-500" />
            </button>
            <button onClick={() => router.push("/inventory")}
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-gray-50 active:scale-95 transition-all">
              <Search className="w-5 h-5 text-gray-500" />
            </button>
          </>
        }
      />

      {/* Greeting strip */}
      <div className="px-5 py-4 bg-white dark:bg-gray-800 border-b border-gray-50 dark:border-gray-700">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-xs text-gray-400 dark:text-gray-500 font-medium">{greeting()}</p>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white leading-tight">
              {stoxyUser?.nickname || stoxyUser?.displayName || "ผู้ใช้งาน"}
            </h2>
            {stoxyUser?.department && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{stoxyUser.department}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeFMCount > 0 && (
              <button onClick={() => router.push("/fm")}
                className="shrink-0 flex flex-col items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl px-3.5 py-2.5 active:scale-95 transition-all shadow-lg shadow-amber-500/40 animate-pulse">
                <div className="relative">
                  <Wrench className="w-5 h-5" />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full animate-ping" />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full" />
                </div>
                <span className="text-[10px] font-bold tracking-wide">ใบงาน FM {activeFMCount > 1 ? `(${activeFMCount})` : ""}</span>
              </button>
            )}
            {hasActiveAudit && (
              <button onClick={() => router.push("/audit")}
                className="shrink-0 flex flex-col items-center justify-center gap-1.5 bg-red-500 text-white rounded-2xl px-4 py-2.5 active:scale-95 transition-all shadow-lg shadow-red-500/40 animate-pulse">
                <div className="relative">
                  <ShieldCheck className="w-5 h-5" />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-400 rounded-full animate-ping" />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-amber-400 rounded-full" />
                </div>
                <span className="text-[10px] font-bold tracking-wide">ตรวจนับ</span>
              </button>
            )}
          </div>
        </div>

        {(myBorrowed.length > 0 || totalPendingMine > 0) && (
          <div className="flex gap-3 mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
            {myBorrowed.length > 0 && (
              <div className="flex items-center gap-2.5 bg-blue-50 dark:bg-blue-900/30 rounded-2xl px-3 py-2">
                <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-800/40 flex items-center justify-center">
                  <ArrowLeftRight className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                </div>
                <div>
                  <p className="text-lg font-bold text-blue-700 dark:text-blue-300 leading-none">{myBorrowed.length}</p>
                  <p className="text-xs text-blue-500 dark:text-blue-400">ยืมอยู่</p>
                </div>
              </div>
            )}
            {totalPendingMine > 0 && (
              <button onClick={() => router.push("/history")}
                className="flex items-center gap-2.5 bg-amber-50 dark:bg-amber-900/30 rounded-2xl px-3 py-2 active:scale-95 transition-transform"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-800/40 flex items-center justify-center">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-left">
                  <p className="text-lg font-bold text-amber-700 dark:text-amber-300 leading-none">{totalPendingMine}</p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    รออนุมัติ
                    {myPendingBorrow > 0 && myPendingReq > 0 && ` · ยืม ${myPendingBorrow} เบิก ${myPendingReq}`}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-amber-400 dark:text-amber-500" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="px-5 py-5 space-y-6">
        <div>
          <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-3">เมนูด่วน</p>
          <div className="grid grid-cols-2 gap-3">
            {quickItems.map((item, i) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                className={item.fullWidth ? "col-span-2" : undefined}
              >
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.06 }}
                  className={`${item.bg} ${item.text} rounded-3xl p-4 flex ${item.fullWidth ? "flex-row items-center justify-between" : "flex-col items-start"} gap-2 active:scale-95 transition-all overflow-hidden w-full shadow-sm`}
                >
                  <div className={`flex ${item.fullWidth ? "items-center gap-3" : "flex-col items-start gap-2"} min-w-0 w-full`}>
                    <div className={`w-9 h-9 rounded-2xl ${item.iconBg} flex items-center justify-center shrink-0`}>
                      <item.icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm leading-tight truncate">{item.label}</p>
                        {item.badge !== undefined && item.badge > 0 && (
                          <span className="px-2 py-0.5 text-[10px] font-bold bg-red-500 text-white rounded-full">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs mt-0.5 leading-tight line-clamp-2 opacity-70">{item.desc}</p>
                    </div>
                  </div>
                  {item.fullWidth && <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />}
                </motion.div>
              </Link>
            ))}
          </div>
        </div>

        {myBorrowed.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest">อุปกรณ์ที่ยืมอยู่</p>
              <button onClick={() => router.push("/borrow")}
                className="flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]">
                ดูทั้งหมด <ChevronRight className="w-3 h-3" />
              </button>
            </div>
            <div className="space-y-3">
              {myBorrowed.slice(0, 3).map((b) => {
                const returnDate = b.expectedReturnDate.toDate();
                const daysLeft = Math.ceil((returnDate.getTime() - now.getTime()) / 86400000);
                const overdue = daysLeft < 0;
                const urgent = daysLeft >= 0 && daysLeft <= 2;
                return (
                  <motion.div key={b.id}
                    initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}
                    className="bg-white dark:bg-gray-800 rounded-2xl p-4 flex items-center gap-3 shadow-sm border border-blue-50 dark:border-blue-900/40">
                    <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-900/40 flex items-center justify-center shrink-0">
                      <Package className="w-6 h-6 text-blue-400 dark:text-blue-300" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">{b.itemName}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                        คืนก่อน {returnDate.toLocaleDateString("th-TH", { day: "numeric", month: "short" })}
                      </p>
                    </div>
                    {overdue ? (
                      <span className="text-xs font-bold text-white bg-red-500 px-2.5 py-1 rounded-full shrink-0">เกินกำหนด</span>
                    ) : urgent ? (
                      <span className="text-xs font-bold text-orange-600 bg-orange-50 px-2.5 py-1 rounded-full shrink-0">อีก {daysLeft} วัน</span>
                    ) : (
                      <span className="text-xs font-medium text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-gray-700 px-2.5 py-1 rounded-full shrink-0">อีก {daysLeft} วัน</span>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}

        {myBorrowed.length === 0 && totalPendingMine === 0 && (
          <div className="text-center py-10">
            <div className="w-16 h-16 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center mx-auto mb-3">
              <Package className="w-8 h-8 text-blue-500 dark:text-blue-400" />
            </div>
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">ไม่มีรายการยืมอยู่</p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">กด ยืม-คืน เพื่อเริ่มต้นใช้งาน</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Admin dashboard ─────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const { stoxyUser } = useAuth();
  const isAdmin = stoxyUser?.role === "admin" || stoxyUser?.role === "manager" || stoxyUser?.role === "supervisor";
  const router = useRouter();

  const [chartDays, setChartDays] = useState<7 | 30>(7);
  const [workTypeFilter, setWorkTypeFilter] = useState<string>("all");
  const { inventoryWorkTypes } = useWorkTypes();
  const [hiddenWorkTypes, setHiddenWorkTypes] = useState<string[]>([]);
  const [showWorkTypeCustomize, setShowWorkTypeCustomize] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("stoxy_dashboard_hidden_worktypes");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHiddenWorkTypes(parsed.map(String));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleWorkTypeVisibility = (wt: string) => {
    setHiddenWorkTypes((prev) => {
      const next = prev.includes(wt) ? prev.filter((x) => x !== wt) : [...prev, wt];
      try {
        localStorage.setItem("stoxy_dashboard_hidden_worktypes", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const resetVisibleWorkTypes = () => {
    setHiddenWorkTypes([]);
    try {
      localStorage.removeItem("stoxy_dashboard_hidden_worktypes");
    } catch {
      // ignore storage errors
    }
  };
  const { data: stats, isLoading: statsLoading } = useDashboardStats();
  const { data: movements = [], isLoading: movementsLoading } = useRecentMovements(500);
  const { data: items = [] } = useInventoryItems();

  const { data: borrows = [] } = useQuery({
    queryKey: ["borrows", "dashboard"],
    queryFn: () => getBorrowRecords(),
    staleTime: 1000 * 60 * 2,
  });
  const { data: requisitions = [] } = useQuery({
    queryKey: ["requisitions", "dashboard"],
    queryFn: () => getRequisitions(),
    staleTime: 1000 * 60 * 2,
  });
  const { data: auditSessions = [] } = useQuery({
    queryKey: ["audit_sessions"],
    queryFn: getAuditSessions,
    staleTime: 1000 * 60 * 2,
  });
  const { data: fmWorkOrders = [] } = useQuery({
    queryKey: ["fm_workorders", "dashboard"],
    queryFn: getFMWorkOrders,
    staleTime: 1000 * 60 * 2,
  });

  const itemWorkTypeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.id, getItemWorkType(item));
    }
    return map;
  }, [items]);

  const availableWorkTypes = useMemo(() => {
    const set = new Set<string>(inventoryWorkTypes);
    for (const item of items) set.add(getItemWorkType(item));
    for (const fm of fmWorkOrders) set.add(teamToWorkType(fm.workType));
    return Array.from(set);
  }, [inventoryWorkTypes, items, fmWorkOrders]);

  const filteredItems = useMemo(() => {
    if (workTypeFilter === "all") return items;
    return items.filter((i) => getItemWorkType(i) === workTypeFilter);
  }, [items, workTypeFilter]);

  const filteredBorrows = useMemo(() => {
    if (workTypeFilter === "all") return borrows;
    return borrows.filter((b) => (itemWorkTypeMap.get(b.itemId) || "งานไฟฟ้า") === workTypeFilter);
  }, [borrows, itemWorkTypeMap, workTypeFilter]);

  const filteredRequisitions = useMemo(() => {
    if (workTypeFilter === "all") return requisitions;
    return requisitions.filter((r) => (itemWorkTypeMap.get(r.itemId) || "งานไฟฟ้า") === workTypeFilter);
  }, [requisitions, itemWorkTypeMap, workTypeFilter]);

  const filteredMovements = useMemo(() => {
    if (workTypeFilter === "all") return movements;
    return movements.filter((m) => (itemWorkTypeMap.get(m.itemId) || "งานไฟฟ้า") === workTypeFilter);
  }, [movements, itemWorkTypeMap, workTypeFilter]);

  const filteredFMOrders = useMemo(() => {
    if (workTypeFilter === "all") return fmWorkOrders;
    return fmWorkOrders.filter((f) => teamToWorkType(f.workType) === workTypeFilter);
  }, [fmWorkOrders, workTypeFilter]);

  const now = new Date();

  const pendingBorrows = filteredBorrows.filter((b) => b.status === "pending_approval");
  const pendingReqs = filteredRequisitions.filter((r) => r.status === "pending");
  const approvedReqsThisMonth = filteredRequisitions.filter((r) => {
    if (r.status !== "approved") return false;
    const d = toDateSafe((r as any).approvedAt || (r as any).updatedAt || (r as any).createdAt);
    return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const approvedFMThisMonth = filteredFMOrders.filter((f) => {
    if (f.status !== "completed" || f.completedWithoutItems || !f.items?.length) return false;
    const d = toDateSafe((f as any).approvedAt || (f as any).updatedAt);
    return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const totalApprovedThisMonth = approvedReqsThisMonth.length + approvedFMThisMonth.length;
  const pendingAudits = auditSessions.filter((s) => s.status === "pending_approval");
  const pendingFM = filteredFMOrders.filter((f) => f.status === "pending_review");
  const overdueBorrows = filteredBorrows.filter(
    (b) => b.status === "borrowed" && isOverdue(b.expectedReturnDate)
  );
  const lowStockItems = filteredItems.filter(
    (i) => i.quantityAvailable <= (i.minStockLevel ?? 0) && (i.minStockLevel ?? 0) > 0
  );

  const borrowedQuantityDisplay =
    workTypeFilter === "all"
      ? (stats?.borrowedQuantity ?? 0)
      : filteredItems.reduce((s, i) => s + (i.quantityBorrowed || 0), 0);

  // FM status breakdown for filtered FM orders
  const fmStatusCounts = useMemo(() => ({
    total: filteredFMOrders.length,
    pending: filteredFMOrders.filter((f) => f.status === "pending").length,
    waiting_parts: filteredFMOrders.filter((f) => f.status === "waiting_parts").length,
    pending_review: filteredFMOrders.filter((f) => f.status === "pending_review").length,
    completed: filteredFMOrders.filter((f) => f.status === "completed").length,
    rejected: filteredFMOrders.filter((f) => f.status === "rejected").length,
  }), [filteredFMOrders]);

  // Per-work-type breakdown (used when filter === "all" or to show comparison)
  const workTypeBreakdown = useMemo(() => {
    return availableWorkTypes
      .map((wt) => {
        const wtFM = fmWorkOrders.filter((f) => teamToWorkType(f.workType) === wt);
        const wtItems = items.filter((i) => getItemWorkType(i) === wt);
        const wtLowStock = wtItems.filter(
          (i) => i.quantityAvailable <= (i.minStockLevel ?? 0) && (i.minStockLevel ?? 0) > 0
        ).length;
        return {
          workType: wt,
          fmTotal: wtFM.length,
          fmPending: wtFM.filter((f) => f.status === "pending").length,
          fmWaitingParts: wtFM.filter((f) => f.status === "waiting_parts").length,
          fmPendingReview: wtFM.filter((f) => f.status === "pending_review").length,
          fmCompleted: wtFM.filter((f) => f.status === "completed").length,
          itemCount: wtItems.length,
          lowStockCount: wtLowStock,
        };
      });
  }, [availableWorkTypes, fmWorkOrders, items]);

  const visibleWorkTypeBreakdown = useMemo(
    () => workTypeBreakdown.filter((row) => !hiddenWorkTypes.includes(row.workType)),
    [workTypeBreakdown, hiddenWorkTypes]
  );

  const totalPending = pendingBorrows.length + pendingReqs.length + pendingAudits.length + pendingFM.length;
  const totalUrgent = overdueBorrows.length + pendingAudits.length + pendingFM.length;

  const weeklyData = buildChartData(filteredMovements, filteredRequisitions, filteredFMOrders, chartDays);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return "อรุณสวัสดิ์";
    if (h < 17) return "สวัสดีตอนบ่าย";
    return "สวัสดีตอนเย็น";
  };

  if (!isAdmin) {
    return (
      <AppShell title="หน้าหลัก">
        <StaffHome />
      </AppShell>
    );
  }

  return (
    <AppShell title="หน้าหลัก">
      {/* Greeting & Work Type Filter */}
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm text-gray-400 dark:text-gray-500">{greeting()}</p>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">
              {stoxyUser?.nickname || stoxyUser?.displayName || "ผู้ดูแลระบบ"}
              {totalUrgent > 0 && (
                <span className="ml-2 text-sm font-semibold text-red-500 bg-red-50 dark:bg-red-900/30 px-2.5 py-0.5 rounded-full align-middle">
                  {totalUrgent} เร่งด่วน
                </span>
              )}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {workTypeFilter === "all"
                ? "ภาพรวมระบบคลังและใบงาน (ทุกประเภทงาน)"
                : `ภาพรวมระบบ: ${workTypeFilter}`}
            </p>
          </div>

          {/* Work Type Filter Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 flex items-center gap-1 mr-1">
              <Filter className="w-3.5 h-3.5" /> ประเภทงาน:
            </span>
            <button
              type="button"
              onClick={() => setWorkTypeFilter("all")}
              className={cn(
                "px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all",
                workTypeFilter === "all"
                  ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs"
                  : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50"
              )}
            >
              ทั้งหมด
            </button>
            {availableWorkTypes.map((wt) => (
              <button
                key={wt}
                type="button"
                onClick={() => setWorkTypeFilter(wt)}
                className={cn(
                  "px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all",
                  workTypeFilter === wt
                    ? "bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs"
                    : "bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50"
                )}
              >
                {wt}
              </button>
            ))}
          </div>
        </div>
      </motion.div>

      {/* ── Pending actions ── */}
      {totalPending + overdueBorrows.length + lowStockItems.length > 0 && (
        <section className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest">รอดำเนินการ</h3>
            <button onClick={() => router.push("/notifications")}
              className="flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]">
              ดูทั้งหมด <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">

            {/* Audit pending */}
            {pendingAudits.length > 0 && (
              <ActionCard
                icon={<ShieldCheck className="w-5 h-5" />}
                label="รอตรวจสอบตรวจนับ"
                count={pendingAudits.length}
                bg="bg-red-500"
                urgent
                onClick={() => router.push("/audit")}
              />
            )}

            {/* FM work orders pending review */}
            {pendingFM.length > 0 && (
              <ActionCard
                icon={<Wrench className="w-5 h-5" />}
                label="รออนุมัติใบงาน FM"
                count={pendingFM.length}
                bg="bg-amber-600"
                urgent
                onClick={() => router.push("/fm")}
              />
            )}

            {/* Overdue borrows */}
            {overdueBorrows.length > 0 && (
              <ActionCard
                icon={<Clock className="w-5 h-5" />}
                label="เกินกำหนดคืน"
                count={overdueBorrows.length}
                bg="bg-orange-500"
                urgent
                onClick={() => router.push("/operations")}
              />
            )}

            {/* Pending borrows */}
            {pendingBorrows.length > 0 && (
              <ActionCard
                icon={<ArrowLeftRight className="w-5 h-5" />}
                label="รออนุมัติยืม"
                count={pendingBorrows.length}
                bg="bg-[#1D4ED8]"
                onClick={() => router.push("/borrow")}
              />
            )}

            {/* Pending reqs */}
            {pendingReqs.length > 0 && (
              <ActionCard
                icon={<PackageOpen className="w-5 h-5" />}
                label="รออนุมัติเบิก"
                count={pendingReqs.length}
                bg="bg-amber-500"
                onClick={() => router.push("/requisition")}
              />
            )}

            {/* Low stock */}
            {lowStockItems.length > 0 && (
              <ActionCard
                icon={<AlertTriangle className="w-5 h-5" />}
                label="สต็อกต่ำ"
                count={lowStockItems.length}
                bg="bg-rose-400"
                onClick={() => router.push("/purchase")}
              />
            )}
          </div>
        </section>
      )}

      {/* ── FM Work Orders Summary (Current Statuses + By Work Type) ── */}
      <section className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest">
              ยอดใบงาน FM ปัจจุบัน ({fmStatusCounts.total})
            </h3>
            {fmStatusCounts.rejected > 0 && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300">
                ส่งกลับแก้ไข {fmStatusCounts.rejected}
              </span>
            )}
          </div>
          <button
            onClick={() => router.push("/fm")}
            className="flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]"
          >
            ดูใบงาน FM <ChevronRight className="w-3 h-3" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <SummaryTile
            label="รอดำเนินการ"
            value={String(fmStatusCounts.pending)}
            icon={<Clock className="w-4 h-4 text-amber-600 dark:text-amber-300" />}
            bg="bg-amber-50 dark:bg-amber-950/50"
            iconBg="bg-amber-100 dark:bg-amber-500/25"
            accent="dark:ring-1 dark:ring-amber-500/40"
            onClick={() => router.push("/fm")}
          />
          <SummaryTile
            label="รอของ / จัดซื้อ"
            value={String(fmStatusCounts.waiting_parts)}
            icon={<PackageSearch className="w-4 h-4 text-orange-600 dark:text-orange-300" />}
            bg="bg-orange-50 dark:bg-orange-950/50"
            iconBg="bg-orange-100 dark:bg-orange-500/25"
            accent="dark:ring-1 dark:ring-orange-500/40"
            onClick={() => router.push("/fm")}
          />
          <SummaryTile
            label="รอตรวจสอบ"
            value={String(fmStatusCounts.pending_review)}
            icon={<Wrench className="w-4 h-4 text-purple-600 dark:text-purple-300" />}
            bg="bg-purple-50 dark:bg-purple-950/50"
            iconBg="bg-purple-100 dark:bg-purple-500/25"
            accent="dark:ring-1 dark:ring-purple-500/40"
            onClick={() => router.push("/fm")}
          />
          <SummaryTile
            label="เสร็จสิ้น"
            value={String(fmStatusCounts.completed)}
            icon={<CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />}
            bg="bg-emerald-50 dark:bg-emerald-950/50"
            iconBg="bg-emerald-100 dark:bg-emerald-500/25"
            accent="dark:ring-1 dark:ring-emerald-500/40"
            onClick={() => router.push("/fm")}
          />
        </div>

        {/* Breakdown by Work Type (shown when filter is 'all') */}
        {workTypeFilter === "all" && workTypeBreakdown.length > 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <p className="text-xs font-bold text-gray-700 dark:text-gray-200">
                สรุปแยกตามประเภทงาน (คลิกเพื่อกรองหน้าหลัก)
              </p>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-gray-400">
                  แสดง {visibleWorkTypeBreakdown.length}/{workTypeBreakdown.length} ประเภทงาน
                </span>
                <button
                  type="button"
                  onClick={() => setShowWorkTypeCustomize((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all",
                    showWorkTypeCustomize || hiddenWorkTypes.length > 0
                      ? "bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-300 border-blue-200 dark:border-blue-800"
                      : "bg-gray-50 dark:bg-gray-900/50 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100"
                  )}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  ซ่อน/แสดง
                </button>
              </div>
            </div>

            {showWorkTypeCustomize && (
              <div className="mb-3 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-900/60 border border-gray-200/70 dark:border-gray-700 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                    คลิกเลือกประเภทงานที่ต้องการแสดงหรือซ่อน:
                  </span>
                  {hiddenWorkTypes.length > 0 && (
                    <button
                      type="button"
                      onClick={resetVisibleWorkTypes}
                      className="text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline"
                    >
                      แสดงทั้งหมด
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {workTypeBreakdown.map((row) => {
                    const isHidden = hiddenWorkTypes.includes(row.workType);
                    return (
                      <button
                        key={row.workType}
                        type="button"
                        onClick={() => toggleWorkTypeVisibility(row.workType)}
                        className={cn(
                          "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all",
                          isHidden
                            ? "bg-white dark:bg-gray-800 text-gray-400 border-gray-200 dark:border-gray-700 line-through"
                            : "bg-[#1D4ED8] text-white border-[#1D4ED8]"
                        )}
                      >
                        {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        {row.workType}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {visibleWorkTypeBreakdown.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-xs text-gray-400">ซ่อนประเภทงานไว้ทั้งหมดแล้ว</p>
                <button
                  type="button"
                  onClick={resetVisibleWorkTypes}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1D4ED8] text-white"
                >
                  แสดงทุกประเภทงาน
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleWorkTypeBreakdown.map((wt) => (
                <button
                  key={wt.workType}
                  type="button"
                  onClick={() => setWorkTypeFilter(wt.workType)}
                  className="text-left p-3.5 rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                      {wt.workType}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-[#1D4ED8] dark:text-blue-300 shrink-0">
                      FM {wt.fmTotal} ใบงาน
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center mb-2">
                    <div className="bg-white dark:bg-gray-800 rounded-lg py-1 px-1 border border-gray-100 dark:border-gray-700/60">
                      <p className="text-xs font-bold text-amber-600 dark:text-amber-400">{wt.fmPending}</p>
                      <p className="text-[10px] text-gray-400">รอดำเนิน</p>
                    </div>
                    <div className="bg-white dark:bg-gray-800 rounded-lg py-1 px-1 border border-gray-100 dark:border-gray-700/60">
                      <p className="text-xs font-bold text-orange-600 dark:text-orange-400">{wt.fmWaitingParts}</p>
                      <p className="text-[10px] text-gray-400">รอของ</p>
                    </div>
                    <div className="bg-white dark:bg-gray-800 rounded-lg py-1 px-1 border border-gray-100 dark:border-gray-700/60">
                      <p className="text-xs font-bold text-purple-600 dark:text-purple-400">{wt.fmPendingReview}</p>
                      <p className="text-[10px] text-gray-400">รอตรวจ</p>
                    </div>
                    <div className="bg-white dark:bg-gray-800 rounded-lg py-1 px-1 border border-gray-100 dark:border-gray-700/60">
                      <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{wt.fmCompleted}</p>
                      <p className="text-[10px] text-gray-400">เสร็จสิ้น</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 pt-1 border-t border-gray-200/60 dark:border-gray-700/60">
                    <span>คลัง: {wt.itemCount} รายการ</span>
                    {wt.lowStockCount > 0 ? (
                      <span className="text-red-500 font-semibold">สต็อกต่ำ {wt.lowStockCount}</span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400">สต็อกปกติ</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
            )}
          </div>
        )}
      </section>

      {/* ── Stock summary ── */}
      <section className="mb-6">
        <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-widest mb-3">
          ภาพรวมสต็อก{workTypeFilter !== "all" ? ` (${workTypeFilter})` : ""}
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <SummaryTile
            label="ถูกยืมออก"
            value={statsLoading ? "—" : String(borrowedQuantityDisplay)}
            icon={<ArrowLeftRight className="w-4 h-4 text-blue-600 dark:text-blue-300" />}
            bg="bg-blue-50 dark:bg-blue-950/60"
            iconBg="bg-blue-100 dark:bg-blue-500/25"
            accent="dark:ring-1 dark:ring-blue-500/40"
            onClick={() => router.push("/borrow")}
          />
          <SummaryTile
            label="ยอดเบิกแล้ว"
            value={statsLoading ? "—" : String(totalApprovedThisMonth)}
            icon={<CheckCircle className="w-4 h-4 text-teal-600 dark:text-teal-300" />}
            bg="bg-teal-50 dark:bg-teal-950/60"
            iconBg="bg-teal-100 dark:bg-teal-500/25"
            accent="dark:ring-1 dark:ring-teal-500/40"
            onClick={() => router.push("/requisition")}
          />
          <SummaryTile
            label="เกินกำหนดคืน"
            value={String(overdueBorrows.length)}
            icon={<Clock className="w-4 h-4 text-red-600 dark:text-red-300" />}
            bg="bg-red-50 dark:bg-red-950/60"
            iconBg="bg-red-100 dark:bg-red-500/25"
            accent="dark:ring-1 dark:ring-red-500/40"
            urgent={overdueBorrows.length > 0}
            onClick={() => router.push("/operations")}
          />
          <SummaryTile
            label="ต้องสั่งซื้อ"
            value={String(lowStockItems.length)}
            icon={<AlertTriangle className="w-4 h-4 text-violet-600 dark:text-violet-300" />}
            bg="bg-violet-50 dark:bg-violet-950/60"
            iconBg="bg-violet-100 dark:bg-violet-500/25"
            accent="dark:ring-1 dark:ring-violet-500/40"
            urgent={lowStockItems.length > 0}
            onClick={() => router.push("/purchase")}
          />
        </div>
      </section>

      {/* ── Chart + Activity ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Chart */}
        <div className="lg:col-span-2 bg-white dark:bg-gray-800 rounded-2xl border border-blue-100 dark:border-blue-900/40 p-5">
          <div className="mb-4 flex items-center gap-2 flex-wrap">
            <TrendingUp className="w-4 h-4 text-[#1D4ED8]" />
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">การเคลื่อนไหว {chartDays} วันล่าสุด</h3>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">ยืมอุปกรณ์ vs เบิกวัสดุ (รวมใบงาน FM)</p>
            </div>
            <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700 rounded-lg p-0.5">
              {([7, 30] as const).map((d) => (
                <button key={d} onClick={() => setChartDays(d)}
                  className={cn("px-2.5 py-1 text-xs font-semibold rounded-md transition-all",
                    chartDays === d ? "bg-white dark:bg-gray-600 text-[#1D4ED8] shadow-sm" : "text-gray-500 dark:text-gray-400"
                  )}>
                  {d}ว
                </button>
              ))}
            </div>
            <button onClick={() => router.push("/movements")}
              className="flex items-center gap-1 text-xs font-semibold text-[#1D4ED8]">
              ดูทั้งหมด <ChevronRight className="w-3 h-3" />
            </button>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={weeklyData} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={{ borderRadius: "12px", border: "1px solid #e5e7eb", fontSize: "12px" }} />
              <Bar dataKey="ยืม" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="เบิก" fill="#FBBF24" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Recent activity */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl border border-amber-100 dark:border-amber-900/40 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Activity className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">กิจกรรมล่าสุด</h3>
          </div>
          <div className="space-y-3">
            {movementsLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="animate-pulse flex gap-3">
                    <div className="w-12 h-5 bg-gray-100 dark:bg-gray-700 rounded" />
                    <div className="flex-1 h-5 bg-gray-100 dark:bg-gray-700 rounded" />
                  </div>
                ))
              : filteredMovements.length > 0
              ? filteredMovements.slice(0, 8).map((m) => (
                  <div key={m.id} className="flex items-start gap-2.5">
                    <span className={cn("shrink-0 text-xs px-1.5 py-0.5 rounded-md font-medium", movementTypeColor[m.type] ?? "bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300")}>
                      {movementTypeLabel[m.type] ?? m.type}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-800 dark:text-gray-200 truncate">{m.itemName}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{formatRelative(m.createdAt)}</p>
                    </div>
                    <span className={cn("text-xs font-semibold shrink-0", m.quantityChange >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400")}>
                      {m.quantityChange >= 0 ? "+" : ""}{m.quantityChange}{m.unit ? ` ${m.unit}` : ""}
                    </span>
                  </div>
                ))
              : <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-8">ยังไม่มีกิจกรรม</p>
            }
          </div>
        </div>
      </div>
    </AppShell>
  );
}

// ── Reusable sub-components ─────────────────────────────────────────────────────
function ActionCard({
  icon, label, count, bg, urgent, onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  bg: string;
  urgent?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      onClick={onClick}
      className={`${bg} text-white rounded-2xl p-4 flex flex-col gap-2 active:scale-95 transition-all text-left w-full shadow-md ${urgent ? "ring-2 ring-offset-2 ring-offset-white dark:ring-offset-gray-900 ring-red-400 dark:ring-red-500/70" : ""}`}
    >
      <div className="flex items-center justify-between">
        <div className="w-9 h-9 rounded-xl bg-white/20 dark:bg-black/20 flex items-center justify-center shrink-0">
          {icon}
        </div>
        {urgent && <span className="w-2.5 h-2.5 bg-white rounded-full animate-pulse" />}
      </div>
      <div>
        <p className="text-3xl font-bold leading-none tracking-tight">{count}</p>
        <p className="text-xs font-medium text-white/80 mt-1 leading-tight">{label}</p>
      </div>
    </motion.button>
  );
}

function SummaryTile({
  label, value, icon, bg, iconBg, accent, onClick, urgent,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  bg: string;
  iconBg?: string;
  accent?: string;
  onClick: () => void;
  urgent?: boolean;
}) {
  const isUrgent = urgent && value !== "0";
  return (
    <button
      onClick={onClick}
      className={`${bg} ${accent ?? ""} rounded-2xl p-4 flex flex-col gap-3 active:scale-95 transition-all text-left w-full shadow-sm border ${isUrgent ? "border-red-300 dark:border-red-500/40" : "border-transparent dark:border-white/5"}`}
    >
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${iconBg ?? "bg-white/60 dark:bg-white/10"}`}>
        {icon}
      </div>
      <div>
        <p className={`text-2xl lg:text-3xl font-bold leading-none tracking-tight ${isUrgent ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"}`}>{value}</p>
        <p className="text-xs lg:text-sm text-gray-500 dark:text-gray-400 mt-1 leading-tight font-medium">{label}</p>
      </div>
    </button>
  );
}
