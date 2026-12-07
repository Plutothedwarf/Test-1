import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/server/supabase";
import { cronAuthorized } from "@/lib/server/cron";

export const dynamic = "force-dynamic";

// Runs a real query so the free Supabase project is not paused for inactivity.
async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const [regs, settings] = await Promise.all([
    db().from("registrations").select("id", { count: "exact", head: true }),
    db().from("settings").select("key").limit(1),
  ]);
  if (regs.error || settings.error) return NextResponse.json({ ok: false, error: regs.error?.message ?? settings.error?.message }, { status: 500 });
  return NextResponse.json({ ok: true, registrations: regs.count, at: new Date().toISOString() });
}

export const GET = handle;
export const POST = handle;
