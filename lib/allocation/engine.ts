/**
 * Allocation engine. Pure TypeScript: no database, no network, no Math.random.
 * Same input and seed always give the same output.
 *
 * Steps
 *  1. Score each delegate from experience (score.ts).
 *  2. Expand each portfolio into seat slots (a portfolio with n free seats gives n slots).
 *  3. Build a cost matrix delegates x slots (lower is better) plus dummy slots for "unplaced".
 *  4. Solve with the Hungarian algorithm.
 *  5. Committee balance loop: trim committees above the cap or above average fill plus tolerance,
 *     keeping the slots whose occupants were happiest, and solve again (up to 5 balance passes).
 *  6. Explain: a one line reason and flags per delegate, plus per committee stats.
 */
import { hungarian } from "./hungarian";
import { pairNoise } from "./rng";
import { delegateScore, type ScoreWeights } from "./score";

export type Tier = "key" | "standard" | "general";

export type EnginePref = { rank: number; committeeId: string; portfolioId: string | null };

export type EngineDelegate = {
  id: string;
  name?: string;
  firstTimer: boolean;
  pastEvents: number;
  awards: number;
  heldRole: boolean;
  certApproved: boolean;
  college: string;
  /** Ended with rank 3 or worse, or was waitlisted, in an earlier wave. */
  carryOver: boolean;
  prefs: EnginePref[];
};

export type EnginePortfolio = {
  id: string;
  committeeId: string;
  name?: string;
  tier: Tier;
  /** Free seats for this run (seats minus those taken by earlier finalized runs). Locked rows are subtracted by the engine. */
  seats: number;
  reservedForFirstTimers: boolean;
  sortOrder?: number;
};

export type EngineCommittee = {
  id: string;
  name?: string;
  /** Remaining capacity for this run (delegate cap minus seats taken by earlier finalized runs). */
  cap: number;
};

export type LockedAssignment = { delegateId: string; portfolioId: string | null; reason?: string };

export type EngineSettings = ScoreWeights & {
  w_merit: number;
  first_timer_key_penalty: number;
  carry_over_boost: number;
  balance_tolerance: number;
  key_gap_threshold: number;
  college_cluster_max: number;
};

export type EngineInput = {
  delegates: EngineDelegate[];
  portfolios: EnginePortfolio[];
  committees: EngineCommittee[];
  locked?: LockedAssignment[];
  settings: EngineSettings;
  seed: string;
};

export type DelegateResult = {
  delegateId: string;
  portfolioId: string | null;
  committeeId: string | null;
  /** Preference rank of the committee placed in, or null if off list or unplaced. */
  rank: number | null;
  score: number;
  cost: number | null;
  locked: boolean;
  reason: string;
  flags: string[];
};

export type CommitteeStat = {
  committeeId: string;
  filled: number;
  cap: number;
  firstTimers: number;
  experienced: number;
  avgScore: number;
  flags: string[];
};

export type EngineOutput = {
  seed: string;
  results: DelegateResult[];
  committeeStats: CommitteeStat[];
  averageFill: number;
  iterations: number;
  unplaced: number;
};

export const RANK_BASE = [0, 2, 4, 6];
export const ANY_PORTFOLIO_EXTRA = 1;
export const DIFFERENT_PORTFOLIO_EXTRA = 3;
export const OFF_LIST_COST = 40;
const INFEASIBLE = 1e6;
const DUMMY = 1000;
const MAX_BALANCE_PASSES = 5;

type Slot = { key: string; portfolio: EnginePortfolio };

/** Cost without the seeded tie-break. Exported for tests and for explaining results. */
export function baseCost(d: EngineDelegate, score: number, p: EnginePortfolio, s: EngineSettings): number {
  if (p.reservedForFirstTimers && p.tier === "standard" && !d.firstTimer) return INFEASIBLE;
  const pref = d.prefs.find((x) => x.committeeId === p.committeeId);
  let cost: number;
  if (pref && pref.rank >= 1 && pref.rank <= 4) {
    const base = RANK_BASE[pref.rank - 1];
    if (pref.portfolioId === p.id) cost = base;
    else if (pref.portfolioId === null) cost = base + ANY_PORTFOLIO_EXTRA;
    else cost = base + DIFFERENT_PORTFOLIO_EXTRA;
  } else {
    cost = OFF_LIST_COST;
  }
  if (p.tier === "key") {
    cost -= score * s.w_merit;
    if (d.firstTimer) cost += s.first_timer_key_penalty;
  }
  if (d.carryOver) cost -= s.carry_over_boost;
  return cost;
}

const normCollege = (c: string) => c.trim().toLowerCase().replace(/\s+/g, " ");

export function allocate(input: EngineInput): EngineOutput {
  const s = input.settings;
  const seed = input.seed;

  // Stable order regardless of how the caller sorted things.
  const delegates = [...input.delegates].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const portfolios = [...input.portfolios].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const committees = [...input.committees].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const portById = new Map(portfolios.map((p) => [p.id, p]));
  const committeeById = new Map(committees.map((c) => [c.id, c]));

  const scores = new Map(delegates.map((d) => [d.id, delegateScore(d, s)]));

  // Locked rows: fixed before solving. They use up seats and count toward committee fill.
  const lockedMap = new Map<string, LockedAssignment>();
  for (const l of input.locked ?? []) lockedMap.set(l.delegateId, l);
  const lockedSeatUse = new Map<string, number>();
  const lockedCommitteeUse = new Map<string, number>();
  for (const l of lockedMap.values()) {
    if (!l.portfolioId) continue;
    const p = portById.get(l.portfolioId);
    lockedSeatUse.set(l.portfolioId, (lockedSeatUse.get(l.portfolioId) ?? 0) + 1);
    if (p) lockedCommitteeUse.set(p.committeeId, (lockedCommitteeUse.get(p.committeeId) ?? 0) + 1);
  }

  const free = delegates.filter((d) => !lockedMap.has(d.id));

  // Expand portfolios into slots.
  const allSlots: Slot[] = [];
  for (const p of portfolios) {
    if (!committeeById.has(p.committeeId)) continue;
    const n = Math.max(0, p.seats - (lockedSeatUse.get(p.id) ?? 0));
    for (let i = 0; i < n; i++) allSlots.push({ key: `${p.id}#${i}`, portfolio: p });
  }

  // Committees in play: those with any slot or any locked delegate.
  const inPlay = committees.filter((c) => allSlots.some((sl) => sl.portfolio.committeeId === c.id) || (lockedCommitteeUse.get(c.id) ?? 0) > 0);

  const noise = (d: EngineDelegate, sl: Slot) => pairNoise(seed, d.id, sl.key);

  let slots = allSlots;
  let assignment: number[] = [];
  let costs: number[][] = [];
  let iterations = 0;
  let balancePasses = 0;

  // Main solve and balance loop.
  for (let guard = 0; guard < 50; guard++) {
    iterations++;
    costs = free.map((d) => {
      const sc = scores.get(d.id)!;
      const row = slots.map((sl) => baseCost(d, sc, sl.portfolio, s) + noise(d, sl));
      for (let k = 0; k < free.length; k++) row.push(DUMMY);
      return row;
    });
    assignment = free.length ? hungarian(costs) : [];

    // Fill per committee, including locked rows.
    const fill = new Map<string, number>();
    for (const c of inPlay) fill.set(c.id, lockedCommitteeUse.get(c.id) ?? 0);
    const occupants = new Map<string, { slotIndex: number; cost: number }[]>();
    assignment.forEach((col, i) => {
      if (col < 0 || col >= slots.length || costs[i][col] >= INFEASIBLE / 2) return;
      const cid = slots[col].portfolio.committeeId;
      fill.set(cid, (fill.get(cid) ?? 0) + 1);
      if (!occupants.has(cid)) occupants.set(cid, []);
      occupants.get(cid)!.push({ slotIndex: col, cost: costs[i][col] });
    });
    const totalPlaced = [...fill.values()].reduce((a, b) => a + b, 0);
    const avg = inPlay.length ? totalPlaced / inPlay.length : 0;
    const tolLimit = Math.floor(avg + s.balance_tolerance);

    // Which committees need trimming?
    const limits = new Map<string, number>();
    let capViolation = false;
    let balanceViolation = false;
    for (const c of inPlay) {
      const f = fill.get(c.id) ?? 0;
      const capLimit = c.cap;
      // Only committees with solver placed occupants can be trimmed (locked rows are never moved).
      const movable = (occupants.get(c.id)?.length ?? 0) > 0;
      const overCap = movable && f > capLimit;
      const overTol = movable && balancePasses < MAX_BALANCE_PASSES && f > tolLimit;
      if (overCap) capViolation = true;
      if (overTol) balanceViolation = true;
      if (overCap || overTol) limits.set(c.id, Math.min(capLimit, overTol ? tolLimit : capLimit));
    }
    if (!capViolation && !balanceViolation) break;
    if (balanceViolation) balancePasses++;

    // Trim: keep the slots whose occupants were happiest, drop the rest of that committee's slots.
    const keep = new Set<number>();
    const trimmed = new Set<string>(limits.keys());
    for (const [cid, limit] of limits) {
      const openForSolve = Math.max(0, limit - (lockedCommitteeUse.get(cid) ?? 0));
      const occ = (occupants.get(cid) ?? []).sort((a, b) => a.cost - b.cost || a.slotIndex - b.slotIndex);
      occ.slice(0, openForSolve).forEach((o) => keep.add(o.slotIndex));
    }
    slots = slots.filter((sl, idx) => !trimmed.has(sl.portfolio.committeeId) || keep.has(idx));
  }

  // ---- Explain results ----
  const results: DelegateResult[] = [];
  const placedPortfolio = new Map<string, string | null>();
  const resultCost = new Map<string, number | null>();

  free.forEach((d, i) => {
    const col = assignment[i];
    const placed = col !== undefined && col >= 0 && col < slots.length && costs[i][col] < INFEASIBLE / 2;
    placedPortfolio.set(d.id, placed ? slots[col].portfolio.id : null);
    resultCost.set(d.id, placed ? costs[i][col] : null);
  });
  for (const l of lockedMap.values()) {
    if (delegates.some((d) => d.id === l.delegateId)) placedPortfolio.set(l.delegateId, l.portfolioId);
  }

  // Committee stats
  const totalPlaced = [...placedPortfolio.values()].filter(Boolean).length;
  const averageFill = inPlay.length ? totalPlaced / inPlay.length : 0;
  const statById = new Map<string, CommitteeStat>();
  for (const c of inPlay) statById.set(c.id, { committeeId: c.id, filled: 0, cap: c.cap, firstTimers: 0, experienced: 0, avgScore: 0, flags: [] });
  const clusterCount = new Map<string, number>();
  for (const d of delegates) {
    const pid = placedPortfolio.get(d.id);
    if (!pid) continue;
    const cid = portById.get(pid)?.committeeId;
    if (!cid) continue;
    const st = statById.get(cid);
    if (!st) continue;
    st.filled++;
    if (d.firstTimer) st.firstTimers++;
    else st.experienced++;
    st.avgScore += scores.get(d.id)!;
    const ck = `${cid}|${normCollege(d.college)}`;
    clusterCount.set(ck, (clusterCount.get(ck) ?? 0) + 1);
  }
  for (const st of statById.values()) {
    st.avgScore = st.filled ? Math.round((st.avgScore / st.filled) * 100) / 100 : 0;
    if (st.filled > averageFill + s.balance_tolerance) st.flags.push("committee_overfilled");
    if (st.filled < averageFill - s.balance_tolerance) st.flags.push("committee_underfilled");
  }

  // Who wanted each portfolio exactly (for the Key gap flag)?
  const exactPickers = new Map<string, EngineDelegate[]>();
  for (const d of delegates) {
    for (const p of d.prefs) {
      if (!p.portfolioId) continue;
      if (!exactPickers.has(p.portfolioId)) exactPickers.set(p.portfolioId, []);
      exactPickers.get(p.portfolioId)!.push(d);
    }
  }

  for (const d of delegates) {
    const sc = scores.get(d.id)!;
    const isLocked = lockedMap.has(d.id);
    const pid = placedPortfolio.get(d.id) ?? null;
    const p = pid ? portById.get(pid) ?? null : null;
    const flags: string[] = [];
    const parts: string[] = [];
    let rank: number | null = null;

    if (!p) {
      flags.push("unplaced");
      parts.push(isLocked ? "Locked as unplaced" : "Unplaced: no eligible seat left");
      if (d.carryOver) parts.push("carry-over next wave");
      results.push({ delegateId: d.id, portfolioId: null, committeeId: null, rank: null, score: sc, cost: null, locked: isLocked, reason: parts.join(", "), flags });
      continue;
    }

    const pref = d.prefs.find((x) => x.committeeId === p.committeeId);
    if (pref) {
      rank = pref.rank;
      if (pref.portfolioId === p.id) parts.push(`Preference ${pref.rank}`);
      else if (pref.portfolioId === null) parts.push(`Preference ${pref.rank}, any portfolio`);
      else parts.push(`Preference ${pref.rank}, different portfolio`);
      if (pref.rank >= 3) flags.push("rank_3_or_4");
    } else {
      parts.push("Off list");
      flags.push("off_list");
    }
    if (isLocked) parts.push(lockedMap.get(d.id)?.reason || "locked by admin");
    if (p.reservedForFirstTimers && p.tier === "standard") parts.push("first-timer reserved seat");
    if (p.tier === "key") {
      parts.push(`Key seat, score ${Math.round(sc * 100) / 100}`);
      const losers = (exactPickers.get(p.id) ?? []).filter((o) => o.id !== d.id && placedPortfolio.get(o.id) !== p.id);
      if (losers.length) {
        const best = Math.max(...losers.map((o) => scores.get(o.id)!));
        if (sc - best < s.key_gap_threshold) flags.push("key_close_gap");
      }
    }
    if (d.carryOver) parts.push("carry-over boost");

    // Seeded draw: someone else had exactly the same cost for this portfolio and missed it.
    if (!isLocked) {
      const mine = baseCost(d, sc, p, s);
      const tied = delegates.some(
        (o) => o.id !== d.id && !lockedMap.has(o.id) && placedPortfolio.get(o.id) !== p.id && Math.abs(baseCost(o, scores.get(o.id)!, p, s) - mine) < 1e-9 &&
          (o.prefs.some((x) => x.portfolioId === p.id) || d.prefs.some((x) => x.portfolioId === p.id)),
      );
      if (tied) parts.push("seeded draw");
    }

    const st = statById.get(p.committeeId);
    if (st) for (const f of st.flags) flags.push(f);
    if ((clusterCount.get(`${p.committeeId}|${normCollege(d.college)}`) ?? 0) > s.college_cluster_max) flags.push("college_cluster");

    results.push({
      delegateId: d.id,
      portfolioId: p.id,
      committeeId: p.committeeId,
      rank,
      score: sc,
      cost: resultCost.get(d.id) ?? null,
      locked: isLocked,
      reason: parts.join(", "),
      flags,
    });
  }

  // Keep the caller's order.
  const order = new Map(input.delegates.map((d, i) => [d.id, i]));
  results.sort((a, b) => (order.get(a.delegateId) ?? 0) - (order.get(b.delegateId) ?? 0));

  return {
    seed,
    results,
    committeeStats: [...statById.values()],
    averageFill: Math.round(averageFill * 100) / 100,
    iterations,
    unplaced: results.filter((r) => r.portfolioId === null).length,
  };
}
