"use client";

import { formatDate } from "@/lib/utils";
import { teamToWorkType, type FMWorkOrder, type FMWorkOrderStatus } from "@/types";
import {
  FM_STATUS_OPTIONS,
  type LineGroupConfig,
  type LineSummarySettings,
} from "@/lib/line-summary-settings";

export interface LinePreviewData {
  statusCounts: Record<string, number>;
  newTodayCount: number;
  completedTodayCount: number;
  statusesToShow: FMWorkOrderStatus[];
  matchingOrders: FMWorkOrder[];
  displayOrders: FMWorkOrder[];
  activeSections: Array<{
    stMeta: (typeof FM_STATUS_OPTIONS)[number];
    orders: FMWorkOrder[];
    displayOrders: FMWorkOrder[];
  }>;
  filterSubtitle: string;
}

interface LineSummaryPreviewProps {
  previewMode: "morning" | "evening";
  selectedGroup: LineGroupConfig | null;
  previewData: LinePreviewData;
  settings: LineSummarySettings;
}

export function LineSummaryPreview({
  previewMode,
  selectedGroup,
  previewData,
  settings,
}: LineSummaryPreviewProps) {
  const renderOrderCard = (w: FMWorkOrder) => {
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

  return (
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
            Stoxy FM &rarr; {selectedGroup?.groupName || "กลุ่มตัวอย่าง"}
          </span>
        </div>
        <span className="text-[11px] text-white/90 shrink-0">
          {previewMode === "morning" ? settings.morningTime : settings.eveningTime} น.
        </span>
      </div>

      {/* Flex Bubble / Carousel */}
      {!isCarousel ? (
        <div className="rounded-2xl overflow-hidden shadow-md bg-white text-gray-900 border border-blue-900/10">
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

          <div className="p-3.5 space-y-3 bg-white">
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
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-blue-100/90 px-1">
            <span>เลื่อนซ้าย-ขวาเพื่อดูแยกตามสถานะ</span>
            <span className="font-semibold bg-white/15 px-2 py-0.5 rounded-full">
              {previewData.activeSections.length} การ์ด
            </span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory">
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
      )}
    </div>
  );
}
