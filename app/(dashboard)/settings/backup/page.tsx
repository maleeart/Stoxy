"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Database, Download, Loader2, ShieldCheck, Clock } from "lucide-react";
import { toast } from "sonner";

interface BackupMeta {
  lastBackupAt?: string;
  lastBackupBy?: string;
  counts?: Record<string, number>;
}

const COLLECTION_LABELS: Record<string, string> = {
  fm_workorders: "ใบงาน FM",
  inventory_items: "รายการคลังอุปกรณ์",
  borrow_records: "ประวัติยืม-คืน",
  requisitions: "คำขอเบิกอุปกรณ์",
  stock_movements: "ความเคลื่อนไหวสต็อก",
  settings: "การตั้งค่าระบบ",
  line_groups: "กลุ่ม LINE",
  users: "ผู้ใช้งาน",
};

export default function BackupSettingsPage() {
  const { stoxyUser, firebaseUser } = useAuth();
  const router = useRouter();
  const isAdmin = stoxyUser?.role === "admin" || stoxyUser?.role === "manager";

  const [meta, setMeta] = useState<BackupMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [downloading, setDownloading] = useState(false);

  const loadMeta = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingMeta(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/settings/backup?meta=1", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data?.ok) setMeta(data.meta);
    } catch {
      // ignore
    } finally {
      setLoadingMeta(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (firebaseUser && isAdmin) loadMeta();
    else setLoadingMeta(false);
  }, [firebaseUser, isAdmin, loadMeta]);

  async function handleDownloadBackup() {
    if (!firebaseUser) return;
    setDownloading(true);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch("/api/settings/backup", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("ดาวน์โหลดไม่สำเร็จ");

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || `stoxy-backup-${new Date().toISOString().slice(0, 10)}.json`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success(`สำรองข้อมูลเรียบร้อย (${filename})`);
      loadMeta();
    } catch (err: any) {
      toast.error(err?.message || "ไม่สามารถสำรองข้อมูลได้");
    } finally {
      setDownloading(false);
    }
  }

  if (!isAdmin) {
    return (
      <AppShell title="สำรองข้อมูลระบบ">
        <div className="text-center py-24 text-gray-400">เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น</div>
      </AppShell>
    );
  }

  return (
    <AppShell title="สำรองข้อมูลระบบ (Backup)">
      <div className="max-w-2xl mx-auto space-y-5 pb-16">
        <button
          onClick={() => router.push("/settings")}
          className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" /> ตั้งค่า
        </button>

        <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#1D4ED8] flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-white">
                  สำรองข้อมูลฐานข้อมูล Stoxy (.json)
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  ส่งออกข้อมูลทั้งหมด (ใบงาน FM, คลังอุปกรณ์, ประวัติยืม/เบิก, การตั้งค่า) เก็บไว้เป็นไฟล์ Snapshot
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadBackup}
              disabled={downloading}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[#1D4ED8] hover:bg-blue-700 text-white rounded-xl transition-colors disabled:opacity-50 shadow-sm"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {downloading ? "กำลังสร้างไฟล์..." : "ดาวน์โหลดไฟล์สำรองข้อมูล"}
            </button>
          </div>

          <div className="pt-3 border-t border-gray-100 dark:border-gray-800">
            {loadingMeta ? (
              <p className="text-xs text-gray-400">กำลังตรวจสอบประวัติการสำรองข้อมูล...</p>
            ) : meta?.lastBackupAt ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                  <Clock className="w-4 h-4" />
                  <span>
                    สำรองข้อมูลล่าสุด:{" "}
                    {new Date(meta.lastBackupAt).toLocaleString("th-TH", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    (โดย {meta.lastBackupBy || "admin"})
                  </span>
                </div>
                {meta.counts && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {Object.entries(meta.counts).map(([key, count]) => (
                      <div
                        key={key}
                        className="rounded-xl bg-gray-50 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700 px-3 py-2"
                      >
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                          {COLLECTION_LABELS[key] || key}
                        </p>
                        <p className="text-sm font-bold text-gray-900 dark:text-white">
                          {count.toLocaleString()} รายการ
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-gray-400">ยังไม่มีประวัติการสำรองข้อมูลในระบบ</p>
            )}
          </div>
        </div>

        <div className="bg-blue-50/70 dark:bg-blue-950/20 rounded-2xl border border-blue-200/70 dark:border-blue-900/50 p-4 space-y-2 text-xs text-blue-900 dark:text-blue-200">
          <p className="font-bold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
            คำแนะนำการตั้งสำรองข้อมูลอัตโนมัติ (สัปดาห์ละ 1 ครั้ง)
          </p>
          <p className="leading-relaxed text-blue-800/90 dark:text-blue-300/90">
            API <code className="px-1 py-0.5 rounded bg-white/70 dark:bg-gray-900 font-mono">/api/settings/backup</code> รองรับการเรียกด้วย{" "}
            <code className="px-1 py-0.5 rounded bg-white/70 dark:bg-gray-900 font-mono">CRON_SECRET</code> เพื่อนำไปตั้ง GitHub Actions เก็บไฟล์ Snapshot ขึ้น Artifact หรือ Google Drive อัตโนมัติทุกสัปดาห์ได้ครับ
          </p>
        </div>
      </div>
    </AppShell>
  );
}
