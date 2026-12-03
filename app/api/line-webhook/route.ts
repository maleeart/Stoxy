import { NextResponse } from "next/server";

const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN;

async function replyLine(replyToken: string, text: string) {
  if (!TOKEN || !replyToken) return;
  await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: "text", text }],
    }),
  });
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "Stoxy LINE Webhook" });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const events = Array.isArray(body?.events) ? body.events : [];

    for (const event of events) {
      const sourceType = event?.source?.type;
      const groupId = event?.source?.groupId;

      if (sourceType === "group" && groupId) {
        console.log(`[LINE Webhook] event=${event.type} groupId=${groupId}`);

        const text = (event?.message?.text ?? "").trim().toLowerCase();
        if (event.type === "message" && (text === "/groupid" || text === "groupid")) {
          await replyLine(
            event.replyToken,
            `📌 Group ID ของกลุ่มนี้คือ:\n${groupId}\n\nนำรหัสนี้ไปใส่ใน Vercel Environment Variable ชื่อ LINE_GROUP_ID ได้เลยครับ`
          );
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[LINE Webhook] Error:", err);
    return NextResponse.json({ ok: true });
  }
}
