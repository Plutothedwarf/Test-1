import "server-only";
import { db } from "./supabase";
import { getSettings } from "./settings";
import { loadCommittees, releasedPortfolioIds, loadPortfolios } from "./data";

export type Gate = {
  ok: boolean;
  totalPaid: number;
  minTotal: number;
  minPerCommittee: number;
  perCommittee: { id: string; name: string; count: number; ok: boolean }[];
};

/** Thresholds that unlock the Run Allocation button for a wave. */
export async function allocationGate(waveId: string): Promise<Gate> {
  const [s, committees, portfolios, released] = await Promise.all([
    getSettings(),
    loadCommittees(true),
    loadPortfolios(true),
    releasedPortfolioIds(waveId),
  ]);
  const { data } = await db()
    .from("registrations")
    .select("id, preferences(rank, committee_id)")
    .eq("wave_id", waveId)
    .in("status", ["paid", "allocated"]);
  const rows = (data ?? []) as unknown as { id: string; preferences: { rank: number; committee_id: string }[] }[];
  const firstChoice = new Map<string, number>();
  for (const r of rows) {
    const p1 = r.preferences.find((p) => p.rank === 1);
    if (p1) firstChoice.set(p1.committee_id, (firstChoice.get(p1.committee_id) ?? 0) + 1);
  }
  const inWave = committees.filter((c) => portfolios.some((p) => p.committee_id === c.id && released.has(p.id)));
  const perCommittee = inWave.map((c) => {
    const count = firstChoice.get(c.id) ?? 0;
    return { id: c.id, name: c.name, count, ok: count >= s.threshold_min_per_committee };
  });
  const totalPaid = rows.length;
  return {
    ok: totalPaid >= s.threshold_min_total_paid && perCommittee.every((c) => c.ok) && perCommittee.length > 0,
    totalPaid,
    minTotal: s.threshold_min_total_paid,
    minPerCommittee: s.threshold_min_per_committee,
    perCommittee,
  };
}
