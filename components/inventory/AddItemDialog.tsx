"use client";

import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { X, Package, Loader2, ImagePlus, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useCreateInventoryItem, useInventoryItems } from "@/hooks/useInventory";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { generateItemCode } from "@/lib/utils";
import { getLocations, addLocation } from "@/services/locations.service";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { compressImages } from "@/lib/compress";
import { teamToWorkType } from "@/types";
import { useWorkTypes } from "@/hooks/useWorkTypes";

const DEFAULT_UNITS = ["อัน", "ชุด", "ตัว", "ม้วน", "เส้น", "แผ่น", "กล่อง", "ถุง", "คู่", "ชิ้น", "ขวด"];

async function getUnitOptions(): Promise<string[]> {
  const snap = await getDoc(doc(db, "settings", "units"));
  return snap.exists() ? (snap.data().items as string[]) : DEFAULT_UNITS;
}

const schema = z.object({
  name: z.string().min(2, "กรุณากรอกชื่ออุปกรณ์"),
  code: z.string().min(2, "กรุณากรอกรหัสอุปกรณ์"),
  brand: z.string().optional(),
  model: z.string().optional(),
  serialNumber: z.string().optional(),
  unit: z.string().optional(),
  workType: z.string().min(1, "กรุณาเลือกประเภทงาน"),
  categoryId: z.string().min(1, "กรุณาเลือกหมวดหมู่"),
  locationId: z.string().min(1, "กรุณาระบุสถานที่"),
  quantity: z.coerce.number().min(1, "จำนวนต้องมากกว่า 0"),
  minStockLevel: z.coerce.number().min(0),
  notes: z.string().optional(),
});

type FormData = z.infer<typeof schema>;

interface AddItemDialogProps {
  open: boolean;
  onClose: () => void;
}

const tabs = [
  { id: "basic", label: "ข้อมูลพื้นฐาน" },
  { id: "stock", label: "สต็อก & สถานที่" },
  { id: "photos", label: "รูปภาพ" },
];

const CATEGORY_LABEL: Record<string, string> = {
  meter: "มิเตอร์และเครื่องวัด",
  tools: "เครื่องมือช่าง",
  safety: "อุปกรณ์ PPE",
  electrical_parts: "อุปกรณ์ไฟฟ้า",
  hvac_parts: "อุปกรณ์ระบบปรับอากาศ",
  plumbing_parts: "อุปกรณ์ประปา",
  cable: "สายและท่อร้อยสาย",
  spareparts: "อะไหล่และวัสดุ",
};

const DEFAULT_VALUES = {
  code: "",
  workType: "งานไฟฟ้า",
  quantity: 1,
  minStockLevel: 1,
};

export function AddItemDialog({ open, onClose }: AddItemDialogProps) {
  const { inventoryWorkTypes } = useWorkTypes();
  const { stoxyUser } = useAuth();
  const [activeTab, setActiveTab] = useState("basic");
  const createItem = useCreateInventoryItem();
  const { data: items = [] } = useInventoryItems();
  const [locations, setLocations] = useState<string[]>([]);
  const [unitOptions, setUnitOptions] = useState<string[]>(DEFAULT_UNITS);
  const [prefixes, setPrefixes] = useState<Record<string, string>>({
    meter: "MTR", tools: "TLS", safety: "SFT",
    electrical_parts: "ELP", hvac_parts: "HVC", plumbing_parts: "PLB",
    cable: "CBL", spareparts: "SPR",
  });
  const [customLocation, setCustomLocation] = useState("");
  const [customLocationError, setCustomLocationError] = useState(false);
  const [customUnit, setCustomUnit] = useState("");
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<string[]>();

  useEffect(() => {
    getLocations().then(setLocations);
    getUnitOptions().then(setUnitOptions);
    getDoc(doc(db, "settings", "prefixes")).then((snap) => {
      if (snap.exists()) setPrefixes((p) => ({ ...p, ...snap.data() }));
    });
  }, []);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<FormData, unknown, FormData>({
    resolver: zodResolver(schema) as any,
    defaultValues: DEFAULT_VALUES,
  });

  // Reset form when dialog opens/closes
  useEffect(() => {
    if (open) {
      reset({
        ...DEFAULT_VALUES,
        workType: stoxyUser?.technicianTeam ? teamToWorkType(stoxyUser.technicianTeam) : "งานไฟฟ้า",
      });
      setActiveTab("basic");
      setCustomLocation("");
      setCustomLocationError(false);
      setCustomUnit("");
      setPhotoFiles([]);
      setPhotoPreviews([]);
    }
  }, [open, reset, stoxyUser?.technicianTeam]);

  const categoryId = watch("categoryId");
  const locationId = watch("locationId");
  const unitValue = watch("unit");

  // Auto-generate code when category changes
  useEffect(() => {
    if (!categoryId) return;
    const existingCodes = items.map((i) => i.code);
    setValue("code", generateItemCode(categoryId, existingCodes, prefixes));
  }, [categoryId, items, prefixes, setValue]);

  async function onSubmit(data: FormData) {
    const isDuplicate = items.some(
      (i) => i.code.trim().toLowerCase() === data.code.trim().toLowerCase()
    );
    if (isDuplicate) {
      toast.error("รหัสอุปกรณ์นี้ซ้ำกับอุปกรณ์อื่นในระบบ กรุณาเปลี่ยนรหัสใหม่");
      return;
    }

    // Guard: อื่นๆ but no custom text
    if (data.locationId === "__other__") {
      if (!customLocation.trim()) {
        setCustomLocationError(true);
        return;
      }
      const updated = await addLocation(customLocation.trim());
      setLocations(updated);
      data = { ...data, locationId: customLocation.trim() };
    }

    // Resolve custom unit
    const resolvedUnit = data.unit === "อื่นๆ" ? customUnit.trim() || undefined : data.unit || undefined;

    try {
      const images = photoFiles.length
        ? await compressImages(photoFiles)
        : [];
      await createItem.mutateAsync({
        ...data,
        unit: resolvedUnit,
        images,
        condition: "good" as const,
        requiresCalibration: false,
        requiresMaintenance: false,
        status: "available",
        quantityAvailable: data.quantity,
        quantityBorrowed: 0,
        quantityUnderRepair: 0,
        categoryName: CATEGORY_LABEL[data.categoryId] ?? data.categoryId,
        locationName: data.locationId,
        createdBy: stoxyUser?.uid ?? "",
      } as any);
      toast.success("เพิ่มอุปกรณ์สำเร็จ");
      onClose();
    } catch (e) {
      toast.error("เกิดข้อผิดพลาด กรุณาลองใหม่");
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, pointerEvents: "none" }}
          animate={{ opacity: 1, pointerEvents: "auto" }}
          exit={{ opacity: 0, pointerEvents: "none" }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
          onClick={onClose}
        >
          {/* Dialog */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 16 }}
            transition={{ type: "spring", duration: 0.3 }}
            className="relative bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col z-10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-800">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-[#1D4ED8] rounded-xl flex items-center justify-center">
                  <Package className="w-5 h-5 text-yellow-400" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                    เพิ่มอุปกรณ์ใหม่
                  </h2>
                  <p className="text-xs text-gray-500">กรอกข้อมูลอุปกรณ์และวัสดุ</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-gray-100 dark:border-gray-800 px-6">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
                    activeTab === t.id
                      ? "border-[#1D4ED8] text-[#1D4ED8] dark:border-yellow-400 dark:text-yellow-400"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Form */}
            <form
              onSubmit={(e) => e.preventDefault()}
              className="flex flex-col flex-1 overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                {/* Basic Tab */}
                {activeTab === "basic" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="col-span-2">
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          ชื่ออุปกรณ์ *
                        </label>
                        <input
                          {...register("name")}
                          className="input-field"
                          placeholder="เช่น มิเตอร์วัดกระแสไฟฟ้า"
                        />
                        {errors.name && (
                          <p className="text-xs text-red-500 mt-1">{errors.name.message}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          รหัสอุปกรณ์ *
                        </label>
                        <input
                          {...register("code")}
                          className="input-field font-mono"
                          placeholder="ELEC-00001"
                        />
                        {errors.code && (
                          <p className="text-xs text-red-500 mt-1">{errors.code.message}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          ยี่ห้อ
                        </label>
                        <input
                          {...register("brand")}
                          className="input-field"
                          placeholder="Fluke, Hioki..."
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          รุ่น
                        </label>
                        <input {...register("model")} className="input-field" placeholder="รุ่น..." />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          Serial Number
                        </label>
                        <input
                          {...register("serialNumber")}
                          className="input-field font-mono"
                          placeholder="SN..."
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          หน่วยนับ
                        </label>
                        <select {...register("unit")} className="input-field">
                          <option value="">— ไม่ระบุ —</option>
                          {unitOptions.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                        {unitValue === "อื่นๆ" && (
                          <input
                            value={customUnit}
                            onChange={(e) => setCustomUnit(e.target.value)}
                            className="input-field mt-2"
                            placeholder="ระบุหน่วย เช่น กิโลกรัม, ลิตร..."
                            autoFocus
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          ประเภทงาน / ระบบ *
                        </label>
                        <select {...register("workType")} className="input-field">
                          {inventoryWorkTypes.map((wt) => (
                            <option key={wt} value={wt}>{wt}</option>
                          ))}
                        </select>
                        {errors.workType && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.workType.message}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          หมวดหมู่ *
                        </label>
                        <select {...register("categoryId")} className="input-field">
                          <option value="">เลือกหมวดหมู่</option>
                          <optgroup label="— ยืม —">
                            <option value="meter">มิเตอร์และเครื่องวัด</option>
                            <option value="tools">เครื่องมือช่าง</option>
                            <option value="safety">อุปกรณ์ PPE</option>
                          </optgroup>
                          <optgroup label="— เบิก —">
                            <option value="electrical_parts">อุปกรณ์ไฟฟ้า</option>
                            <option value="hvac_parts">อุปกรณ์ระบบปรับอากาศ</option>
                            <option value="plumbing_parts">อุปกรณ์ประปา</option>
                            <option value="cable">สายและท่อร้อยสาย</option>
                            <option value="spareparts">อะไหล่และวัสดุ</option>
                          </optgroup>
                        </select>
                        {errors.categoryId && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.categoryId.message}
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* Photos Tab */}
                {activeTab === "photos" && (
                  <div className="space-y-3">
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                      รูปภาพอุปกรณ์ (ไม่บังคับ)
                    </label>
                    <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-6 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                      <ImagePlus className="w-7 h-7 text-gray-400" />
                      <span className="text-sm text-gray-500">แตะเพื่อเลือกรูป</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          setPhotoFiles((prev) => [...prev, ...files]);
                          setPhotoPreviews((prev) => [
                            ...(prev ?? []),
                            ...files.map((f) => URL.createObjectURL(f)),
                          ]);
                        }}
                      />
                    </label>
                    {photoPreviews && photoPreviews.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        {photoPreviews.map((src, i) => (
                          <div key={i} className="relative aspect-square">
                            <img src={src} className="w-full h-full object-cover rounded-xl" />
                            <button
                              type="button"
                              onClick={() => {
                                setPhotoFiles((p) => p.filter((_, j) => j !== i));
                                setPhotoPreviews((p) => (p ?? []).filter((_, j) => j !== i));
                              }}
                              className="absolute top-1 right-1 p-1 bg-black/50 rounded-full"
                            >
                              <Trash2 className="w-3 h-3 text-white" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Stock Tab */}
                {activeTab === "stock" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          จำนวน *
                        </label>
                        <input
                          type="number"
                          {...register("quantity")}
                          className="input-field"
                          min={1}
                        />
                        {errors.quantity && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.quantity.message}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                          ขั้นต่ำ (แจ้งเตือน)
                        </label>
                        <input
                          type="number"
                          {...register("minStockLevel")}
                          className="input-field"
                          min={0}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                        สถานที่จัดเก็บ *
                      </label>
                      <select {...register("locationId")} className="input-field">
                        <option value="">เลือกสถานที่</option>
                        {locations.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                        <option value="__other__">+ อื่นๆ (ระบุเอง)</option>
                      </select>
                      {locationId === "__other__" && (
                        <>
                          <input
                            value={customLocation}
                            onChange={(e) => { setCustomLocation(e.target.value); setCustomLocationError(false); }}
                            className={`input-field mt-2 ${customLocationError ? "border-red-400" : ""}`}
                            placeholder="ระบุสถานที่ใหม่..."
                            autoFocus
                          />
                          {customLocationError && (
                            <p className="text-xs text-red-500 mt-1">กรุณาระบุสถานที่</p>
                          )}
                        </>
                      )}
                      {errors.locationId && locationId !== "__other__" && (
                        <p className="text-xs text-red-500 mt-1">
                          {errors.locationId.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                        หมายเหตุ
                      </label>
                      <textarea
                        {...register("notes")}
                        rows={3}
                        className="input-field resize-none"
                        placeholder="รายละเอียดเพิ่มเติม..."
                      />
                    </div>
                  </div>
                )}

              </div>

              {/* Footer */}
              <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100 dark:border-gray-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 rounded-xl hover:bg-gray-200 transition-colors"
                >
                  ยกเลิก
                </button>
                <div className="flex gap-2">
                  {activeTab !== "basic" && (
                    <button
                      type="button"
                      onClick={() => setActiveTab(activeTab === "photos" ? "stock" : "basic")}
                      className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 rounded-xl hover:bg-gray-200 transition-colors"
                    >
                      ย้อนกลับ
                    </button>
                  )}
                  {activeTab !== "photos" ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab(activeTab === "basic" ? "stock" : "photos")}
                      className="px-4 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-xl hover:bg-blue-700 transition-colors"
                    >
                      ถัดไป
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSubmit(onSubmit)}
                      disabled={createItem.isPending}
                      className="flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#1D4ED8] text-white rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-60"
                    >
                      {createItem.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                      บันทึกอุปกรณ์
                    </button>
                  )}
                </div>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
