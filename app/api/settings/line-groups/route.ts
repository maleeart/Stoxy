import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import {
  ensureLegacyLineGroupsSeeded,
  fetchLineGroupName,
  getAdminDb,
  verifyAdminRequest,
} from "@/lib/firebase-admin";
import type { LineGroupConfig } from "@/lib/line-summary-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serializeTs(ts: any): string | null {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate().toISOString();
  if (ts._seconds != null) return new Date(ts._seconds * 1000).toISOString();
  return null;
}

export async function GET(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = getAdminDb();
    await ensureLegacyLineGroupsSeeded(db);

    const url = new URL(req.url);
    const shouldRefreshNames = url.searchParams.get("refresh") === "1";

    const snap = await db.collection("line_groups").get();
    const groups: LineGroupConfig[] = await Promise.all(
      snap.docs.map(async (d) => {
        const raw = d.data() || {};
        let groupName: string = raw.groupName || `กลุ่ม LINE (${d.id.slice(0, 8)})`;

        if (shouldRefreshNames && raw.isActive !== false) {
          const freshName = await fetchLineGroupName(d.id);
          if (freshName && freshName !== groupName) {
            groupName = freshName;
            await d.ref.set({ groupName, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
          }
        }

        return {
          groupId: d.id,
          groupName,
          isActive: raw.isActive !== false,
          isEnabled: Boolean(raw.isEnabled),
          receiveMode:
            raw.receiveMode === "morning" || raw.receiveMode === "evening"
              ? raw.receiveMode
              : "both",
          workTypesFilter: Array.isArray(raw.workTypesFilter) ? raw.workTypesFilter : [],
          lastMorningSentDate: raw.lastMorningSentDate,
          lastEveningSentDate: raw.lastEveningSentDate,
          createdAt: serializeTs(raw.createdAt),
          updatedAt: serializeTs(raw.updatedAt),
        };
      })
    );

    groups.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return a.groupName.localeCompare(b.groupName, "th");
    });

    return NextResponse.json({ ok: true, groups });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load LINE groups" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const groupId = String(body?.groupId || "").trim();
    if (!groupId || !groupId.startsWith("C")) {
      return NextResponse.json(
        { ok: false, error: "Group ID ต้องขึ้นต้นด้วยตัว C (เช่น C1234abcd...)" },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const ref = db.collection("line_groups").doc(groupId);
    const snap = await ref.get();
    const groupName = await fetchLineGroupName(groupId);

    if (snap.exists) {
      await ref.set(
        {
          groupId,
          groupName,
          isActive: true,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      await ref.set({
        groupId,
        groupName,
        isActive: true,
        isEnabled: false,
        workTypesFilter: [],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json({ ok: true, groupId, groupName });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to add LINE group" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const groupId = String(body?.groupId || "").trim();
    if (!groupId) {
      return NextResponse.json({ ok: false, error: "Missing groupId" }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection("line_groups").doc(groupId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ ok: false, error: "Group not found" }, { status: 404 });
    }

    const updateData: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (typeof body.isEnabled === "boolean") {
      updateData.isEnabled = snap.data()?.isActive === false ? false : body.isEnabled;
    }
    if (Array.isArray(body.workTypesFilter)) {
      updateData.workTypesFilter = body.workTypesFilter.map((x: any) => String(x));
    }
    if (
      body.receiveMode === "both" ||
      body.receiveMode === "morning" ||
      body.receiveMode === "evening"
    ) {
      updateData.receiveMode = body.receiveMode;
    }

    await ref.set(updateData, { merge: true });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to update LINE group" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const url = new URL(req.url);
    const groupId = (url.searchParams.get("groupId") || "").trim();
    if (!groupId) {
      return NextResponse.json({ ok: false, error: "Missing groupId" }, { status: 400 });
    }

    const db = getAdminDb();
    await db.collection("line_groups").doc(groupId).delete();
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to delete LINE group" },
      { status: 500 }
    );
  }
}
