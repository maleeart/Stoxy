import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const mode = body?.mode === "evening" ? "evening" : "morning";
    const reqUrl = new URL(req.url);
    const targetUrl = `${reqUrl.origin}/api/cron/fm-summary?mode=${mode}`;

    const headers: Record<string, string> = {};
    if (process.env.CRON_SECRET) {
      headers["Authorization"] = `Bearer ${process.env.CRON_SECRET}`;
    } else {
      headers["x-internal-test"] = "true";
    }

    const res = await fetch(targetUrl, {
      method: "GET",
      headers,
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to send test message" },
      { status: 500 }
    );
  }
}
