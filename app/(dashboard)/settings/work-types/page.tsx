"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/hooks/useAuth";
import {
  WORK_TYPES_QUERY_KEY,
  saveConfiguredFMWorkTypes,
  useWorkTypes,
} from "@/hooks/useWorkTypes";
import {
  isSameWorkCategory,
  normalizeToFMWorkType,
  teamToWorkType,
} from "@/types";
import { ArrowLeft, Layers, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";

export default function WorkTypesSettingsPage() {
  const { stoxyUser } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const isAdmin = stoxyUser?.role === "admin" || stoxyUser?.role === "manager";
  const { fmWorkTypes } = useWorkTypes();
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleAdd() {
    const raw = input.trim();
    if (!raw) return;
    const normalized = normalizeToFMWorkType(raw);
    if (fmWorkTypes.some((existing) => isSameWorkCategory(existing, normalized))) {
      toast.error("มีประเภทงานนี้อยู่แล้ว");
      return;
    }
    const updated = [...fmWorkTypes, normalized];
    setSaving(true);
    try {
      await saveConfiguredFMWorkTypes(updated);
      await qc.invalidateQueries({ queryKey: WORK_TYPES_QUERY_KEY });
      setInput("");
      toast.success(`เพิ่ม "${normalized}" แล้ว`);
    } catch {
      toast.error("เกิดข้อผิดพลาดในการบันทึก");
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(name: string) {
    if (fmWorkTypes.length <= 1) {
      toast.error("ต้องมีประเภทงานอย่างน้อย 1 รายการ");
      return;
    }
    const updated = fmWorkTypes.filter((wt) => wt !== name);
    setSaving(true);
    try {
      await saveConfiguredFMWorkTypes(updated);
      await qc.invalidateQueries({ queryKey: WORK_TYPES_QUERY_KEY });
      toast.success(`ลบ "${name}" แล้ว`);
    } catch {
      toast.error("เกิดข้อผิดพลาดในการลบ");
    } finally {
      setSaving(false);
    }
  }

  const previewFM = input.trim() ? normalizeToFMWorkType(input.trim()) : "";
  const previewInv = input.trim() ? teamToWorkType(input.trim()) : "";

  return (
    <AppShell title="ประเภทงาน (FM & คลัง)">
      <div className="max-w-lg mx-auto">
        <button
          onClick={() => router.push("/settings")}
          className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-white mb-5"
        >
          <ArrowLeft className="w-4 h-4" /> ตั้งค่า
        </button>

        <div className="mb-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            จัดการประเภทงานสำหรับใบงาน FM (รูปแบบ &ldquo;ระบบ...&rdquo;) และเชื่อมกับคลังอุปกรณ์ / รายงาน (&ldquo;งาน...&rdquo;) อัตโนมัติ
          </p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#1D4ED8]" />
            <h2 className="font-semibold text-gray-900 dark:text-white">
              ประเภทงานทั้งหมด ({fmWorkTypes.length})
            </h2>
          </div>

          <div className="space-y-2">
            <AnimatePresence>
              {fmWorkTypes.map((wt) => {
                const invLabel = teamToWorkType(wt);
                return (
                  <motion.div
                    key={wt}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl"
                  >
                    <div className="min-w-0 flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">
                        {wt}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-[#1D4ED8] dark:text-blue-300">
                        คลัง/รายงาน: {invLabel}
                      </span>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleRemove(wt)}
                        disabled={saving || fmWorkTypes.length <= 1}
                        title={fmWorkTypes.length <= 1 ? "ต้องมีอย่างน้อย 1 ประเภทงาน" : "ลบประเภทงาน"}
                        className="text-gray-300 hover:text-red-500 transition-colors disabled:opacity-30 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          {isAdmin && (
            <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-2">
              <div className="flex gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAdd()}
                  placeholder="เช่น ระบบซ่อมอาคาร, ระบบสุขาภิบาล, ระบบสื่อสาร..."
                  className="flex-1 px-3 py-2 text-sm border border-gray-200 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                />
                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={!input.trim() || saving}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors shrink-0"
                >
                  <Plus className="w-4 h-4" /> เพิ่ม
                </button>
              </div>
              {input.trim() && (
                <p className="text-xs text-gray-500 dark:text-gray-400 px-1">
                  ตัวอย่างที่จะบันทึก — ใบงาน FM:{" "}
                  <span className="font-semibold text-gray-800 dark:text-gray-200">{previewFM}</span>
                  {" · "}คลังอุปกรณ์:{" "}
                  <span className="font-semibold text-[#1D4ED8] dark:text-blue-300">{previewInv}</span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
