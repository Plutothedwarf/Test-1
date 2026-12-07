"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { audit } from "@/lib/server/audit";
import { db, must } from "@/lib/server/supabase";
import { allocationGate } from "@/lib/server/gate";
import { buildEngineInput } from "@/lib/server/allocation-data";
import { takenSeats } from "@/lib/server/data";
import { allocate, randomSeed, type EngineOutput } from "@/lib/allocation";
import { ok, fail, type ActionResult } from "@/lib/action-result";

function refresh() {
  revalidatePath("/admin/allocation");
  revalidatePath("/admin");
  revalidatePath("/admin/registrations");
}

function cleanSeed(v: FormDataEntryValue | null): string {
  const s = String(v ?? "").trim().slice(0, 64);
  return s || randomSeed();
}

function summaryOf(out: EngineOutput, lockedCount: number) {
  return {
    committeeStats: out.committeeStats,
    averageFill: out.averageFill,
    iterations: out.iterations,
    unplaced: out.unplaced,
    locked: lockedCount,
    total: out.results.length,
  };
}

async function insertResults(runId: string, out: EngineOutput, skipLocked: boolean) {
  const rows = out.results
    .filter((r) => !(skipLocked && r.locked))
    .map((r) => ({
      run_id: runId,
      registration_id: r.delegateId,
      portfolio_id: r.portfolioId,
      locked: r.locked,
      reason: r.reason,
      flags: r.flags,
      rank: r.rank,
      score: r.score,
    }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db().from("allocations").insert(rows.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
}

/** Run Allocation: creates a fresh draft for the wave. Never runs on its own. */
export async function runAllocation(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const waveId = String(fd.get("wave_id") ?? "");
    if (!waveId) throw new Error("Choose a wave.");
    const gate = await allocationGate(waveId);
    const override = fd.get("override") === "on";
    if (!gate.ok && !override) throw new Error("Thresholds are not met. Tick the override box to run anyway.");

    const { data: existingFinal } = await db().from("allocation_runs").select("id").eq("wave_id", waveId).eq("status", "finalized").limit(1);
    if (existingFinal?.length) throw new Error("This wave already has a finalized run. Make corrections there, or open a new wave for the remaining delegates.");

    const seed = cleanSeed(fd.get("seed"));
    const { settings, input } = await buildEngineInput(waveId);
    if (!input.delegates.length) throw new Error("No paid, unallocated registrations in this wave.");
    const out = allocate({ ...input, locked: [], seed });

    // One draft per wave: replace older drafts.
    const { data: oldDrafts } = await db().from("allocation_runs").select("id").eq("wave_id", waveId).eq("status", "draft");
    if (oldDrafts?.length) await db().from("allocation_runs").delete().in("id", oldDrafts.map((d) => d.id));

    const run = must(
      await db()
        .from("allocation_runs")
        .insert({ wave_id: waveId, seed, settings_snapshot: settings, summary: summaryOf(out, 0), created_by: admin.email, status: "draft" })
        .select("id")
        .single(),
    ) as { id: string };
    await insertResults(run.id, out, false);
    await audit(admin.email, override && !gate.ok ? "run_allocation_override" : "run_allocation", "allocation_run", run.id, null, {
      wave_id: waveId,
      seed,
      delegates: out.results.length,
      unplaced: out.unplaced,
      gate,
    });
    refresh();
    return ok(`Draft ready with seed "${seed}". ${out.results.length - out.unplaced} placed, ${out.unplaced} unplaced.`);
  } catch (e) {
    return fail(e);
  }
}

/** Re-run around locked rows, keeping them fixed. */
export async function rerunAroundLocks(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const run = must(await db().from("allocation_runs").select("*").eq("id", runId).single()) as { id: string; wave_id: string; status: string; seed: string };
    if (run.status !== "draft") throw new Error("Only draft runs can be re-run.");
    const seed = String(fd.get("seed") ?? "").trim() ? cleanSeed(fd.get("seed")) : run.seed;
    const { settings, input } = await buildEngineInput(run.wave_id, runId);
    const out = allocate({ ...input, seed });
    await db().from("allocations").delete().eq("run_id", runId).eq("locked", false);
    // Refresh reasons and flags on locked rows too.
    for (const r of out.results.filter((x) => x.locked)) {
      await db().from("allocations").update({ reason: r.reason, flags: r.flags, rank: r.rank, score: r.score }).eq("run_id", runId).eq("registration_id", r.delegateId);
    }
    await insertResults(runId, out, true);
    await db()
      .from("allocation_runs")
      .update({ seed, settings_snapshot: { ...settings, locked: input.locked }, summary: summaryOf(out, input.locked.length) })
      .eq("id", runId);
    await audit(admin.email, "rerun_around_locks", "allocation_run", runId, { seed: run.seed }, { seed, locked: input.locked.length, unplaced: out.unplaced });
    refresh();
    return ok(`Re-run done with seed "${seed}". ${input.locked.length} locked rows kept. ${out.unplaced} unplaced.`);
  } catch (e) {
    return fail(e);
  }
}

export async function toggleLock(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const id = String(fd.get("allocation_id"));
    const row = must(await db().from("allocations").select("id, locked, run_id, allocation_runs(status)").eq("id", id).single()) as unknown as {
      id: string;
      locked: boolean;
      allocation_runs: { status: string };
    };
    if (row.allocation_runs.status !== "draft") throw new Error("Finalized runs are locked already.");
    await db().from("allocations").update({ locked: !row.locked }).eq("id", id);
    await audit(admin.email, row.locked ? "unlock_row" : "lock_row", "allocation", id, { locked: row.locked }, { locked: !row.locked });
    refresh();
    return ok(row.locked ? "Unlocked." : "Locked.");
  } catch (e) {
    return fail(e);
  }
}

export async function lockAll(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const value = fd.get("value") === "true";
    await db().from("allocations").update({ locked: value }).eq("run_id", runId).not("portfolio_id", "is", null);
    await audit(admin.email, value ? "lock_all" : "unlock_all", "allocation_run", runId, null, null);
    refresh();
    return ok(value ? "All placed rows locked." : "All rows unlocked.");
  } catch (e) {
    return fail(e);
  }
}

async function runOf(runId: string) {
  return must(await db().from("allocation_runs").select("id, status, wave_id").eq("id", runId).single()) as { id: string; status: string; wave_id: string };
}

async function afterChange(runId: string, status: string, regIds: string[]) {
  if (status !== "finalized") return;
  // Keep registration status in step, and mark released rows for a corrected email.
  for (const regId of regIds) {
    const { data: a } = await db().from("allocations").select("id, portfolio_id, released").eq("run_id", runId).eq("registration_id", regId).single();
    if (!a) continue;
    await db()
      .from("registrations")
      .update({ status: a.portfolio_id ? "allocated" : "paid", carry_over: a.portfolio_id ? undefined : true })
      .eq("id", regId)
      .neq("status", "cancelled");
    if (a.released && a.portfolio_id) await db().from("allocations").update({ needs_resend: true }).eq("id", a.id);
  }
}

async function seatCheck(runId: string, portfolioId: string, ignoreRegIds: string[]) {
  const { data: p } = await db().from("portfolios").select("seats, name").eq("id", portfolioId).single();
  if (!p) throw new Error("Portfolio not found.");
  const taken = (await takenSeats(runId)).get(portfolioId) ?? 0;
  const { data: here } = await db().from("allocations").select("registration_id").eq("run_id", runId).eq("portfolio_id", portfolioId);
  const used = (here ?? []).filter((r) => !ignoreRegIds.includes(r.registration_id)).length;
  return { free: p.seats - taken - used, name: p.name as string };
}

export async function swapDelegates(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const a = String(fd.get("a"));
    const b = String(fd.get("b"));
    if (!a || !b || a === b) throw new Error("Pick two different delegates.");
    const run = await runOf(runId);
    const rows = must(await db().from("allocations").select("id, registration_id, portfolio_id, flags, reason").eq("run_id", runId).in("registration_id", [a, b])) as {
      id: string;
      registration_id: string;
      portfolio_id: string | null;
      flags: string[];
      reason: string;
    }[];
    const ra = rows.find((r) => r.registration_id === a);
    const rb = rows.find((r) => r.registration_id === b);
    if (!ra || !rb) throw new Error("Both delegates must be in this run.");
    const mark = (f: string[]) => [...new Set([...f.filter((x) => x !== "unplaced"), "moved_by_admin"])];
    await db().from("allocations").update({ portfolio_id: rb.portfolio_id, reason: "Swapped by admin", flags: mark(ra.flags), updated_at: new Date().toISOString() }).eq("id", ra.id);
    await db().from("allocations").update({ portfolio_id: ra.portfolio_id, reason: "Swapped by admin", flags: mark(rb.flags), updated_at: new Date().toISOString() }).eq("id", rb.id);
    await afterChange(runId, run.status, [a, b]);
    await audit(admin.email, "swap", "allocation_run", runId, { [a]: ra.portfolio_id, [b]: rb.portfolio_id }, { [a]: rb.portfolio_id, [b]: ra.portfolio_id });
    refresh();
    return ok("Swapped.");
  } catch (e) {
    return fail(e);
  }
}

export async function moveDelegate(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const regId = String(fd.get("registration_id"));
    const portfolioId = String(fd.get("portfolio_id") ?? "") || null;
    const force = fd.get("force") === "on";
    const run = await runOf(runId);
    const row = must(await db().from("allocations").select("id, portfolio_id, flags").eq("run_id", runId).eq("registration_id", regId).single()) as {
      id: string;
      portfolio_id: string | null;
      flags: string[];
    };
    if (portfolioId) {
      const chk = await seatCheck(runId, portfolioId, [regId]);
      if (chk.free <= 0 && !force) throw new Error(`${chk.name} has no free seat. Tick "allow over capacity" to move anyway, or swap instead.`);
    }
    const flags = [...new Set([...row.flags.filter((x) => x !== "unplaced"), "moved_by_admin", ...(portfolioId ? [] : ["unplaced"])])];
    await db()
      .from("allocations")
      .update({ portfolio_id: portfolioId, reason: portfolioId ? "Moved by admin" : "Removed by admin", flags, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    await afterChange(runId, run.status, [regId]);
    await audit(admin.email, "move", "allocation", row.id, { portfolio_id: row.portfolio_id }, { portfolio_id: portfolioId });
    refresh();
    return ok("Moved.");
  } catch (e) {
    return fail(e);
  }
}

/** Finalize: locks the run. Placed delegates become "allocated". Nothing is visible to delegates yet. */
export async function finalizeRun(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const run = await runOf(runId);
    if (run.status !== "draft") throw new Error("Already finalized.");
    const rows = must(await db().from("allocations").select("registration_id, portfolio_id, rank").eq("run_id", runId)) as {
      registration_id: string;
      portfolio_id: string | null;
      rank: number | null;
    }[];
    // Capacity sanity check.
    const taken = await takenSeats();
    const { data: ports } = await db().from("portfolios").select("id, name, seats");
    const use = new Map<string, number>();
    for (const r of rows) if (r.portfolio_id) use.set(r.portfolio_id, (use.get(r.portfolio_id) ?? 0) + 1);
    const over = (ports ?? []).filter((p) => (use.get(p.id) ?? 0) + (taken.get(p.id) ?? 0) > p.seats);
    if (over.length && fd.get("force") !== "on") {
      throw new Error(`Over capacity: ${over.map((p) => p.name).join(", ")}. Fix it or tick "finalize anyway".`);
    }

    const placed = rows.filter((r) => r.portfolio_id).map((r) => r.registration_id);
    const unplaced = rows.filter((r) => !r.portfolio_id).map((r) => r.registration_id);
    const lowRank = rows.filter((r) => r.portfolio_id && (r.rank === null || r.rank >= 3)).map((r) => r.registration_id);
    for (let i = 0; i < placed.length; i += 300) {
      await db().from("registrations").update({ status: "allocated" }).in("id", placed.slice(i, i + 300)).eq("status", "paid");
    }
    // Carry-over for later waves: unplaced, or placed at rank 3 or worse.
    const carry = [...unplaced, ...lowRank];
    for (let i = 0; i < carry.length; i += 300) {
      await db().from("registrations").update({ carry_over: true }).in("id", carry.slice(i, i + 300));
    }
    await db().from("allocations").update({ locked: true }).eq("run_id", runId);
    await db().from("allocation_runs").update({ status: "finalized", finalized_at: new Date().toISOString() }).eq("id", runId);
    await db().from("waves").update({ status: "allocated" }).eq("id", run.wave_id).in("status", ["closed", "open"]);
    await audit(admin.email, "finalize", "allocation_run", runId, { status: "draft" }, { status: "finalized", placed: placed.length, unplaced: unplaced.length });
    refresh();
    revalidatePath("/admin/waves");
    return ok(`Finalized. ${placed.length} allocated, ${unplaced.length} unplaced (kept as paid for a later wave). Release from the Emails section below when ready.`);
  } catch (e) {
    return fail(e);
  }
}

export async function discardDraft(_p: ActionResult, fd: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const runId = String(fd.get("run_id"));
    const run = await runOf(runId);
    if (run.status !== "draft") throw new Error("Only drafts can be discarded.");
    await db().from("allocation_runs").delete().eq("id", runId);
    await audit(admin.email, "discard_draft", "allocation_run", runId, null, null);
    refresh();
    return ok("Draft discarded.");
  } catch (e) {
    return fail(e);
  }
}
