// ============================================================
// STOXY - Core TypeScript Types
// ============================================================

import { Timestamp } from "firebase/firestore";

// ── User & Auth ──────────────────────────────────────────────
export type UserRole = "admin" | "manager" | "supervisor" | "staff" | "viewer" | "guest";

export type EmployeeType = "employee" | "contractor";

export const TECHNICIAN_TEAMS = [
  "ทีมช่างไฟฟ้า",
  "ทีมช่างประปา",
  "ทีมช่างปรับอากาศ",
] as const;
export type TechnicianTeam = (typeof TECHNICIAN_TEAMS)[number];

export const FM_WORK_TYPE_OPTIONS = [
  "ระบบไฟฟ้า",
  "ระบบปรับอากาศ",
  "ระบบประปา",
  "ระบบ PM",
  "งานทั่วไป / อื่นๆ",
] as const;
export type FMWorkTypeOption = (typeof FM_WORK_TYPE_OPTIONS)[number];

export const WORK_TYPE_OPTIONS = [
  "งานไฟฟ้า",
  "งานระบบปรับอากาศ",
  "งานประปา",
  "งานระบบ PM",
  "งานทั่วไป / อื่นๆ",
] as const;
export type InventoryWorkType = (typeof WORK_TYPE_OPTIONS)[number];

function extractWorkSuffix(raw: string): string {
  return raw
    .replace(/^(ทีมช่าง|งานระบบ|ระบบ|งาน)/, "")
    .trim();
}

export function normalizeToFMWorkType(teamOrWorkType?: string | null): string {
  const raw = (teamOrWorkType || "").trim();
  if (!raw) return "ระบบไฟฟ้า";
  if (raw.includes("ปรับอากาศ") || raw.includes("แอร์")) return "ระบบปรับอากาศ";
  if (raw.includes("ประปา")) return "ระบบประปา";
  if (raw.includes("ไฟฟ้า")) return "ระบบไฟฟ้า";
  if (raw.toUpperCase().includes("PM") || raw.includes("บำรุงรักษาเชิงป้องกัน")) return "ระบบ PM";
  if (raw.includes("ทั่วไป") || raw.includes("อื่นๆ")) return "งานทั่วไป / อื่นๆ";
  if (raw.startsWith("ระบบ")) return raw;
  const suffix = extractWorkSuffix(raw);
  return suffix ? `ระบบ${suffix}` : raw;
}

export function teamToWorkType(teamOrWorkType?: string | null): string {
  const raw = (teamOrWorkType || "").trim();
  if (!raw) return "งานไฟฟ้า";
  if (raw.includes("ปรับอากาศ") || raw.includes("แอร์")) return "งานระบบปรับอากาศ";
  if (raw.includes("ประปา")) return "งานประปา";
  if (raw.includes("ไฟฟ้า")) return "งานไฟฟ้า";
  if (raw.toUpperCase().includes("PM") || raw.includes("บำรุงรักษาเชิงป้องกัน")) return "งานระบบ PM";
  if (raw.includes("ทั่วไป") || raw.includes("อื่นๆ")) return "งานทั่วไป / อื่นๆ";
  const suffix = extractWorkSuffix(raw);
  return suffix ? `งาน${suffix}` : raw;
}

export function workTypeToTeam(workType?: string | null): string {
  const raw = (workType || "").trim();
  if (!raw) return "ทีมช่างไฟฟ้า";
  if (raw.includes("ปรับอากาศ") || raw.includes("แอร์")) return "ทีมช่างปรับอากาศ";
  if (raw.includes("ประปา")) return "ทีมช่างประปา";
  if (raw.includes("ไฟฟ้า")) return "ทีมช่างไฟฟ้า";
  if (raw.toUpperCase().includes("PM") || raw.includes("บำรุงรักษาเชิงป้องกัน")) return "ทีมช่างไฟฟ้า";
  const suffix = extractWorkSuffix(raw);
  return suffix ? `ทีมช่าง${suffix}` : raw;
}

export function isSameWorkCategory(a?: string | null, b?: string | null): boolean {
  return teamToWorkType(a) === teamToWorkType(b);
}

export function getItemWorkType(item?: { workType?: string } | null): string {
  return teamToWorkType(item?.workType);
}

export interface StoxyUser {
  uid: string;
  email: string;
  displayName: string;
  nickname?: string;
  photoURL?: string;
  role: UserRole;
  department: string;
  employeeType?: EmployeeType;
  employeeId?: string;
  phone?: string;
  technicianTeam?: string;
  isActive: boolean;
  profileCompleted?: boolean;
  accessRequested?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AccessRequest {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  department: string;
  employeeType?: EmployeeType;
  status: "pending" | "approved" | "rejected";
  createdAt: Timestamp;
  reviewedAt?: Timestamp;
  reviewedBy?: string;
}

// ── Category ─────────────────────────────────────────────────
export interface Category {
  id: string;
  name: string;
  nameEn?: string;
  icon?: string;
  color?: string;
  parentId?: string;
  description?: string;
  createdAt: Timestamp;
}

// ── Location ─────────────────────────────────────────────────
export interface Location {
  id: string;
  name: string;
  code: string;
  description?: string;
  building?: string;
  floor?: string;
  zone?: string;
}

// ── Item Status ───────────────────────────────────────────────
export type ItemStatus =
  | "available"
  | "borrowed"
  | "under_repair"
  | "calibrating"
  | "disposed"
  | "lost";

export type ItemCondition = "excellent" | "good" | "fair" | "poor" | "broken";

// ── Inventory Item ────────────────────────────────────────────
export interface InventoryItem {
  id: string;
  // Identification
  code: string; // e.g. ELEC-001
  name: string;
  nameEn?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  qrCode?: string;
  barcode?: string;
  // Classification
  workType?: string; // e.g. งานไฟฟ้า, งานระบบปรับอากาศ, งานประปา
  categoryId: string;
  categoryName?: string;
  tags?: string[];
  // Location
  locationId: string;
  locationName?: string;
  // Stock
  unit?: string;        // หน่วยนับ เช่น ชิ้น, อัน, ม้วน, เมตร
  quantity: number;
  quantityAvailable: number;
  quantityBorrowed: number;
  quantityUnderRepair: number;
  minStockLevel: number;
  // Status
  status: ItemStatus;
  condition: ItemCondition;
  // Purchase
  purchaseDate?: Timestamp;
  purchasePrice?: number;
  supplier?: string;
  warranty?: {
    expiryDate: Timestamp;
    provider?: string;
    notes?: string;
  };
  // Specifications
  specifications?: Record<string, string>;
  // Media
  images?: string[]; // Firebase Storage URLs
  attachments?: Attachment[];
  // Calibration
  requiresCalibration: boolean;
  calibration?: {
    lastDate?: Timestamp;
    nextDate?: Timestamp;
    interval?: number; // days
    certificateUrl?: string;
  };
  // Maintenance
  requiresMaintenance: boolean;
  maintenance?: {
    lastDate?: Timestamp;
    nextDate?: Timestamp;
    interval?: number; // days
  };
  // Meta
  notes?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ── Attachment ────────────────────────────────────────────────
export interface Attachment {
  id: string;
  name: string;
  url: string;
  type: string;
  size: number;
  uploadedBy: string;
  uploadedAt: Timestamp;
}

// ── Borrow / Return ───────────────────────────────────────────
export type BorrowStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "borrowed"
  | "return_pending"
  | "returned"
  | "overdue"
  | "lost";

export interface BorrowRecord {
  id: string;
  // Item
  itemId: string;
  itemCode: string;
  itemName: string;
  quantity: number;
  // Borrower
  borrowerId: string;
  borrowerName: string;
  borrowerDepartment: string;
  borrowerPhone?: string;
  // Purpose
  purpose: string;
  projectCode?: string;
  // Dates
  borrowDate: Timestamp;
  expectedReturnDate: Timestamp;
  actualReturnDate?: Timestamp;
  // Approval
  status: BorrowStatus;
  approvedBy?: string;
  approvedAt?: Timestamp;
  rejectionReason?: string;
  // Photos
  borrowPhotos?: string[];
  // Return condition
  returnCondition?: ItemCondition;
  returnNotes?: string;
  returnPhotos?: string[];
  // Documents
  signatureUrl?: string;
  pdfUrl?: string;
  // Meta
  notes?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ── Stock Movement ────────────────────────────────────────────
export type MovementType =
  | "borrow"
  | "return"
  | "adjustment_in"
  | "adjustment_out"
  | "transfer"
  | "disposal"
  | "purchase"
  | "maintenance_out"
  | "maintenance_in"
  | "lost"
  | "requisition";

export interface StockMovement {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  type: MovementType;
  quantityBefore: number;
  quantityChange: number;
  quantityAfter: number;
  unit?: string;
  referenceId?: string; // borrowId, adjustmentId etc.
  referenceType?: string;
  reason?: string;
  performedBy: string;
  performedByName: string;
  subjectName?: string; // ผู้ยืม / ผู้เบิก
  createdAt: Timestamp;
}

// ── Stock Adjustment ──────────────────────────────────────────
export type AdjustmentType = "addition" | "reduction" | "write_off" | "transfer";

export interface StockAdjustment {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  type: AdjustmentType;
  quantityBefore: number;
  quantityAdjusted: number;
  quantityAfter: number;
  reason: string;
  attachments?: Attachment[];
  status: "pending" | "approved" | "rejected";
  approvedBy?: string;
  approvedAt?: Timestamp;
  createdBy: string;
  createdAt: Timestamp;
}

// ── Maintenance ───────────────────────────────────────────────
export type MaintenanceType = "preventive" | "corrective" | "inspection";
export type MaintenanceStatus =
  | "scheduled"
  | "in_progress"
  | "completed"
  | "cancelled";

export interface MaintenanceRecord {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  type: MaintenanceType;
  status: MaintenanceStatus;
  scheduledDate: Timestamp;
  startDate?: Timestamp;
  completedDate?: Timestamp;
  technician?: string;
  description: string;
  workPerformed?: string;
  cost?: number;
  parts?: string[];
  photos?: string[];
  nextScheduledDate?: Timestamp;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ── Calibration ───────────────────────────────────────────────
export type CalibrationStatus = "scheduled" | "in_progress" | "completed" | "overdue";

export interface CalibrationRecord {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  status: CalibrationStatus;
  scheduledDate: Timestamp;
  completedDate?: Timestamp;
  expiryDate?: Timestamp;
  calibratedBy?: string;
  lab?: string;
  certificateNumber?: string;
  certificateUrl?: string;
  result?: "pass" | "fail" | "conditional";
  notes?: string;
  cost?: number;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ── Audit ─────────────────────────────────────────────────────
export type AuditStatus = "draft" | "in_progress" | "pending_approval" | "completed" | "cancelled";

export interface AuditSession {
  id: string;
  name: string;
  description?: string;
  status: AuditStatus;
  locationIds: string[];
  categoryIds?: string[];
  assignedUsers: string[];
  startDate: Timestamp;
  endDate?: Timestamp;
  items?: AuditItem[];
  summary?: AuditSummary;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  rejectedReason?: string;
  rejectedBy?: string;
  rejectedByName?: string;
  rejectedAt?: Timestamp;
}

export interface AuditItem {
  itemId: string;
  itemCode: string;
  itemName: string;
  expectedQuantity: number;
  actualQuantity?: number;
  status: "pending" | "scanned" | "mismatch" | "missing";
  scannedBy?: string;
  scannedAt?: Timestamp;
  notes?: string;
}

export interface AuditSummary {
  totalItems: number;
  scannedItems: number;
  matchedItems: number;
  mismatchItems: number;
  missingItems: number;
}

// ── FM Work Order (ใบแจ้งงานซ่อม) ──────────────────────────────
export type FMWorkOrderStatus =
  | "pending"
  | "waiting_parts"
  | "pending_review"
  | "completed"
  | "rejected"
  | "cancelled";

export interface FMWorkOrderItem {
  itemId: string;
  itemCode: string;
  itemName: string;
  quantity: number;
  unit?: string;
  notes?: string;
}

export interface FMWorkOrder {
  id: string;
  workOrderNumber: string;
  workType?: string;
  requestDate: Timestamp;
  useDate?: Timestamp;
  requesterName: string;
  requesterDepartment: string;
  requesterEmail?: string;
  requesterPhone?: string;
  coordinatorName?: string;
  coordinatorPhone?: string;
  title: string;
  description?: string;
  location: string;
  attachmentUrl?: string;
  attachmentName?: string;
  images?: string[];
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  assignedDepartment?: string;
  assignedPhone?: string;
  assignedEmail?: string;
  assignorName?: string;
  assignedDate?: Timestamp;
  items?: FMWorkOrderItem[];
  status: FMWorkOrderStatus;
  completedWithoutItems?: boolean;
  stockReturned?: boolean;
  stockReturnedAt?: Timestamp;
  stockReturnedBy?: string;
  stockReturnedByName?: string;
  waitingPartsReason?: string;
  repDocNumber?: string;
  waitingPartsBy?: string;
  waitingPartsByName?: string;
  waitingPartsAt?: Timestamp;
  submittedBy?: string;
  submittedByName?: string;
  submittedAt?: Timestamp;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: Timestamp;
  rejectedReason?: string;
  completionDetails?: string;
  completionImages?: string[];
  completedAt?: Timestamp;
  completedBy?: string;
  completedByName?: string;
  requesterSignatureUrl?: string;
  requesterSignedName?: string;
  requesterEmployeeId?: string;
  requesterSignedAt?: Timestamp;
  notes?: string;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

// ── Notification ──────────────────────────────────────────────
export type NotificationType =
  | "low_stock"
  | "overdue_borrow"
  | "calibration_due"
  | "maintenance_due"
  | "approval_required"
  | "approval_result"
  | "return_reminder";

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  referenceId?: string;
  referenceType?: string;
  isRead: boolean;
  createdAt: Timestamp;
}

// ── Dashboard ─────────────────────────────────────────────────
export interface DashboardStats {
  totalItems: number;
  totalQuantity: number;
  availableQuantity: number;
  borrowedQuantity: number;
  underRepairQuantity: number;
  lowStockCount: number;
  calibrationDueCount: number;
  maintenanceDueCount: number;
  pendingApprovalsCount: number;
  overdueCount: number;
}

// ── Table / Filter ────────────────────────────────────────────
export interface PaginationState {
  pageIndex: number;
  pageSize: number;
}

export interface SortingState {
  id: string;
  desc: boolean;
}

export interface FilterState {
  search?: string;
  categoryId?: string;
  locationId?: string;
  status?: ItemStatus;
  condition?: ItemCondition;
  dateFrom?: Date;
  dateTo?: Date;
}

// ── API Response ──────────────────────────────────────────────
export interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
}
