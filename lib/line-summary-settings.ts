import type { FMWorkOrderStatus } from "@/types";

export interface LineGroupConfig {
  groupId: string;
  groupName: string;
  isActive: boolean;
  isEnabled: boolean;
  receiveMode?: "both" | "morning" | "evening";
  workTypesFilter: string[];
  lastMorningSentDate?: string;
  lastEveningSentDate?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface LineSummarySettings {
  enabled: boolean;
  morningEnabled: boolean;
  morningTime: string;
  morningTitle: string;
  morningStatuses: FMWorkOrderStatus[];
  morningMaxItems: number;
  eveningEnabled: boolean;
  eveningTime: string;
  eveningTitle: string;
  eveningStatuses: FMWorkOrderStatus[];
  includeWorkTypeBreakdown: boolean;
  workTypesFilter?: string[];
  showActionButton: boolean;
  buttonLabel: string;
  appBaseUrl: string;
  customFooterNote: string;
  activeDays?: number[];
  morningDays?: number[];
  eveningDays?: number[];
  holidayDates?: string[];
  skipThaiHolidays?: boolean;
  bypassDates?: string[];
  webhookForwardEnabled?: boolean;
  webhookForwardUrls?: string[];
}

export const WEEKDAY_OPTIONS: Array<{ value: number; short: string; label: string }> = [
  { value: 1, short: "จ.", label: "จันทร์" },
  { value: 2, short: "อ.", label: "อังคาร" },
  { value: 3, short: "พ.", label: "พุธ" },
  { value: 4, short: "พฤ.", label: "พฤหัสบดี" },
  { value: 5, short: "ศ.", label: "ศุกร์" },
  { value: 6, short: "ส.", label: "เสาร์" },
  { value: 0, short: "อา.", label: "อาทิตย์" },
];

export const DEFAULT_LINE_SUMMARY_SETTINGS: LineSummarySettings = {
  enabled: true,
  morningEnabled: true,
  morningTime: "08:30",
  morningTitle: "แจ้งเตือนใบงาน FM ประจำเช้า",
  morningStatuses: ["pending"],
  morningMaxItems: 15,
  eveningEnabled: true,
  eveningTime: "17:00",
  eveningTitle: "สรุปใบงาน FM ประจำวัน",
  eveningStatuses: ["pending", "waiting_parts", "pending_review"],
  includeWorkTypeBreakdown: true,
  showActionButton: true,
  buttonLabel: "ดูรายละเอียดใบงาน FM",
  appBaseUrl: "",
  customFooterNote: "",
  activeDays: [0, 1, 2, 3, 4, 5, 6],
  holidayDates: [],
  skipThaiHolidays: true,
  bypassDates: [],
  webhookForwardEnabled: true,
  webhookForwardUrls: [],
};

export const FM_STATUS_OPTIONS: Array<{
  value: FMWorkOrderStatus;
  label: string;
  shortLabel: string;
  bgHex: string;
  textHex: string;
}> = [
  { value: "pending", label: "รอดำเนินการ", shortLabel: "รอดำเนินการ", bgHex: "#FEF3C7", textHex: "#B45309" },
  { value: "waiting_parts", label: "รอของ / จัดซื้อ", shortLabel: "รอของ", bgHex: "#FFEDD5", textHex: "#C2410C" },
  { value: "pending_review", label: "รอตรวจสอบ", shortLabel: "รอตรวจสอบ", bgHex: "#F3E8FF", textHex: "#7E22CE" },
  { value: "completed", label: "เสร็จสิ้น", shortLabel: "เสร็จสิ้น", bgHex: "#D1FAE5", textHex: "#047857" },
  { value: "rejected", label: "ส่งกลับแก้ไข", shortLabel: "ส่งกลับ", bgHex: "#FFE4E6", textHex: "#BE123C" },
];

export function getFMStatusActionTimestamp(w: {
  status?: string;
  createdAt?: unknown;
  requestDate?: unknown;
  waitingPartsAt?: unknown;
  submittedAt?: unknown;
  completedAt?: unknown;
  approvedAt?: unknown;
  updatedAt?: unknown;
}): unknown {
  switch (w.status) {
    case "pending":
      return w.createdAt || w.requestDate;
    case "waiting_parts":
      return w.waitingPartsAt || w.updatedAt || w.createdAt || w.requestDate;
    case "pending_review":
      return w.submittedAt || w.updatedAt || w.createdAt || w.requestDate;
    case "completed":
      return w.completedAt || w.approvedAt || w.updatedAt || w.createdAt || w.requestDate;
    case "rejected":
      return w.approvedAt || w.updatedAt || w.createdAt || w.requestDate;
    default:
      return w.updatedAt || w.createdAt || w.requestDate;
  }
}
