import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/lib/server/cron";
import { syncSheetNow } from "@/lib/server/sheet";
import { audit } from "@/lib/server/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const r = await syncSheetNow();
    if (r.ok) await audit("cron", "sheet_sync", "sheet", null, null, { rows: r.rows });
    return NextResponse.json(r, { status: r.ok ? 200 : 502 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
