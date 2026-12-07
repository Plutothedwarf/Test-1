import { NextResponse, type NextRequest } from "next/server";
import { adminOrNull } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { fullRows, chairRows, FULL_HEADERS, CHAIR_HEADERS } from "@/lib/server/exports";
import { loadCommittees } from "@/lib/server/data";
import { toCsv } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await adminOrNull();
  if (!admin) return NextResponse.json({ ok: false, error: "Not allowed" }, { status: 401 });
  const type = req.nextUrl.searchParams.get("type") ?? "full";
  const includeTest = req.nextUrl.searchParams.get("test") === "1";
  const committeeId = req.nextUrl.searchParams.get("committee") ?? undefined;
  let csv: string;
  let name: string;
  if (type === "chairs") {
    const committees = await loadCommittees();
    const c = committees.find((x) => x.id === committeeId);
    csv = toCsv(CHAIR_HEADERS, await chairRows(committeeId, includeTest));
    name = `allocations-${(c?.name ?? "all").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
  } else {
    csv = toCsv(FULL_HEADERS, await fullRows(includeTest));
    name = "registrations-full";
  }
  await audit(admin.email, "export_csv", "export", type, null, { committeeId: committeeId ?? null, includeTest });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
