import "server-only";
import { db, must } from "./supabase";
import { loadCommittees, loadPortfolios, loadTeam } from "./data";
import { referralStats } from "./team";
import { TIER_LABEL, type Registration } from "../types";

type Row = Registration & { preferences: { rank: number; committee_id: string; portfolio_id: string | null }[] };

export async function exportData(includeTest = false) {
  const [committees, portfolios, regsRaw, allocs] = await Promise.all([
    loadCommittees(),
    loadPortfolios(),
    db().from("registrations").select("*, preferences(rank, committee_id, portfolio_id)").order("created_at"),
    db().from("allocations").select("registration_id, portfolio_id, released, reason, allocation_runs!inner(status)").eq("allocation_runs.status", "finalized"),
  ]);
  const regs = (must(regsRaw) as Row[]).filter((r) => includeTest || !r.is_test);
  const comById = new Map(committees.map((c) => [c.id, c]));
  const portById = new Map(portfolios.map((p) => [p.id, p]));
  const allocBy = new Map<string, { portfolio_id: string | null; released: boolean; reason: string }>();
  for (const a of (must(allocs) as unknown as { registration_id: string; portfolio_id: string | null; released: boolean; reason: string }[])) {
    allocBy.set(a.registration_id, a);
  }
  const prefText = (r: Row, rank: number) => {
    const p = r.preferences.find((x) => x.rank === rank);
    if (!p) return "";
    return `${comById.get(p.committee_id)?.name ?? "?"}: ${p.portfolio_id ? portById.get(p.portfolio_id)?.name ?? "?" : "Any"}`;
  };
  return { regs, comById, portById, allocBy, prefText, committees, portfolios };
}

export const FULL_HEADERS = [
  "Registered at", "Name", "Email", "Phone", "College", "Somaiya", "Status", "First-timer", "Past events", "Awards", "Held role",
  "Certificate", "Transaction ID", "Amount", "Referral", "Pref 1", "Pref 2", "Pref 3", "Pref 4",
  "Allocated committee", "Allocated portfolio", "Released", "Flags", "Admin notes", "Test",
];

export async function fullRows(includeTest = false): Promise<unknown[][]> {
  const { regs, allocBy, portById, comById, prefText } = await exportData(includeTest);
  return regs.map((r) => {
    const a = allocBy.get(r.id);
    const p = a?.portfolio_id ? portById.get(a.portfolio_id) : undefined;
    return [
      new Date(r.created_at).toISOString(), r.name, r.email, r.phone, r.college, r.is_somaiya ? "yes" : "no", r.status,
      r.first_timer ? "yes" : "no", r.past_events_count, r.awards_count, r.held_chair_role ? "yes" : "no",
      r.certificate_status, r.transaction_id ?? "", r.amount_due, r.referral_code ?? "",
      prefText(r, 1), prefText(r, 2), prefText(r, 3), prefText(r, 4),
      p ? comById.get(p.committee_id)?.name ?? "" : "", p?.name ?? "", a?.released ? "yes" : "no",
      r.flags.join("; "), r.admin_notes, r.is_test ? "yes" : "no",
    ];
  });
}

export const CHAIR_HEADERS = ["Committee", "Portfolio", "Tier", "Name", "Email", "Phone", "College", "First-timer", "Past events", "Awards", "Held role", "Experience"];

/** Allocated delegates for chairs, one committee or all. */
export async function chairRows(committeeId?: string, includeTest = false): Promise<unknown[][]> {
  const { regs, allocBy, portById, comById } = await exportData(includeTest);
  const out: { sort: string; row: unknown[] }[] = [];
  for (const r of regs) {
    if (r.status === "cancelled") continue;
    const a = allocBy.get(r.id);
    const p = a?.portfolio_id ? portById.get(a.portfolio_id) : undefined;
    if (!p) continue;
    if (committeeId && p.committee_id !== committeeId) continue;
    const c = comById.get(p.committee_id);
    out.push({
      sort: `${String(c?.sort_order ?? 0).padStart(5, "0")}|${c?.name}|${String(p.sort_order).padStart(5, "0")}|${p.name}|${r.name}`,
      row: [c?.name ?? "", p.name, TIER_LABEL[p.tier], r.name, r.email, r.phone, r.college, r.first_timer ? "yes" : "no", r.past_events_count, r.awards_count, r.held_chair_role ? "yes" : "no", r.experience_text],
    });
  }
  return out.sort((a, b) => a.sort.localeCompare(b.sort)).map((x) => x.row);
}

export async function sheetTabs() {
  const [full, chairs, team, stats] = await Promise.all([fullRows(false), chairRows(undefined, false), loadTeam(), referralStats()]);
  const board = team
    .map((t) => ({ t, s: stats.get(t.referral_code) ?? { total: 0, paid: 0, allocated: 0 } }))
    .sort((a, b) => b.s.paid - a.s.paid)
    .map(({ t, s }) => [t.name, t.referral_code, s.total, s.paid, s.allocated]);
  const stringify = (rows: unknown[][]) => rows.map((r) => r.map((v) => (v === null || v === undefined ? "" : typeof v === "number" ? v : String(v))));
  return [
    { name: "Registrations", headers: FULL_HEADERS, rows: stringify(full) },
    { name: "Allocations", headers: CHAIR_HEADERS, rows: stringify(chairs) },
    { name: "Leaderboard", headers: ["Member", "Code", "Total", "Paid", "Allocated"], rows: stringify(board) },
  ];
}
