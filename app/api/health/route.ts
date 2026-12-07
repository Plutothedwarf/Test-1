import { NextResponse } from "next/server";
import { db } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

// Public health check for an external uptime monitor. Runs a tiny real query (also keeps the database awake).
export async function GET() {
  const { error } = await db().from("settings").select("key").limit(1);
  if (error) return NextResponse.json({ ok: false }, { status: 503 });
  return NextResponse.json({ ok: true });
}
