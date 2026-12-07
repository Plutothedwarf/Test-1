import "server-only";
import { db, must } from "./supabase";
import { getSettings } from "./settings";
import { loadCommittees, loadPortfolios, loadWaves, releasedPortfolioIds, loadTeam } from "./data";
import { mulberry32, hashString } from "../allocation/rng";

const FIRST = ["Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan", "Ananya", "Diya", "Aadhya", "Saanvi", "Pari", "Myra", "Ira", "Kiara", "Riya", "Anika", "Kabir", "Rohan", "Neha", "Tanvi", "Pranav", "Meera", "Zara", "Yash", "Aditi", "Nikhil", "Sara", "Om", "Rahul", "Sneha", "Dev", "Isha", "Aryan", "Mihika", "Shaurya", "Nisha"];
const LAST = ["Sharma", "Patel", "Iyer", "Nair", "Deshmukh", "Kulkarni", "Joshi", "Mehta", "Shah", "Reddy", "Gupta", "Singh", "Khan", "Pillai", "Rao", "Menon", "Bhatt", "Chopra", "Das", "Fernandes", "Gaikwad", "Jadhav", "Pawar", "Sawant", "Naik"];
const OUTSIDE = ["St. Xavier's College", "Mithibai College", "NM College", "Jai Hind College", "HR College", "Ruia College", "KC College", "Wilson College", "SIES College", "VJTI", "DY Patil University", "NMIMS"];

/**
 * Creates about `count` fake registrations flagged is_test, with varied experience,
 * preferences, colleges and statuses, including some cancellations. No emails are sent.
 */
export async function loadRehearsal(count = 200): Promise<{ created: number; waveName: string }> {
  const s = await getSettings();
  const [committees, portfolios, waves, team] = await Promise.all([loadCommittees(true), loadPortfolios(true), loadWaves(), loadTeam()]);
  const wave = waves.find((w) => w.status === "open") ?? waves.find((w) => w.status === "closed") ?? waves[waves.length - 1];
  if (!wave) throw new Error("Create a wave first.");
  const released = await releasedPortfolioIds(wave.id);
  const usable = portfolios.filter((p) => released.size === 0 || released.has(p.id));
  const eligible = committees.filter((c) => usable.some((p) => p.committee_id === c.id));
  if (eligible.length < 1) throw new Error("Add committees and portfolios (and release them to a wave) first.");

  const seed = Date.now();
  const rng = mulberry32(hashString(String(seed)) % 4294967296);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length)];
  // Popularity weights so some committees are oversubscribed.
  const weights = eligible.map((_, i) => 1 + (eligible.length - i) * 0.6);

  function rankedCommittees() {
    const pool = eligible.map((c, i) => ({ c, w: weights[i] * (0.5 + rng()) }));
    pool.sort((a, b) => b.w - a.w);
    return pool.slice(0, Math.min(4, pool.length)).map((x) => x.c);
  }

  const txnPool: string[] = [];
  const regs: Record<string, unknown>[] = [];
  const prefs: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const id = crypto.randomUUID();
    const first = pick(FIRST);
    const last = pick(LAST);
    const somaiya = rng() < 0.45;
    const college = somaiya ? pick(s.somaiya_colleges) : pick(OUTSIDE);
    const firstTimer = rng() < 0.42;
    const pastEvents = firstTimer ? 0 : 1 + Math.floor(rng() ** 1.6 * 14);
    const awards = firstTimer ? 0 : Math.floor(rng() ** 2 * Math.min(6, pastEvents + 1));
    const heldRole = !firstTimer && rng() < 0.25;
    const cert = !firstTimer && awards > 0 && rng() < 0.5 ? (rng() < 0.8 ? "approved" : "pending") : "none";
    const roll = rng();
    const status = roll < 0.06 ? "cancelled" : roll < 0.14 ? "registered" : roll < 0.17 ? "waitlisted" : "paid";
    let txn = String(100000000000 + Math.floor(rng() * 899999999999));
    if (i > 10 && rng() < 0.015) txn = pick(txnPool); // a few duplicates to exercise the flag
    txnPool.push(txn);
    const email = `${first}.${last}.${i}.${seed % 100000}@rehearsal.test`.toLowerCase();
    const flags: string[] = [];
    if (somaiya && rng() < 0.3) flags.push("somaiya_email_mismatch");
    const ref = team.length && rng() < 0.55 ? pick(team).referral_code : null;
    regs.push({
      id,
      wave_id: wave.id,
      name: `${first} ${last}`,
      email,
      phone: `9${String(Math.floor(rng() * 1e9)).padStart(9, "0")}`,
      college,
      is_somaiya: somaiya,
      first_timer: firstTimer,
      past_events_count: pastEvents,
      awards_count: awards,
      held_chair_role: heldRole,
      experience_text: firstTimer ? "" : `Rehearsal delegate with ${pastEvents} conferences.`,
      accepts_fourth_preference: true,
      certificate_status: cert,
      transaction_id: txn,
      amount_due: somaiya ? s.fee_somaiya : s.fee_outside,
      referral_code: ref,
      status,
      consent: true,
      is_test: true,
      flags,
      was_waitlisted: status === "waitlisted",
    });
    rankedCommittees().forEach((c, k) => {
      const ports = usable.filter((p) => p.committee_id === c.id);
      // Experienced delegates aim at Key seats more often.
      const keyPorts = ports.filter((p) => p.tier === "key");
      let portfolio_id: string | null = null;
      if (rng() < 0.65 && ports.length) {
        portfolio_id = !firstTimer && keyPorts.length && rng() < 0.5 ? pick(keyPorts).id : pick(ports).id;
      }
      prefs.push({ registration_id: id, rank: k + 1, committee_id: c.id, portfolio_id });
    });
  }
  // Flag duplicate transaction ids.
  const seen = new Map<string, number>();
  for (const r of regs) seen.set(r.transaction_id as string, (seen.get(r.transaction_id as string) ?? 0) + 1);
  for (const r of regs) if ((seen.get(r.transaction_id as string) ?? 0) > 1) (r.flags as string[]).push("duplicate_txn");

  for (let i = 0; i < regs.length; i += 100) must(await db().from("registrations").insert(regs.slice(i, i + 100)).select("id"));
  for (let i = 0; i < prefs.length; i += 400) must(await db().from("preferences").insert(prefs.slice(i, i + 400)).select("registration_id"));
  return { created: regs.length, waveName: wave.name };
}

/** Deletes every test registration (preferences, allocations and email log rows cascade) and empty runs. */
export async function deleteRehearsal(): Promise<{ deleted: number; runsRemoved: number }> {
  const { count } = await db().from("registrations").delete({ count: "exact" }).eq("is_test", true);
  const runs = must(await db().from("allocation_runs").select("id, allocations(count)")) as unknown as { id: string; allocations: { count: number }[] }[];
  const empty = runs.filter((r) => (r.allocations?.[0]?.count ?? 0) === 0).map((r) => r.id);
  if (empty.length) await db().from("allocation_runs").delete().in("id", empty);
  return { deleted: count ?? 0, runsRemoved: empty.length };
}
