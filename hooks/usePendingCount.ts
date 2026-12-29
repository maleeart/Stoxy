import { useQuery } from "@tanstack/react-query";
import { getRequisitions } from "@/services/requisition.service";
import { getBorrowRecords } from "@/services/borrow.service";
import { getAuditSessions } from "@/services/audit.service";
import { getPendingCount as getAccessRequestCount } from "@/services/accessRequest.service";
import { getActiveFMWorkOrders } from "@/services/fm.service";
import { useInventoryItems } from "./useInventory";
import { useMemo } from "react";
import { isOverdue } from "@/lib/utils";

export function usePendingCount() {
  const { data: items = [] } = useInventoryItems();

  const { data: requisitions = [] } = useQuery({
    queryKey: ["requisitions", "all"],
    queryFn: getRequisitions,
    staleTime: 1000 * 60,
  });

  const { data: borrows = [] } = useQuery({
    queryKey: ["borrows", "all"],
    queryFn: () => getBorrowRecords(),
    staleTime: 1000 * 60,
  });

  const { data: auditSessions = [] } = useQuery({
    queryKey: ["audit_sessions"],
    queryFn: getAuditSessions,
    staleTime: 1000 * 60,
  });

  const { data: pendingAccessRequests = 0 } = useQuery({
    queryKey: ["access_requests", "pending_count"],
    queryFn: getAccessRequestCount,
    staleTime: 1000 * 60,
  });

  const { data: fmWorkOrders = [] } = useQuery({
    queryKey: ["fm_workorders", "active"],
    queryFn: getActiveFMWorkOrders,
    staleTime: 1000 * 60,
  });

  return useMemo(() => {
    const pendingReqs = requisitions.filter((r) => r.status === "pending").length;
    const pendingBorrows = borrows.filter((b) => b.status === "pending_approval").length;
    const overdue = borrows.filter(
      (b) => b.status === "borrowed" && isOverdue(b.expectedReturnDate)
    ).length;
    const lowStock = items.filter(
      (i) => (i.minStockLevel ?? 0) > 0 && i.quantityAvailable <= i.minStockLevel
    ).length;
    const pendingAudits = auditSessions.filter((s) => s.status === "pending_approval").length;
    const pendingFM = fmWorkOrders.filter((f) => f.status === "pending_review").length;

    return {
      pendingReqs,
      pendingBorrows,
      overdue,
      lowStock,
      pendingAudits,
      pendingAccessRequests,
      pendingFM,
      total: pendingReqs + pendingBorrows + overdue + lowStock + pendingAudits + pendingFM,
    };
  }, [requisitions, borrows, items, auditSessions, pendingAccessRequests, fmWorkOrders]);
}
