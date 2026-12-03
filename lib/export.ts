import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { getItemWorkType, type InventoryItem, type BorrowRecord, type StockMovement, type AuditSession, type AuditItem, type FMWorkOrder } from "@/types";
import type { Requisition } from "@/services/requisition.service";

// Load & register Sarabun (Thai) font into a jsPDF instance
async function createDocWithThaiFont(orientation: "portrait" | "landscape" = "portrait"): Promise<jsPDF> {
  const doc = new jsPDF({ orientation });
  try {
    const res = await fetch("/fonts/Sarabun-Regular.ttf");
    const buf = await res.arrayBuffer();
    const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
    doc.addFileToVFS("Sarabun-Regular.ttf", b64);
    doc.addFont("Sarabun-Regular.ttf", "Sarabun", "normal");
    doc.addFont("Sarabun-Regular.ttf", "Sarabun", "bold");
    doc.setFont("Sarabun");
  } catch {
    // fallback to helvetica if font fails to load
  }
  return doc;
}

async function fetchImageAsBase64(url: string): Promise<string | null> {
  try {
    if (url.startsWith("data:")) return url;
    const res = await fetch(url);
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function getImageDimensions(b64: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve({ width: 0, height: 0 });
      return;
    }
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = b64;
  });
}

async function renderContainedImage(
  doc: jsPDF,
  urlOrB64: string,
  boxX: number,
  boxY: number,
  maxW: number,
  maxH: number
): Promise<void> {
  try {
    const b64 = await fetchImageAsBase64(urlOrB64);
    if (!b64) return;

    // Fill empty background with white
    doc.setFillColor(255, 255, 255);
    doc.rect(boxX, boxY, maxW, maxH, "F");

    const dims = await getImageDimensions(b64);
    if (!dims.width || !dims.height) {
      const fmt = b64.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(b64, fmt, boxX, boxY, maxW, maxH);
      return;
    }

    const imgAspect = dims.width / dims.height;
    const boxAspect = maxW / maxH;

    let drawW = maxW;
    let drawH = maxH;
    let drawX = boxX;
    let drawY = boxY;

    if (imgAspect > boxAspect) {
      drawW = maxW;
      drawH = maxW / imgAspect;
      drawY = boxY + (maxH - drawH) / 2;
    } else {
      drawH = maxH;
      drawW = maxH * imgAspect;
      drawX = boxX + (maxW - drawW) / 2;
    }

    const fmt = b64.startsWith("data:image/png") ? "PNG" : "JPEG";
    doc.addImage(b64, fmt, drawX, drawY, drawW, drawH);
  } catch {
    /* skip broken image */
  }
}

// ── PDF ───────────────────────────────────────────────────────
export async function exportInventoryPDF(
  items: InventoryItem[],
  sortBy: "code" | "name" | "quantity" | "status" = "code",
  workTypeLabel?: string
) {
  const sorted = [...items].sort((a, b) => {
    if (sortBy === "name") return a.name.localeCompare(b.name, "th");
    if (sortBy === "quantity") return b.quantityAvailable - a.quantityAvailable;
    if (sortBy === "status") return a.status.localeCompare(b.status);
    return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" });
  });
  const doc = await createDocWithThaiFont("landscape");

  // ── Page 1+: Summary table ────────────────────────────────
  doc.setFontSize(16);
  doc.text(workTypeLabel ? `รายงานคลังอุปกรณ์ (${workTypeLabel}) - Stoxy` : "รายงานคลังอุปกรณ์ - Stoxy", 14, 15);
  doc.setFontSize(10);
  doc.text(`วันที่พิมพ์: ${new Date().toLocaleDateString("th-TH")}  |  รายการทั้งหมด: ${sorted.length}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [["รหัส", "ชื่ออุปกรณ์", "ยี่ห้อ", "ประเภทงาน", "หมวดหมู่", "คงเหลือ/ทั้งหมด", "หน่วย", "สถานะ", "สถานที่"]],
    body: sorted.map((i) => [
      i.code,
      i.name,
      i.brand ?? "-",
      getItemWorkType(i),
      i.categoryName ?? "-",
      `${i.quantityAvailable}/${i.quantity}`,
      i.unit ?? "-",
      statusLabel[i.status] ?? i.status,
      i.locationName ?? "-",
    ]),
    styles: { font: "Sarabun", fontSize: 9.5 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
  });

  // ── Photo pages: 3×3 grid, only items with images ─────────
  const withPhotos = sorted.filter((i) => (i.images ?? []).length > 0);
  if (withPhotos.length > 0) {
    // landscape: 297 × 210 mm
    const cols = 3;
    const rows = 3;
    const perPage = cols * rows;
    const marginX = 14;
    const marginY = 20;
    const pageW = 297;
    const pageH = 210;
    const cellW = (pageW - marginX * 2) / cols;   // ~89 mm
    const imgH = 42;
    const labelH = 10;
    const cellH = imgH + labelH + 2;

    for (let p = 0; p < Math.ceil(withPhotos.length / perPage); p++) {
      doc.addPage("landscape");
      doc.setFont("Sarabun");
      doc.setFontSize(13);
      doc.text("รูปภาพอุปกรณ์", marginX, 13);
      doc.setFontSize(9);
      doc.text(
        `หน้า ${p + 1} / ${Math.ceil(withPhotos.length / perPage)}  |  แสดงอุปกรณ์ที่มีรูป ${withPhotos.length} รายการ`,
        marginX, 18,
      );

      const slice = withPhotos.slice(p * perPage, (p + 1) * perPage);
      for (let idx = 0; idx < slice.length; idx++) {
        const item = slice[idx];
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = marginX + col * cellW;
        const y = marginY + row * cellH;
        const imgUrl = (item.images ?? [])[0];

        // draw border
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, cellW - 3, cellH, 2, 2, "S");

        // draw image (contain aspect ratio + white background)
        await renderContainedImage(doc, imgUrl, x + 1.5, y + 1.5, cellW - 6, imgH - 3);

        // label: code + name (truncate if long)
        const labelY = y + imgH + 4;
        doc.setFontSize(8);
        doc.setTextColor(80, 80, 80);
        doc.text(item.code, x + 2, labelY);
        doc.setFontSize(9);
        doc.setTextColor(20, 20, 20);
        const name = item.name.length > 28 ? item.name.slice(0, 26) + "…" : item.name;
        doc.text(name, x + 2, labelY + 5);
        doc.setTextColor(0, 0, 0);
      }
    }
  }

  doc.save(`stoxy-inventory-${dateStr()}.pdf`);
}

export async function exportBorrowsPDF(
  records: BorrowRecord[],
  workTypeMap?: Map<string, string>,
  workTypeLabel?: string
) {
  const doc = await createDocWithThaiFont("landscape");
  doc.setFontSize(16);
  doc.text(workTypeLabel ? `รายงานการยืม-คืนอุปกรณ์ (${workTypeLabel}) - Stoxy` : "รายงานการยืม-คืนอุปกรณ์ - Stoxy", 14, 15);
  doc.setFontSize(10);
  doc.text(`วันที่พิมพ์: ${new Date().toLocaleDateString("th-TH")}  |  ทั้งหมด ${records.length} รายการ`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [["รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภทงาน", "ผู้ยืม", "แผนก", "วันที่ยืม", "กำหนดคืน", "สถานะ"]],
    body: records.map((r) => [
      r.itemCode,
      r.itemName,
      workTypeMap?.get(r.itemId) ?? "งานไฟฟ้า",
      r.borrowerName,
      r.borrowerDepartment ?? "-",
      r.borrowDate?.toDate().toLocaleDateString("th-TH") ?? "-",
      r.expectedReturnDate?.toDate().toLocaleDateString("th-TH") ?? "-",
      borrowStatusLabel[r.status] ?? r.status,
    ]),
    styles: { font: "Sarabun", fontSize: 9.5 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
  });

  doc.save(`stoxy-borrows-${dateStr()}.pdf`);
}

export function exportBorrowsExcel(records: BorrowRecord[], workTypeMap?: Map<string, string>) {
  const headers = ["รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภทงาน", "ผู้ยืม", "แผนก", "วันที่ยืม", "กำหนดคืน", "วันที่คืน", "สถานะ"];
  const rows = records.map((r) => [
    r.itemCode, r.itemName, workTypeMap?.get(r.itemId) ?? "งานไฟฟ้า", r.borrowerName, r.borrowerDepartment ?? "",
    r.borrowDate?.toDate().toLocaleDateString("th-TH") ?? "",
    r.expectedReturnDate?.toDate().toLocaleDateString("th-TH") ?? "",
    r.actualReturnDate?.toDate().toLocaleDateString("th-TH") ?? "",
    borrowStatusLabel[r.status] ?? r.status,
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Borrows");
  saveExcel(wb, `stoxy-borrows-${dateStr()}.xlsx`);
}

export async function exportMovementsPDF(
  movements: StockMovement[],
  workTypeMap?: Map<string, string>,
  workTypeLabel?: string
) {
  const doc = await createDocWithThaiFont("landscape");
  doc.setFontSize(16);
  doc.text(workTypeLabel ? `ประวัติการเคลื่อนไหวสต็อก (${workTypeLabel}) - Stoxy` : "ประวัติการเคลื่อนไหวสต็อก - Stoxy", 14, 15);
  doc.setFontSize(10);
  doc.text(`วันที่พิมพ์: ${new Date().toLocaleDateString("th-TH")}  |  ทั้งหมด ${movements.length} รายการ`, 14, 22);
  autoTable(doc, {
    startY: 28,
    head: [["วันที่", "รหัส", "ชื่ออุปกรณ์", "ประเภทงาน", "ประเภท", "ก่อน", "เปลี่ยนแปลง", "หลัง", "เหตุผล", "ผู้ดำเนินการ"]],
    body: movements.map((m) => [
      m.createdAt?.toDate().toLocaleDateString("th-TH") ?? "",
      m.itemCode, m.itemName,
      workTypeMap?.get(m.itemId) ?? "งานไฟฟ้า",
      movementTypeLabel[m.type] ?? m.type,
      m.quantityBefore, m.quantityChange, m.quantityAfter,
      m.reason ?? "", m.subjectName ?? m.performedByName,
    ]),
    styles: { font: "Sarabun", fontSize: 8.5 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
  });
  doc.save(`stoxy-movements-${dateStr()}.pdf`);
}

// ── Excel ─────────────────────────────────────────────────────
export function exportInventoryExcel(
  items: InventoryItem[],
  sortBy: "code" | "name" | "quantity" | "status" = "code",
  _workTypeLabel?: string
) {
  const sorted = [...items].sort((a, b) => {
    if (sortBy === "name") return a.name.localeCompare(b.name, "th");
    if (sortBy === "quantity") return b.quantityAvailable - a.quantityAvailable;
    if (sortBy === "status") return a.status.localeCompare(b.status);
    return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" });
  });
  const headers = ["รหัส", "ชื่ออุปกรณ์", "ยี่ห้อ", "รุ่น", "ประเภทงาน", "หมวดหมู่", "จำนวนทั้งหมด", "คงเหลือ", "ถูกยืม", "หน่วย", "สถานะ", "สถานที่", "ราคาซื้อ", "หมายเหตุ"];
  const rows = sorted.map((i) => [
    i.code, i.name, i.brand ?? "", i.model ?? "", getItemWorkType(i), i.categoryName ?? "",
    i.quantity, i.quantityAvailable, i.quantityBorrowed, i.unit ?? "",
    statusLabel[i.status] ?? i.status,
    i.locationName ?? "", i.purchasePrice ?? "", i.notes ?? "",
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Inventory");
  saveExcel(wb, `stoxy-inventory-${dateStr()}.xlsx`);
}

export function exportMovementsExcel(movements: StockMovement[], workTypeMap?: Map<string, string>) {
  const headers = ["วันที่", "รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภทงาน", "ประเภท", "ก่อน", "เปลี่ยนแปลง", "หลัง", "เหตุผล", "ผู้ดำเนินการ"];
  const rows = movements.map((m) => [
    m.createdAt?.toDate().toLocaleDateString("th-TH") ?? "",
    m.itemCode, m.itemName,
    workTypeMap?.get(m.itemId) ?? "งานไฟฟ้า",
    movementTypeLabel[m.type] ?? m.type,
    m.quantityBefore, m.quantityChange, m.quantityAfter,
    m.reason ?? "",
    m.subjectName ?? m.performedByName,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Movements");
  saveExcel(wb, `stoxy-movements-${dateStr()}.xlsx`);
}

export async function exportRequisitionsPDF(
  reqs: Requisition[],
  workTypeMap?: Map<string, string>,
  workTypeLabel?: string
) {
  const doc = await createDocWithThaiFont("landscape");
  doc.setFontSize(16);
  doc.text(workTypeLabel ? `รายงานการเบิกวัสดุ (${workTypeLabel}) - Stoxy` : "รายงานการเบิกวัสดุ - Stoxy", 14, 15);
  doc.setFontSize(10);
  doc.text(`วันที่พิมพ์: ${new Date().toLocaleDateString("th-TH")}  |  ทั้งหมด ${reqs.length} รายการ`, 14, 22);
  autoTable(doc, {
    startY: 28,
    head: [["วันที่", "รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภทงาน", "จำนวน", "ผู้เบิก", "วัตถุประสงค์", "สถานะ"]],
    body: reqs.map((r) => [
      r.createdAt?.toDate().toLocaleDateString("th-TH") ?? "",
      r.itemCode, r.itemName,
      workTypeMap?.get(r.itemId) ?? "งานไฟฟ้า",
      r.quantity,
      r.requesterName, r.purpose,
      r.status === "approved" ? "อนุมัติ" : r.status === "rejected" ? "ปฏิเสธ" : "รออนุมัติ",
    ]),
    styles: { font: "Sarabun", fontSize: 9 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
  });
  doc.save(`stoxy-requisitions-${dateStr()}.pdf`);
}

export function exportRequisitionsExcel(reqs: Requisition[], workTypeMap?: Map<string, string>) {
  const headers = ["วันที่", "รหัสอุปกรณ์", "ชื่ออุปกรณ์", "ประเภทงาน", "จำนวน", "ผู้เบิก", "วัตถุประสงค์", "สถานะ"];
  const rows = reqs.map((r) => [
    r.createdAt?.toDate().toLocaleDateString("th-TH") ?? "",
    r.itemCode, r.itemName,
    workTypeMap?.get(r.itemId) ?? "งานไฟฟ้า",
    r.quantity,
    r.requesterName, r.purpose,
    r.status === "approved" ? "อนุมัติ" : r.status === "rejected" ? "ปฏิเสธ" : "รออนุมัติ",
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Requisitions");
  saveExcel(wb, `stoxy-requisitions-${dateStr()}.xlsx`);
}

export async function exportPurchasePDF(items: InventoryItem[]) {
  const sorted = [...items].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }));
  const doc = await createDocWithThaiFont("landscape");

  doc.setFontSize(16);
  doc.text("รายงานรายการอุปกรณ์ที่ต้องสั่งซื้อ - Stoxy", 14, 15);
  doc.setFontSize(10);
  doc.text(`วันที่พิมพ์: ${new Date().toLocaleDateString("th-TH")}  |  รายการทั้งหมด: ${sorted.length} รายการ`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [["รหัส", "ชื่ออุปกรณ์", "ยี่ห้อ", "รุ่น", "หมวดหมู่", "คงเหลือ", "แนะนำสั่งซื้อ", "หน่วย", "สถานที่"]],
    body: sorted.map((i) => [
      i.code,
      i.name,
      i.brand ?? "-",
      i.model ?? "-",
      i.categoryName ?? "-",
      i.quantityAvailable,
      Math.max(1, (i.minStockLevel ?? 0) * 2 - i.quantityAvailable),
      i.unit ?? "-",
      i.locationName ?? "-",
    ]),
    styles: { font: "Sarabun", fontSize: 9 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
  });

  // ── Photo pages: 3×3 grid, only items with images ─────────
  const withPhotos = sorted.filter((i) => (i.images ?? []).length > 0);
  if (withPhotos.length > 0) {
    const cols = 3;
    const rows = 3;
    const perPage = cols * rows;
    const marginX = 14;
    const marginY = 20;
    const pageW = 297;
    const pageH = 210;
    const cellW = (pageW - marginX * 2) / cols;
    const imgH = 40;
    const labelH = 14;
    const cellH = imgH + labelH + 2;

    for (let p = 0; p < Math.ceil(withPhotos.length / perPage); p++) {
      doc.addPage("landscape");
      doc.setFont("Sarabun");
      doc.setFontSize(13);
      doc.text("รูปภาพอุปกรณ์ที่ต้องสั่งซื้อ", marginX, 13);
      doc.setFontSize(9);
      doc.text(
        `หน้า ${p + 1} / ${Math.ceil(withPhotos.length / perPage)}  |  แสดงอุปกรณ์ที่มีรูป ${withPhotos.length} รายการ`,
        marginX, 18,
      );

      const slice = withPhotos.slice(p * perPage, (p + 1) * perPage);
      for (let idx = 0; idx < slice.length; idx++) {
        const item = slice[idx];
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = marginX + col * cellW;
        const y = marginY + row * cellH;
        const rawUrl = (item.images ?? [])[0];

        // draw border
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, cellW - 3, cellH, 2, 2, "S");

        // draw image (contain aspect ratio + white background)
        await renderContainedImage(doc, rawUrl, x + 1.5, y + 1.5, cellW - 6, imgH - 3);

        // label: code + name (truncate if long)
        const labelY = y + imgH + 3.5;
        doc.setFontSize(8);
        doc.setTextColor(80, 80, 80);
        const brandModel = [item.brand, item.model].filter(Boolean).join(" - ");
        doc.text(`${item.code} ${brandModel ? `(${brandModel})` : ""}`, x + 2, labelY);
        doc.setFontSize(9);
        doc.setTextColor(20, 20, 20);
        const name = item.name.length > 28 ? item.name.slice(0, 26) + "…" : item.name;
        doc.text(name, x + 2, labelY + 4.5);
        doc.setFontSize(8);
        doc.setTextColor(29, 78, 216);
        const orderQty = Math.max(1, (item.minStockLevel ?? 0) * 2 - item.quantityAvailable);
        doc.text(`แนะนำสั่ง: +${orderQty} ${item.unit ?? "ชิ้น"} (คงเหลือ ${item.quantityAvailable})`, x + 2, labelY + 8.5);
        doc.setTextColor(0, 0, 0);
      }
    }
  }

  doc.save(`stoxy-purchase-${dateStr()}.pdf`);
}

export function exportPurchaseExcel(items: InventoryItem[]) {
  const sorted = [...items].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: "base" }));
  const headers = ["รหัส", "ชื่ออุปกรณ์", "ยี่ห้อ", "รุ่น", "หมวดหมู่", "คงเหลือ", "แนะนำสั่งซื้อ", "หน่วย", "สถานที่", "ราคาซื้อ", "หมายเหตุ"];
  const rows = sorted.map((i) => [
    i.code,
    i.name,
    i.brand ?? "",
    i.model ?? "",
    i.categoryName ?? "",
    i.quantityAvailable,
    Math.max(1, (i.minStockLevel ?? 0) * 2 - i.quantityAvailable),
    i.unit ?? "",
    i.locationName ?? "",
    i.purchasePrice ?? "",
    i.notes ?? "",
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "PurchaseList");
  saveExcel(wb, `stoxy-purchase-${dateStr()}.xlsx`);
}

// ── Audit Exports ─────────────────────────────────────────────
export async function exportAuditPDF(session: AuditSession, inventoryItems: InventoryItem[] = []) {
  const invMap = new Map(inventoryItems.map((i) => [i.id, i]));
  const rawItems: AuditItem[] = (session.items && session.items.length > 0)
    ? session.items
    : inventoryItems.map((item) => ({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        expectedQuantity: item.quantityAvailable,
        actualQuantity: undefined,
        status: "pending" as const,
      }));

  const sorted = [...rawItems].sort((a, b) =>
    a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true, sensitivity: "base" })
  );

  const doc = await createDocWithThaiFont("landscape");

  const counted = sorted.filter((i) => i.actualQuantity != null);
  const matched = counted.filter((i) => i.actualQuantity === i.expectedQuantity).length;
  const mismatch = counted.filter((i) => i.actualQuantity !== i.expectedQuantity).length;
  const uncounted = sorted.length - counted.length;

  const dateDisplay = session.endDate
    ? session.endDate.toDate().toLocaleDateString("th-TH")
    : session.startDate
    ? session.startDate.toDate().toLocaleDateString("th-TH")
    : new Date().toLocaleDateString("th-TH");

  doc.setFontSize(16);
  doc.text(`รายงานสรุปผลการตรวจนับสต็อก - ${session.name}`, 14, 15);
  doc.setFontSize(10);
  doc.text(
    `รอบตรวจนับ: ${session.name}  |  วันที่: ${dateDisplay}  |  ทั้งหมด: ${sorted.length} (นับแล้ว: ${counted.length}, ตรงกัน: ${matched}, ต่างกัน: ${mismatch}, ยังไม่นับ: ${uncounted})`,
    14,
    22
  );

  autoTable(doc, {
    startY: 28,
    head: [["รหัส", "ชื่ออุปกรณ์", "ยี่ห้อ", "ประเภทงาน", "หมวดหมู่", "สถานที่", "ยอดระบบเดิม", "ยอดตรวจนับ", "ผลต่าง", "หน่วย", "สถานะการนับ"]],
    body: sorted.map((i) => {
      const inv = invMap.get(i.itemId) || inventoryItems.find((x) => x.code === i.itemCode);
      const actual = i.actualQuantity != null ? i.actualQuantity : "-";
      const diffVal = i.actualQuantity != null ? i.actualQuantity - i.expectedQuantity : null;
      const diffStr = diffVal === null ? "-" : diffVal > 0 ? `+${diffVal}` : `${diffVal}`;
      const statusText = i.actualQuantity == null
        ? "ยังไม่ได้นับ"
        : i.actualQuantity === i.expectedQuantity
        ? "ตรงกัน"
        : i.actualQuantity > i.expectedQuantity
        ? `เกิน (+${i.actualQuantity - i.expectedQuantity})`
        : `ขาด (${i.actualQuantity - i.expectedQuantity})`;

      return [
        i.itemCode,
        i.itemName,
        inv?.brand ?? "-",
        inv ? getItemWorkType(inv) : "งานไฟฟ้า",
        inv?.categoryName ?? "-",
        inv?.locationName ?? "-",
        i.expectedQuantity,
        actual,
        diffStr,
        inv?.unit ?? "ชิ้น",
        statusText,
      ];
    }),
    styles: { font: "Sarabun", fontSize: 8.5 },
    headStyles: { fillColor: [13, 33, 55], font: "Sarabun", fontStyle: "normal", textColor: 255 },
    columnStyles: {
      0: { cellWidth: 24 },
      6: { halign: "center" },
      7: { halign: "center" },
      8: { halign: "center" },
      9: { halign: "center" },
      10: { halign: "center" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 8) {
        const val = String(data.cell.raw);
        if (val.startsWith("+")) {
          data.cell.styles.textColor = [16, 149, 193];
        } else if (val.startsWith("-")) {
          data.cell.styles.textColor = [220, 38, 38];
        }
      }
    },
  });

  // ── Photo pages: 3×3 grid, only items with images ─────────
  const withPhotos = sorted
    .map((item) => {
      const inv = invMap.get(item.itemId) || inventoryItems.find((x) => x.code === item.itemCode);
      return {
        ...item,
        images: inv?.images ?? [],
        brand: inv?.brand,
        model: inv?.model,
        unit: inv?.unit ?? "ชิ้น",
      };
    })
    .filter((i) => i.images.length > 0);

  if (withPhotos.length > 0) {
    const cols = 3;
    const rows = 3;
    const perPage = cols * rows;
    const marginX = 14;
    const marginY = 20;
    const pageW = 297;
    const pageH = 210;
    const cellW = (pageW - marginX * 2) / cols;
    const imgH = 40;
    const labelH = 14;
    const cellH = imgH + labelH + 2;

    for (let p = 0; p < Math.ceil(withPhotos.length / perPage); p++) {
      doc.addPage("landscape");
      doc.setFont("Sarabun");
      doc.setFontSize(13);
      doc.text(`รูปภาพอุปกรณ์รอบตรวจนับ - ${session.name}`, marginX, 13);
      doc.setFontSize(9);
      doc.text(
        `หน้า ${p + 1} / ${Math.ceil(withPhotos.length / perPage)}  |  แสดงอุปกรณ์ที่มีรูป ${withPhotos.length} รายการ`,
        marginX,
        18,
      );

      const slice = withPhotos.slice(p * perPage, (p + 1) * perPage);
      for (let idx = 0; idx < slice.length; idx++) {
        const item = slice[idx];
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = marginX + col * cellW;
        const y = marginY + row * cellH;
        const rawUrl = item.images[0];

        // draw border
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y, cellW - 3, cellH, 2, 2, "S");

        // draw image (contain aspect ratio + white background)
        await renderContainedImage(doc, rawUrl, x + 1.5, y + 1.5, cellW - 6, imgH - 3);

        // label: code + brand/model
        const labelY = y + imgH + 3.5;
        doc.setFontSize(8);
        doc.setTextColor(80, 80, 80);
        const brandModel = [item.brand, item.model].filter(Boolean).join(" - ");
        doc.text(`${item.itemCode} ${brandModel ? `(${brandModel})` : ""}`, x + 2, labelY);

        // name
        doc.setFontSize(9);
        doc.setTextColor(20, 20, 20);
        const name = item.itemName.length > 28 ? item.itemName.slice(0, 26) + "…" : item.itemName;
        doc.text(name, x + 2, labelY + 4.5);

        // count result
        doc.setFontSize(8);
        if (item.actualQuantity == null) {
          doc.setTextColor(156, 163, 175);
          doc.text(`ยังไม่ได้นับ (ยอดเดิม: ${item.expectedQuantity} ${item.unit})`, x + 2, labelY + 8.5);
        } else {
          const diff = item.actualQuantity - item.expectedQuantity;
          if (diff === 0) {
            doc.setTextColor(16, 185, 129); // emerald
            doc.text(`นับได้: ${item.actualQuantity} ${item.unit} (ตรงตามระบบ)`, x + 2, labelY + 8.5);
          } else if (diff > 0) {
            doc.setTextColor(29, 78, 216); // blue
            doc.text(`นับได้: ${item.actualQuantity} ${item.unit} (เกิน +${diff})`, x + 2, labelY + 8.5);
          } else {
            doc.setTextColor(220, 38, 38); // red
            doc.text(`นับได้: ${item.actualQuantity} ${item.unit} (ขาด ${diff})`, x + 2, labelY + 8.5);
          }
        }
        doc.setTextColor(0, 0, 0);
      }
    }
  }

  const cleanName = session.name.replace(/[^a-zA-Z0-9ก-๙_-]/g, "_");
  doc.save(`stoxy-audit-${cleanName}-${dateStr()}.pdf`);
}

export function exportAuditExcel(session: AuditSession, inventoryItems: InventoryItem[] = []) {
  const invMap = new Map(inventoryItems.map((i) => [i.id, i]));
  const rawItems: AuditItem[] = (session.items && session.items.length > 0)
    ? session.items
    : inventoryItems.map((item) => ({
        itemId: item.id,
        itemCode: item.code,
        itemName: item.name,
        expectedQuantity: item.quantityAvailable,
        actualQuantity: undefined,
        status: "pending" as const,
      }));

  const sorted = [...rawItems].sort((a, b) =>
    a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true, sensitivity: "base" })
  );

  const headers = [
    "รหัส",
    "ชื่ออุปกรณ์",
    "ยี่ห้อ",
    "รุ่น",
    "ประเภทงาน",
    "หมวดหมู่",
    "สถานที่",
    "ยอดระบบเดิม",
    "ยอดตรวจนับจริง",
    "ผลต่าง",
    "หน่วย",
    "สถานะการนับ",
    "รูปภาพ",
    "หมายเหตุ",
  ];

  const rows = sorted.map((i) => {
    const inv = invMap.get(i.itemId) || inventoryItems.find((x) => x.code === i.itemCode);
    const actual = i.actualQuantity != null ? i.actualQuantity : "";
    const diffVal = i.actualQuantity != null ? i.actualQuantity - i.expectedQuantity : "";
    const statusText = i.actualQuantity == null
      ? "ยังไม่ได้นับ"
      : i.actualQuantity === i.expectedQuantity
      ? "ตรงกัน"
      : i.actualQuantity > i.expectedQuantity
      ? `เกิน (+${i.actualQuantity - i.expectedQuantity})`
      : `ขาด (${i.actualQuantity - i.expectedQuantity})`;

    return [
      i.itemCode,
      i.itemName,
      inv?.brand ?? "",
      inv?.model ?? "",
      inv ? getItemWorkType(inv) : "งานไฟฟ้า",
      inv?.categoryName ?? "",
      inv?.locationName ?? "",
      i.expectedQuantity,
      actual,
      diffVal,
      inv?.unit ?? "ชิ้น",
      statusText,
      (inv?.images ?? [])[0] ?? "-",
      i.notes ?? "",
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "AuditResult");
  const cleanName = session.name.replace(/[^a-zA-Z0-9ก-๙_-]/g, "_");
  saveExcel(wb, `stoxy-audit-${cleanName}-${dateStr()}.xlsx`);
}

export function getFMReportStatus(wo: FMWorkOrder): string {
  if (wo.status === "completed") {
    const compTs = wo.approvedAt || wo.updatedAt || wo.requesterSignedAt || wo.submittedAt;
    const dateStr = compTs?.toDate
      ? compTs.toDate().toLocaleDateString("th-TH")
      : compTs instanceof Date
      ? compTs.toLocaleDateString("th-TH")
      : "";
    return dateStr ? `เสร็จสิ้น (${dateStr})` : "เสร็จสิ้น";
  }

  if (wo.status === "waiting_parts") {
    const reason = wo.waitingPartsReason?.trim();
    const rep = wo.repDocNumber?.trim();
    const parts: string[] = [];
    if (reason && reason !== "รอจัดซื้อ/หาอุปกรณ์เพื่อดำเนินการ") parts.push(reason);
    if (rep) parts.push(rep);
    if (parts.length > 0) {
      return `รอจัดซื้อ/หา (${parts.join(" - ")})`;
    }
    return "รอจัดซื้อ/หา";
  }

  const statusTh: Record<string, string> = {
    pending: "รอดำเนินการ",
    waiting_parts: "รอจัดซื้อ/หา",
    pending_review: "รอตรวจสอบ",
    completed: "เสร็จสิ้น",
    rejected: "ส่งกลับแก้ไข",
    cancelled: "ยกเลิก",
  };

  return statusTh[wo.status] || wo.status;
}

export async function exportFMReportPDF(workOrders: FMWorkOrder[], monthYearStr?: string, workTypeLabel?: string) {
  const doc = await createDocWithThaiFont("landscape");

  doc.setFontSize(16);
  doc.setTextColor(29, 78, 216); // #1D4ED8
  doc.text(workTypeLabel ? `รายงานสรุปใบแจ้งงานซ่อม (FM) - ${workTypeLabel}` : "รายงานสรุปใบแจ้งงานซ่อม (FM) และอุปกรณ์ที่ใช้", 14, 15);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const filterText = [
    workTypeLabel ? `ประเภทงาน: ${workTypeLabel}` : "",
    monthYearStr ? `รอบเดือน: ${monthYearStr}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
  doc.text(`${filterText ? `${filterText} | ` : ""}ข้อมูล ณ วันที่: ${new Date().toLocaleDateString("th-TH")} | ทั้งหมด ${workOrders.length} ใบงาน`, 14, 21);

  // Preload any non-base64 images to base64 map before calling autoTable
  const imageMap = new Map<string, string>();
  for (const wo of workOrders) {
    if (wo.completionImages && wo.completionImages.length > 0) {
      for (const img of wo.completionImages) {
        if (img.startsWith("data:image")) {
          imageMap.set(img, img);
        } else {
          try {
            const b64 = await fetchImageAsBase64(img);
            if (b64) imageMap.set(img, b64);
          } catch {
            // skip failed preload
          }
        }
      }
    }
  }

  const headers = [
    "ลำดับ",
    "เลขที่ใบงาน",
    "วันที่แจ้ง",
    "เรื่อง / สถานที่",
    "ผู้แจ้งงาน / สังกัด",
    "ผู้ดำเนินการ",
    "สถานะ",
    "อุปกรณ์ที่ใช้",
    "ผลการดำเนินงาน",
    "รูปผลงาน",
  ];

  const rows = workOrders.map((wo, index) => {
    const itemsText = (wo.items || []).length > 0
      ? (wo.items || []).map((it, i) => `${i + 1}. ${it.itemName} (${it.quantity} ${it.unit || "ชิ้น"})`).join("\n")
      : "-";

    const dateStrFormatted = wo.requestDate?.toDate ? wo.requestDate.toDate().toLocaleDateString("th-TH") : "-";

    const compDetails = wo.completionDetails?.trim() || "-";
    const imgCount = (wo.completionImages || []).length;
    const imgText = imgCount > 0 ? `(${imgCount} รูป)` : "-";

    return [
      (index + 1).toString(),
      `FM-${wo.workOrderNumber}`,
      dateStrFormatted,
      `${wo.title}\nสถานที่: ${wo.location}`,
      `${wo.requesterName}\n${wo.requesterDepartment}`,
      wo.workType || "ทีมช่างไฟฟ้า",
      getFMReportStatus(wo),
      itemsText,
      compDetails,
      imgText,
    ];
  });

  autoTable(doc, {
    head: [headers],
    body: rows,
    startY: 25,
    margin: { left: 10, right: 10 },
    styles: { font: "Sarabun", fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [29, 78, 216], textColor: 255, font: "Sarabun", fontStyle: "normal" },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 18, font: "Sarabun", fontStyle: "normal" },
      2: { cellWidth: 16 },
      3: { cellWidth: 46 },
      4: { cellWidth: 28 },
      5: { cellWidth: 24 },
      6: { cellWidth: 22, halign: "center" },
      7: { cellWidth: 32 },
      8: { cellWidth: 45 },
      9: { cellWidth: 38, halign: "center" },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (data) => {
      if (data.section === "body") {
        const wo = workOrders[data.row.index];
        if (!wo) return;

        // Custom status color
        if (data.column.index === 6) {
          const statusTextColors: Record<string, [number, number, number]> = {
            pending: [180, 83, 9],        // Amber
            waiting_parts: [234, 88, 12], // Orange
            pending_review: [126, 34, 206], // Purple
            completed: [5, 150, 105],     // Emerald
            rejected: [225, 29, 72],      // Rose
            cancelled: [107, 114, 128],   // Gray
          };
          const textColor = statusTextColors[wo.status];
          if (textColor) {
            data.cell.styles.textColor = textColor;
          }
        }

        // Allocate height for image thumbnails
        if (data.column.index === 9 && wo.completionImages && wo.completionImages.length > 0) {
          data.cell.styles.minCellHeight = 16;
          data.cell.text = []; // Clear text so image displays cleanly
        }
      }
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 9) {
        const wo = workOrders[data.row.index];
        if (!wo || !wo.completionImages || wo.completionImages.length === 0) return;

        const images = wo.completionImages.slice(0, 3);
        const cell = data.cell;
        const pad = 1.5;
        const availW = cell.width - pad * 2;
        const availH = cell.height - pad * 2;
        const gap = 1;
        const thumbW = Math.min((availW - gap * (images.length - 1)) / images.length, availH * 1.25);
        const thumbH = Math.min(availH, thumbW * 0.85);

        images.forEach((imgSrc, i) => {
          const b64 = imageMap.get(imgSrc);
          if (b64) {
            try {
              const x = cell.x + pad + i * (thumbW + gap);
              const y = cell.y + (cell.height - thumbH) / 2;
              const fmt = b64.startsWith("data:image/png") ? "PNG" : "JPEG";
              doc.setFillColor(255, 255, 255);
              doc.rect(x, y, thumbW, thumbH, "F");
              doc.addImage(b64, fmt, x, y, thumbW, thumbH);
              doc.setDrawColor(203, 213, 225);
              doc.rect(x, y, thumbW, thumbH, "D");
            } catch {
              // ignore single image draw failure
            }
          }
        });
      }
    },
  });

  // Appendix: Detailed Work Completion Gallery
  const completedWithPhotosOrNotes = workOrders.filter(
    (wo) => (wo.completionImages && wo.completionImages.length > 0) || (wo.completionDetails && wo.completionDetails.trim())
  );

  if (completedWithPhotosOrNotes.length > 0) {
    doc.addPage();
    doc.setFontSize(14);
    doc.setTextColor(29, 78, 216);
    doc.text("ภาคผนวก: รายละเอียดและภาพถ่ายผลการดำเนินงาน", 14, 15);
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`ภาพถ่ายและรายละเอียดผลการซ่อม/ดำเนินงานจากช่างผู้รับผิดชอบ (${completedWithPhotosOrNotes.length} ใบงาน)`, 14, 21);

    let curY = 26;
    const pageHeight = doc.internal.pageSize.getHeight();
    const pageWidth = doc.internal.pageSize.getWidth();

    for (const wo of completedWithPhotosOrNotes) {
      const cardHeight = 48;
      if (curY + cardHeight > pageHeight - 15) {
        doc.addPage();
        curY = 20;
      }

      // Card Background
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(12, curY, pageWidth - 24, cardHeight, 2.5, 2.5, "FD");

      // WO Number & Title
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`FM-${wo.workOrderNumber}: ${wo.title}`, 16, curY + 6.5);

      // Meta info
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      const tech = wo.workType || "ทีมช่างไฟฟ้า";
      const dt = wo.requestDate?.toDate ? wo.requestDate.toDate().toLocaleDateString("th-TH") : "-";
      doc.text(`สถานที่: ${wo.location}  |  ผู้ดำเนินการ: ${tech}  |  วันที่: ${dt}  |  สถานะ: ${getFMReportStatus(wo)}`, 16, curY + 11.5);

      // Completion details text box
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      const details = wo.completionDetails ? `รายละเอียด: ${wo.completionDetails}` : "รายละเอียด: (ไม่ได้ระบุข้อความ)";
      const splitDetails = doc.splitTextToSize(details, 130);
      doc.text(splitDetails, 16, curY + 17);

      // Photos on right side
      if (wo.completionImages && wo.completionImages.length > 0) {
        const photos = wo.completionImages.slice(0, 3);
        const photoBoxW = 40;
        const photoBoxH = 32;
        const startX = pageWidth - 16 - (photos.length * (photoBoxW + 3));
        const photoY = curY + 9;

        photos.forEach((pSrc, pIdx) => {
          const b64 = imageMap.get(pSrc);
          if (b64) {
            try {
              const pX = startX + pIdx * (photoBoxW + 3);
              const fmt = b64.startsWith("data:image/png") ? "PNG" : "JPEG";
              doc.setFillColor(255, 255, 255);
              doc.rect(pX, photoY, photoBoxW, photoBoxH, "F");
              doc.addImage(b64, fmt, pX, photoY, photoBoxW, photoBoxH);
              doc.setDrawColor(203, 213, 225);
              doc.rect(pX, photoY, photoBoxW, photoBoxH, "D");
            } catch {
              // ignore single photo failure
            }
          }
        });
      }

      curY += cardHeight + 3.5;
    }
  }

  const cleanMonth = (monthYearStr || "").replace(/[^a-zA-Z0-9ก-๙_-]/g, "_");
  doc.save(`stoxy-fm-report-${cleanMonth || dateStr()}.pdf`);
}

function formatFMDateThai(ts: any): string {
  if (!ts) return "-";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("th-TH", { day: "2-digit", month: "short", year: "numeric" });
}

function sanitizeFilenamePart(str: string): string {
  return str
    .replace(/[\\/:*?"<>|\r\n]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function getFMWorkOrderPdfFilename(wo: FMWorkOrder): string {
  const rawNum = (wo.workOrderNumber || wo.id || "").trim();
  const fmCode = /^fm-/i.test(rawNum) ? rawNum.toUpperCase() : `FM-${rawNum}`;

  let statusTag = "";
  if (wo.status === "waiting_parts") {
    const rep = wo.repDocNumber?.trim();
    const reason = wo.waitingPartsReason?.trim();
    if (rep) {
      statusTag = `รอของ - ${rep}`;
    } else if (reason && reason !== "รอจัดซื้อ/หาอุปกรณ์เพื่อดำเนินการ") {
      const shortReason = reason.length > 50 ? `${reason.slice(0, 50).trim()}...` : reason;
      statusTag = `รอของ - ${shortReason}`;
    } else {
      statusTag = "รอของ";
    }
  } else {
    const statusMap: Record<string, string> = {
      pending: "รอดำเนินการ",
      pending_review: "รอตรวจสอบ",
      completed: "เสร็จสิ้น",
      rejected: "ส่งกลับแก้ไข",
      cancelled: "ยกเลิก",
    };
    statusTag = statusMap[wo.status] || wo.status;
  }

  return `${sanitizeFilenamePart(fmCode)} [${sanitizeFilenamePart(statusTag)}].pdf`;
}

export async function exportFMWorkOrderPDF(wo: FMWorkOrder): Promise<string> {
  const doc = await createDocWithThaiFont("portrait");
  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentW = pageWidth - margin * 2; // 182mm

  const ensureSpace = (curY: number, neededH: number): number => {
    if (curY + neededH > pageHeight - 14) {
      doc.addPage();
      return 16;
    }
    return curY;
  };

  const rawNum = (wo.workOrderNumber || wo.id || "").trim();
  const fmCode = /^fm-/i.test(rawNum) ? rawNum.toUpperCase() : `FM-${rawNum}`;
  const statusDetail = getFMReportStatus(wo);

  // ── 1. Header ─────────────────────────────────────────────────
  let curY = 15;
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text("ใบแจ้งงานซ่อม / บริการ (FM)", margin, curY);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text("แบบฟอร์ม อบก-จ.-01 | ระบบบริหารจัดการพัสดุและงานซ่อมบำรุง Stoxy", margin, curY + 5.5);

  // Badge on top-right
  const badgeW = 46;
  const badgeH = 9;
  const badgeX = pageWidth - margin - badgeW;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(badgeX, curY - 5.5, badgeW, badgeH, 1.5, 1.5, "FD");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(fmCode, badgeX + badgeW / 2, curY + 0.5, { align: "center" });

  // Status text right-aligned under badge
  const statusColorMap: Record<string, [number, number, number]> = {
    pending: [180, 83, 9],
    waiting_parts: [234, 88, 12],
    pending_review: [126, 34, 206],
    completed: [5, 150, 105],
    rejected: [225, 29, 72],
    cancelled: [107, 114, 128],
  };
  const sColor = statusColorMap[wo.status] || [71, 85, 105];
  doc.setFontSize(8.5);
  doc.setTextColor(sColor[0], sColor[1], sColor[2]);
  const statusLines = doc.splitTextToSize(`สถานะ: ${statusDetail}`, 82);
  doc.text(statusLines, pageWidth - margin, curY + 7.5, { align: "right" });

  curY = Math.max(curY + 11, curY + 7.5 + (statusLines.length - 1) * 4 + 3);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, curY, pageWidth - margin, curY);
  curY += 5;

  // ── 2. General Info Box ───────────────────────────────────────
  doc.setLineWidth(0.3);
  doc.setFontSize(9);
  const halfW = (contentW - 10) / 2;
  const titleLines = doc.splitTextToSize(`เรื่อง / หัวข้องาน: ${wo.title || "-"}`, contentW - 8);
  const descLines = wo.description ? doc.splitTextToSize(`รายละเอียด: ${wo.description}`, contentW - 8) : [];
  const waitingLines =
    wo.status === "waiting_parts" || wo.repDocNumber
      ? doc.splitTextToSize(
          `ข้อมูลรอจัดซื้อ/หา: ${wo.repDocNumber ? `เลขที่ REP: ${wo.repDocNumber}  ` : ""}${wo.waitingPartsReason || ""}`.trim(),
          contentW - 8
        )
      : [];

  const workTypeLines = doc.splitTextToSize(`ประเภทงาน: ${wo.workType || "-"}`, halfW);
  const locLines = doc.splitTextToSize(`สถานที่ดำเนินการ: ${wo.location || "-"}`, halfW);
  const row2H = Math.max(workTypeLines.length, locLines.length) * 4.3;

  const metaRowsH = 6 + row2H;
  const titleH = titleLines.length * 4.3;
  const descH = descLines.length > 0 ? descLines.length * 4.3 + 1.5 : 0;
  const waitingH = waitingLines.length > 0 ? waitingLines.length * 4.3 + 1.5 : 0;
  const infoBoxH = 6 + metaRowsH + 3 + titleH + descH + waitingH + 3;

  doc.setDrawColor(148, 163, 184);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, curY, contentW, infoBoxH, 1.5, 1.5, "FD");

  let boxY = curY + 5.5;
  doc.setTextColor(30, 41, 59);
  doc.text(`วันที่แจ้งงาน: ${formatFMDateThai(wo.requestDate)}`, margin + 4, boxY);
  doc.text(`วันที่ต้องการใช้งาน: ${formatFMDateThai(wo.useDate)}`, margin + 4 + halfW + 2, boxY);

  boxY += 5.5;
  doc.text(workTypeLines, margin + 4, boxY);
  doc.text(locLines, margin + 4 + halfW + 2, boxY);

  boxY += row2H + 1.5;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin + 3, boxY, pageWidth - margin - 3, boxY);
  boxY += 4.5;

  doc.setTextColor(15, 23, 42);
  doc.text(titleLines, margin + 4, boxY);
  boxY += titleH;

  if (descLines.length > 0) {
    boxY += 1.5;
    doc.setTextColor(51, 65, 85);
    doc.text(descLines, margin + 4, boxY);
    boxY += descLines.length * 4.3;
  }

  if (waitingLines.length > 0) {
    boxY += 1.5;
    doc.setTextColor(194, 65, 12);
    doc.text(waitingLines, margin + 4, boxY);
  }

  curY += infoBoxH + 4.5;

  // ── 3. Requester & Technician 2-Column Boxes ──────────────────
  const colGap = 4;
  const colW = (contentW - colGap) / 2;

  const reqLines: string[] = [
    `ชื่อผู้แจ้ง: ${wo.requesterName || "-"}`,
    `สังกัด / แผนก: ${wo.requesterDepartment || "-"}`,
    ...(wo.requesterPhone ? [`โทรศัพท์: ${wo.requesterPhone}`] : []),
    ...(wo.coordinatorName
      ? [`ผู้ประสานงาน: ${wo.coordinatorName}${wo.coordinatorPhone ? ` (${wo.coordinatorPhone})` : ""}`]
      : []),
  ].flatMap((line) => doc.splitTextToSize(line, colW - 8));

  const techLines: string[] = [
    `ผู้ดำเนินการ: ${wo.assignedTechnicianName || "-"}`,
    `สังกัด / แผนกช่าง: ${wo.assignedDepartment || "-"}`,
    `ผู้มอบหมายงาน: ${wo.assignorName || "-"}`,
    ...(wo.assignedDate ? [`วันที่รับงาน: ${formatFMDateThai(wo.assignedDate)}`] : []),
  ].flatMap((line) => doc.splitTextToSize(line, colW - 8));

  const twoColH = Math.max(reqLines.length, techLines.length) * 4.3 + 12;
  curY = ensureSpace(curY, twoColH + 4);

  // Left box: Requester
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(margin, curY, colW, twoColH, 1.5, 1.5, "D");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("ข้อมูลผู้แจ้งงาน", margin + 4, curY + 5.5);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin + 3, curY + 7.5, margin + colW - 3, curY + 7.5);
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(reqLines, margin + 4, curY + 12);

  // Right box: Technician
  const rightX = margin + colW + colGap;
  doc.setDrawColor(148, 163, 184);
  doc.roundedRect(rightX, curY, colW, twoColH, 1.5, 1.5, "D");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("ข้อมูลผู้ดำเนินการ", rightX + 4, curY + 5.5);
  doc.setDrawColor(203, 213, 225);
  doc.line(rightX + 3, curY + 7.5, rightX + colW - 3, curY + 7.5);
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(techLines, rightX + 4, curY + 12);

  curY += twoColH + 5;

  // ── 4. Items Table ────────────────────────────────────────────
  curY = ensureSpace(curY, 24);
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("รายการอุปกรณ์ที่ใช้สำหรับใบงานนี้", margin, curY);
  curY += 2.5;

  const itemsList = wo.items || [];
  const tableBody =
    itemsList.length === 0
      ? [
          [
            {
              content: wo.completedWithoutItems
                ? "ดำเนินการโดยไม่เบิกใช้อุปกรณ์จากคลัง"
                : "ไม่มีการเบิกอุปกรณ์จากคลัง",
              colSpan: 6,
              styles: { halign: "center" as const, textColor: [100, 116, 139] as [number, number, number] },
            },
          ],
        ]
      : itemsList.map((item, idx) => [
          String(idx + 1),
          item.itemCode || "-",
          item.itemName || "-",
          item.notes || "-",
          String(item.quantity),
          item.unit || "ชิ้น",
        ]);

  autoTable(doc, {
    head: [["ลำดับ", "รหัสอุปกรณ์", "ชื่ออุปกรณ์ / รายการ", "จุดติดตั้ง / หมายเหตุ", "จำนวน", "หน่วยนับ"]],
    body: tableBody,
    startY: curY,
    margin: { left: margin, right: margin },
    styles: {
      font: "Sarabun",
      fontSize: 8.5,
      cellPadding: 2,
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      font: "Sarabun",
      fontStyle: "normal",
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 12, halign: "center" },
      1: { cellWidth: 26, halign: "center" },
      2: { cellWidth: 58 },
      3: { cellWidth: 46 },
      4: { cellWidth: 18, halign: "right" },
      5: { cellWidth: 22, halign: "center" },
    },
  });

  curY = ((doc as any).lastAutoTable?.finalY || curY + 14) + 5;

  // ── 5. Attached Photos (if any) ───────────────────────────────
  if (wo.images && wo.images.length > 0) {
    const photos = wo.images.slice(0, 3);
    curY = ensureSpace(curY, 42);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`รูปภาพประกอบ (${photos.length} รูป)`, margin, curY);
    curY += 2.5;

    const pGap = 4;
    const pW = (contentW - pGap * 2) / 3;
    const pH = 30;
    for (let i = 0; i < photos.length; i++) {
      const pX = margin + i * (pW + pGap);
      doc.setDrawColor(148, 163, 184);
      doc.rect(pX, curY, pW, pH, "D");
      await renderContainedImage(doc, photos[i], pX + 0.8, curY + 0.8, pW - 1.6, pH - 1.6);
    }
    curY += pH + 5;
  }

  // ── 6. Completion Details & Result Photos (if any) ────────────
  const hasCompDetails = Boolean(wo.completionDetails && wo.completionDetails.trim());
  const compPhotos = (wo.completionImages || []).slice(0, 3);
  if (hasCompDetails || compPhotos.length > 0) {
    doc.setFontSize(8.5);
    const compTextLines = hasCompDetails
      ? doc.splitTextToSize(`รายละเอียดผลการดำเนินงาน: ${wo.completionDetails!.trim()}`, contentW - 8)
      : [];
    const compTextH = compTextLines.length * 4.2;
    const compPhotosH = compPhotos.length > 0 ? 35 : 0;
    const compBoxH = 10 + compTextH + (hasCompDetails && compPhotos.length > 0 ? 3 : 0) + compPhotosH + 3;

    curY = ensureSpace(curY, compBoxH + 4);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(margin, curY, contentW, compBoxH, 1.5, 1.5, "D");

    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text("ผลการดำเนินงาน / ภาพถ่ายผลงาน", margin + 4, curY + 5.5);
    doc.setDrawColor(203, 213, 225);
    doc.line(margin + 3, curY + 7.5, pageWidth - margin - 3, curY + 7.5);

    let compY = curY + 12;
    if (compTextLines.length > 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(compTextLines, margin + 4, compY);
      compY += compTextH + 3;
    }

    if (compPhotos.length > 0) {
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(`ภาพถ่ายผลการดำเนินงาน (${compPhotos.length} รูป):`, margin + 4, compY);
      compY += 2;
      const pGap = 4;
      const pW = (contentW - 8 - pGap * 2) / 3;
      const pH = 29;
      for (let i = 0; i < compPhotos.length; i++) {
        const pX = margin + 4 + i * (pW + pGap);
        doc.setDrawColor(148, 163, 184);
        doc.rect(pX, compY, pW, pH, "D");
        await renderContainedImage(doc, compPhotos[i], pX + 0.8, compY + 0.8, pW - 1.6, pH - 1.6);
      }
    }

    curY += compBoxH + 5;
  }

  // ── 7. 3-Column Signatures Block ──────────────────────────────
  const sigBoxH = 39;
  curY = ensureSpace(curY, sigBoxH + 6);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(margin, curY, pageWidth - margin, curY);
  curY += 3.5;

  const sigGap = 4;
  const sigW = (contentW - sigGap * 2) / 3;
  const sigCols = [
    {
      header: "ผู้แจ้งงาน / ผู้รับทราบ",
      sigImg: wo.requesterSignatureUrl,
      name: wo.requesterSignedName || "................................................",
      sub: wo.requesterEmployeeId ? `รหัส: ${wo.requesterEmployeeId}` : "",
      date: wo.requesterSignedAt ? formatFMDateThai(wo.requesterSignedAt) : "......./......./..........",
    },
    {
      header: "ผู้ดำเนินการ (ช่าง)",
      sigImg: undefined,
      name: wo.assignedTechnicianName || "................................................",
      sub: wo.assignedDepartment || "",
      date: wo.assignedDate ? formatFMDateThai(wo.assignedDate) : "......./......./..........",
    },
    {
      header: "ผู้ตรวจสอบ / อนุมัติ",
      sigImg: undefined,
      name: wo.approvedByName || "................................................",
      sub: "ผู้ดูแลระบบ",
      date: wo.approvedAt ? formatFMDateThai(wo.approvedAt) : "......./......./..........",
    },
  ];

  doc.setLineWidth(0.3);
  for (let i = 0; i < sigCols.length; i++) {
    const col = sigCols[i];
    const x = margin + i * (sigW + sigGap);
    doc.setDrawColor(100, 116, 139);
    doc.roundedRect(x, curY, sigW, sigBoxH, 1.5, 1.5, "D");

    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(col.header, x + sigW / 2, curY + 5, { align: "center" });
    doc.setDrawColor(203, 213, 225);
    doc.line(x + 2, curY + 7, x + sigW - 2, curY + 7);

    if (col.sigImg) {
      await renderContainedImage(doc, col.sigImg, x + 8, curY + 8, sigW - 16, 13);
    }

    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(`( ${col.name} )`, sigW - 4);
    doc.text(nameLines[0] || "", x + sigW / 2, curY + 25.5, { align: "center" });

    if (col.sub) {
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      const subLines = doc.splitTextToSize(col.sub, sigW - 4);
      doc.text(subLines[0] || "", x + sigW / 2, curY + 29.5, { align: "center" });
    }

    doc.setDrawColor(203, 213, 225);
    doc.line(x + 3, curY + 32, x + sigW - 3, curY + 32);
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`วันที่: ${col.date}`, x + sigW / 2, curY + 36.5, { align: "center" });
  }

  const filename = getFMWorkOrderPdfFilename(wo);
  doc.save(filename);
  return filename;
}

export function exportFMReportExcel(workOrders: FMWorkOrder[], monthYearStr?: string) {
  // Sheet 1: Summary of FM Work Orders
  const sheet1Headers = [
    "ลำดับ",
    "เลขที่ใบงาน",
    "ประเภทงาน",
    "วันที่แจ้งงาน",
    "วันที่ใช้งาน",
    "เรื่อง",
    "สถานที่",
    "รายละเอียดงาน",
    "ชื่อผู้แจ้งงาน",
    "สังกัด",
    "อีเมลผู้แจ้ง",
    "โทรศัพท์ผู้แจ้ง",
    "ผู้ประสานงาน",
    "โทรศัพท์ผู้ประสานงาน",
    "ผู้ดำเนินการ (ช่าง)",
    "หน่วยงานช่าง",
    "ผู้มอบหมายงาน",
    "สถานะ",
    "จำนวนรายการอุปกรณ์",
    "จำนวนชิ้นรวม",
    "อนุมัติโดย",
    "วันที่อนุมัติ",
    "รายละเอียดผลการดำเนินงาน",
    "จำนวนรูปผลการดำเนินงาน",
  ];

  const sheet1Rows = workOrders.map((wo, idx) => {
    const itemCount = (wo.items || []).length;
    const totalQty = (wo.items || []).reduce((s, i) => s + i.quantity, 0);
    const reqDate = wo.requestDate?.toDate ? wo.requestDate.toDate().toLocaleDateString("th-TH") : "";
    const uDate = wo.useDate?.toDate ? wo.useDate.toDate().toLocaleDateString("th-TH") : "";
    const appDate = wo.approvedAt?.toDate ? wo.approvedAt.toDate().toLocaleDateString("th-TH") : "";

    return [
      idx + 1,
      `FM-${wo.workOrderNumber}`,
      wo.workType || "",
      reqDate,
      uDate,
      wo.title,
      wo.location,
      wo.description || "",
      wo.requesterName,
      wo.requesterDepartment,
      wo.requesterEmail || "",
      wo.requesterPhone || "",
      wo.coordinatorName || "",
      wo.coordinatorPhone || "",
      wo.workType || "ทีมช่างไฟฟ้า",
      wo.assignedDepartment || "",
      wo.assignorName || "",
      getFMReportStatus(wo),
      itemCount,
      totalQty,
      wo.approvedByName || "",
      appDate,
      wo.completionDetails || "",
      (wo.completionImages || []).length,
    ];
  });

  // Sheet 2: Items Used Line Breakdown
  const sheet2Headers = [
    "ลำดับ",
    "เลขที่ใบงาน",
    "เรื่อง",
    "สถานที่",
    "รหัสอุปกรณ์",
    "ชื่ออุปกรณ์",
    "จำนวนที่ใช้",
    "หน่วย",
    "หมายเหตุอุปกรณ์",
    "ผู้ดำเนินการ (ช่าง)",
    "สถานะใบงาน",
    "วันที่แจ้งงาน",
    "รายละเอียดผลการดำเนินงาน",
  ];

  const sheet2Rows: any[][] = [];
  let lineIdx = 1;
  for (const wo of workOrders) {
    const reqDate = wo.requestDate?.toDate ? wo.requestDate.toDate().toLocaleDateString("th-TH") : "";
    for (const it of wo.items || []) {
      sheet2Rows.push([
        lineIdx++,
        `FM-${wo.workOrderNumber}`,
        wo.title,
        wo.location,
        it.itemCode,
        it.itemName,
        it.quantity,
        it.unit || "ชิ้น",
        it.notes || "",
        wo.workType || "ทีมช่างไฟฟ้า",
        getFMReportStatus(wo),
        reqDate,
        wo.completionDetails || "",
      ]);
    }
  }

  // Sheet 3: Execution Details Summary
  const sheet3Headers = [
    "ลำดับ",
    "เลขที่ใบงาน",
    "เรื่อง",
    "สถานที่",
    "ผู้ดำเนินการ (ช่าง)",
    "สถานะใบงาน",
    "วันที่แจ้งงาน",
    "รายละเอียดผลการดำเนินงาน",
    "จำนวนรูปภาพผลงาน",
  ];

  const sheet3Rows = workOrders.map((wo, idx) => {
    const reqDate = wo.requestDate?.toDate ? wo.requestDate.toDate().toLocaleDateString("th-TH") : "";
    return [
      idx + 1,
      `FM-${wo.workOrderNumber}`,
      wo.title,
      wo.location,
      wo.workType || "ทีมช่างไฟฟ้า",
      getFMReportStatus(wo),
      reqDate,
      wo.completionDetails || "-",
      (wo.completionImages || []).length,
    ];
  });

  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.aoa_to_sheet([sheet1Headers, ...sheet1Rows]);
  const ws2 = XLSX.utils.aoa_to_sheet([sheet2Headers, ...sheet2Rows]);
  const ws3 = XLSX.utils.aoa_to_sheet([sheet3Headers, ...sheet3Rows]);

  XLSX.utils.book_append_sheet(wb, ws1, "สรุปใบงาน FM");
  XLSX.utils.book_append_sheet(wb, ws2, "รายการอุปกรณ์ที่ใช้");
  XLSX.utils.book_append_sheet(wb, ws3, "ผลการดำเนินงาน");

  const cleanMonth = (monthYearStr || "").replace(/[^a-zA-Z0-9ก-๙_-]/g, "_");
  saveExcel(wb, `stoxy-fm-report-${cleanMonth || dateStr()}.xlsx`);
}

// ── Helpers ───────────────────────────────────────────────────
const movementTypeLabel: Record<string, string> = {
  borrow: "ยืม",
  return: "คืน",
  adjustment_in: "รับเข้า",
  adjustment_out: "จ่ายออก",
  transfer: "โอนย้าย",
  disposal: "จำหน่ายออก",
  purchase: "รับซื้อ",
  maintenance_out: "ส่งซ่อม",
  maintenance_in: "รับคืนจากซ่อม",
  lost: "สูญหาย",
  requisition: "เบิก",
};

const statusLabel: Record<string, string> = {
  available: "พร้อมใช้งาน",
  borrowed: "ถูกยืม",
  under_repair: "ซ่อมแซม",
  calibrating: "สอบเทียบ",
  disposed: "จำหน่ายออก",
  lost: "สูญหาย",
};

const conditionLabel: Record<string, string> = {
  excellent: "ดีมาก",
  good: "ดี",
  fair: "พอใช้",
  poor: "แย่",
  broken: "เสีย",
};

const borrowStatusLabel: Record<string, string> = {
  pending_approval: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  borrowed: "ยืมอยู่",
  return_pending: "รอรับทราบ",
  returned: "คืนแล้ว",
  rejected: "ปฏิเสธ",
  overdue: "เกินกำหนด",
  lost: "สูญหาย",
};

function dateStr() {
  return new Date().toISOString().slice(0, 10);
}

// Write xlsx as Blob to avoid browser encoding issues with Thai headers
function saveExcel(wb: XLSX.WorkBook, filename: string) {
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
