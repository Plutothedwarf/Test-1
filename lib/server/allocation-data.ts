import "server-only";
import { db, must } from "./supabase";
import { getSettings } from "./settings";
import { loadCommittees, loadPortfolios, releasedPortfolioIds, takenSeats } from "./data";
import type { EngineCommittee, EngineDelegate, EnginePortfolio, EngineSettings, LockedAssignment } from "../allocation";
import type { Settings } from "../settings-defaults";

export function engineSettings(s: Settings): EngineSettings {
  return {
    w_events: s.w_events,
    cap_events: s.cap_events,
    w_awards: s.w_awards,
    cap_awards: s.cap_awards,
    w_role: s.w_role,
    w_cert: s.w_cert,
    w_merit: s.w_merit,
    first_timer_key_penalty: s.first_timer_key_penalty,
    carry_over_boost: s.carry_over_boost,
    balance_tolerance: s.balance_tolerance,
    key_gap_threshold: s.key_gap_threshold,
    college_cluster_max: s.college_cluster_max,
  };
}

const REG_COLUMNS =
  "id, name, wave_id, first_timer, past_events_count, awards_count, held_chair_role, certificate_status, college, carry_over, was_waitlisted, status, preferences(rank, committee_id, portfolio_id)";

type RegRow = {
  id: string;
  name: string;
  wave_id: string | null;
  first_timer: boolean;
  past_events_count: number;
  awards_count: number;
  held_chair_role: boolean;
  certificate_status: string;
  college: string;
  carry_over: boolean;
  was_waitlisted: boolean;
  status: string;
  preferences: { rank: number; committee_id: string; portfolio_id: string | null }[];
};

/**
 * Pool for a wave: paid registrations of this wave, plus paid registrations from earlier waves
 * (or with no wave) that are still unplaced. Placed delegates become "allocated" when a run is
 * finalized, so they never re-enter. Earlier-wave rows are carry-over candidates.
 */
export async function loadPool(waveId: string): Promise<RegRow[]> {
  const waves = must(await db().from("waves").select("id, created_at")) as { id: string; created_at: string }[];
  const me = waves.find((w) => w.id === waveId);
  const earlier = new Set(waves.filter((w) => me && w.created_at < me.created_at).map((w) => w.id));
  const rows = must(
    await db()
      .from("registrations")
      .select(REG_COLUMNS)
      .eq("status", "paid"),
  ) as RegRow[];
  return rows.filter((r) => r.wave_id === waveId || r.wave_id === null || earlier.has(r.wave_id));
}

export function toEngineDelegate(r: RegRow): EngineDelegate {
  return {
    id: r.id,
    name: r.name,
    firstTimer: r.first_timer,
    pastEvents: r.past_events_count,
    awards: r.awards_count,
    heldRole: r.held_chair_role,
    certApproved: r.certificate_status === "approved",
    college: r.college,
    carryOver: r.carry_over || r.was_waitlisted,
    prefs: [...r.preferences].sort((a, b) => a.rank - b.rank).map((p) => ({ rank: p.rank, committeeId: p.committee_id, portfolioId: p.portfolio_id })),
  };
}

/** Builds the full engine input for a wave and an optional existing draft run (for locks). */
export async function buildEngineInput(waveId: string, runId?: string) {
  const [s, committees, portfolios, released, taken] = await Promise.all([
    getSettings(),
    loadCommittees(true),
    loadPortfolios(true),
    releasedPortfolioIds(waveId),
    takenSeats(runId),
  ]);
  const pool = await loadPool(waveId);

  let locked: LockedAssignment[] = [];
  const lockedIds = new Set<string>();
  if (runId) {
    const rows = must(await db().from("allocations").select("registration_id, portfolio_id, reason").eq("run_id", runId).eq("locked", true)) as {
      registration_id: string;
      portfolio_id: string | null;
      reason: string;
    }[];
    locked = rows.map((r) => ({ delegateId: r.registration_id, portfolioId: r.portfolio_id, reason: "locked by admin" }));
    rows.forEach((r) => lockedIds.add(r.registration_id));
  }
  // Locked delegates must be in the delegate list even if their status changed.
  const poolIds = new Set(pool.map((r) => r.id));
  const missingLocked = [...lockedIds].filter((id) => !poolIds.has(id));
  if (missingLocked.length) {
    const extra = must(
      await db()
        .from("registrations")
        .select(REG_COLUMNS)
        .in("id", missingLocked)
        .neq("status", "cancelled"),
    ) as RegRow[];
    pool.push(...extra);
    const present = new Set(extra.map((r) => r.id));
    locked = locked.filter((l) => poolIds.has(l.delegateId) || present.has(l.delegateId));
  }

  // Remaining capacity per committee after earlier finalized runs.
  const takenByCommittee = new Map<string, number>();
  for (const p of portfolios) {
    const t = taken.get(p.id) ?? 0;
    if (t) takenByCommittee.set(p.committee_id, (takenByCommittee.get(p.committee_id) ?? 0) + t);
  }
  const enginePortfolios: EnginePortfolio[] = portfolios
    .filter((p) => released.has(p.id) || locked.some((l) => l.portfolioId === p.id))
    .map((p) => ({
      id: p.id,
      committeeId: p.committee_id,
      name: p.name,
      tier: p.tier,
      seats: Math.max(0, p.seats - (taken.get(p.id) ?? 0)),
      reservedForFirstTimers: p.reserved_for_first_timers,
      sortOrder: p.sort_order,
    }));
  const engineCommittees: EngineCommittee[] = committees.map((c) => ({
    id: c.id,
    name: c.name,
    cap: Math.max(0, c.delegate_cap - (takenByCommittee.get(c.id) ?? 0)),
  }));

  return {
    settings: s,
    input: {
      delegates: pool.map(toEngineDelegate),
      portfolios: enginePortfolios,
      committees: engineCommittees,
      locked,
      settings: engineSettings(s),
    },
    pool,
  };
}
