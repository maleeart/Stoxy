import type { FMWorkOrderStatus } from "@/types";

export interface LineGroupConfig {
  groupId: string;
  groupName: string;
  isActive: boolean;
  isEnabled: boolean;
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
}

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
