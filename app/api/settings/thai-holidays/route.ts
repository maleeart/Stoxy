import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/firebase-admin";
import { getUpcomingThaiHolidays } from "@/lib/thai-holidays";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const holidays = await getUpcomingThaiHolidays(todayKey, 3);
  return NextResponse.json({ ok: true, holidays });
}
