import "server-only";
import { db, must } from "./supabase";
import type { Committee, Portfolio, Wave, TeamMember } from "../types";

export async function loadCommittees(activeOnly = false): Promise<Committee[]> {
  let q = db().from("committees").select("*").order("sort_order").order("name");
  if (activeOnly) q = q.eq("active", true);
  return must(await q) as Committee[];
}

export async function loadPortfolios(activeOnly = false): Promise<Portfolio[]> {
  let q = db().from("portfolios").select("*").order("sort_order").order("name");
  if (activeOnly) q = q.eq("active", true);
  return must(await q) as Portfolio[];
}

export async function loadWaves(): Promise<Wave[]> {
  return must(await db().from("waves").select("*").order("created_at")) as Wave[];
}

/** The wave currently accepting registrations, respecting opens_at and closes_at if set. */
export async function openWave(): Promise<Wave | null> {
  const { data } = await db().from("waves").select("*").eq("status", "open").maybeSingle();
  if (!data) return null;
  const w = data as Wave;
  const now = Date.now();
  if (w.opens_at && new Date(w.opens_at).getTime() > now) return null;
  if (w.closes_at && new Date(w.closes_at).getTime() < now) return null;
  return w;
}

export async function waveOpenRaw(): Promise<Wave | null> {
  const { data } = await db().from("waves").select("*").eq("status", "open").maybeSingle();
  return (data as Wave) ?? null;
}

export async function releasedPortfolioIds(waveId: string): Promise<Set<string>> {
  const rows = must(await db().from("wave_portfolios").select("portfolio_id").eq("wave_id", waveId)) as { portfolio_id: string }[];
  return new Set(rows.map((r) => r.portfolio_id));
}

export async function allWavePortfolios(): Promise<{ wave_id: string; portfolio_id: string }[]> {
  return must(await db().from("wave_portfolios").select("wave_id, portfolio_id")) as { wave_id: string; portfolio_id: string }[];
}

/**
 * Seats already taken per portfolio by finalized runs (optionally excluding one run).
 * Cancelled delegates have their allocation rows removed, so they free their seat.
 */
export async function takenSeats(excludeRunId?: string): Promise<Map<string, number>> {
  const rows = must(
    await db()
      .from("allocations")
      .select("portfolio_id, run_id, allocation_runs!inner(status)")
      .eq("allocation_runs.status", "finalized")
      .not("portfolio_id", "is", null),
  ) as unknown as { portfolio_id: string; run_id: string }[];
  const m = new Map<string, number>();
  for (const r of rows) {
    if (excludeRunId && r.run_id === excludeRunId) continue;
    m.set(r.portfolio_id, (m.get(r.portfolio_id) ?? 0) + 1);
  }
  return m;
}

export async function loadTeam(): Promise<TeamMember[]> {
  return must(await db().from("team_members").select("*").order("name")) as TeamMember[];
}

/** Count of registrations that hold a place (not waitlisted, not cancelled, not test). */
export async function placeHoldingCount(includeTest = false): Promise<number> {
  let q = db().from("registrations").select("id", { count: "exact", head: true }).in("status", ["registered", "paid", "allocated"]);
  if (!includeTest) q = q.eq("is_test", false);
  const { count } = await q;
  return count ?? 0;
}

export { fmtDate } from "../format";
