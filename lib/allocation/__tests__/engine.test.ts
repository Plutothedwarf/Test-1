import { describe, it, expect } from "vitest";
import { allocate, baseCost, type EngineDelegate, type EnginePortfolio, type EngineCommittee, type EngineSettings } from "../engine";
import { hungarian } from "../hungarian";
import { delegateScore } from "../score";
import { mulberry32 } from "../rng";

const S: EngineSettings = {
  w_events: 2,
  cap_events: 10,
  w_awards: 3,
  cap_awards: 5,
  w_role: 4,
  w_cert: 3,
  w_merit: 0.5,
  first_timer_key_penalty: 15,
  carry_over_boost: 3,
  balance_tolerance: 5,
  key_gap_threshold: 2,
  college_cluster_max: 10,
};

let n = 0;
function del(partial: Partial<EngineDelegate> & { prefs: EngineDelegate["prefs"] }): EngineDelegate {
  n++;
  return {
    id: partial.id ?? `d${String(n).padStart(4, "0")}`,
    firstTimer: true,
    pastEvents: 0,
    awards: 0,
    heldRole: false,
    certApproved: false,
    college: `College ${n}`,
    carryOver: false,
    ...partial,
  };
}

const port = (id: string, committeeId: string, extra: Partial<EnginePortfolio> = {}): EnginePortfolio => ({
  id,
  committeeId,
  tier: "general",
  seats: 1,
  reservedForFirstTimers: false,
  ...extra,
});

const com = (id: string, cap = 50): EngineCommittee => ({ id, cap });

const pref = (rank: number, committeeId: string, portfolioId: string | null = null) => ({ rank, committeeId, portfolioId });

function resultOf(out: ReturnType<typeof allocate>, id: string) {
  const r = out.results.find((x) => x.delegateId === id);
  if (!r) throw new Error(`no result for ${id}`);
  return r;
}

describe("hungarian", () => {
  it("finds the minimum cost assignment", () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    const a = hungarian(cost);
    const total = a.reduce((s, c, i) => s + cost[i][c], 0);
    expect(total).toBe(5); // 1 + 2 + 2
    expect(new Set(a).size).toBe(3);
  });

  it("matches brute force on random rectangular matrices", () => {
    const rng = mulberry32(42);
    for (let t = 0; t < 30; t++) {
      const rows = 1 + Math.floor(rng() * 5);
      const cols = rows + Math.floor(rng() * 3);
      const cost = Array.from({ length: rows }, () => Array.from({ length: cols }, () => Math.round(rng() * 20 - 5)));
      const a = hungarian(cost);
      const got = a.reduce((s, c, i) => s + cost[i][c], 0);
      // brute force
      let best = Infinity;
      const used = new Array(cols).fill(false);
      const rec = (i: number, acc: number) => {
        if (i === rows) {
          best = Math.min(best, acc);
          return;
        }
        for (let j = 0; j < cols; j++) {
          if (used[j]) continue;
          used[j] = true;
          rec(i + 1, acc + cost[i][j]);
          used[j] = false;
        }
      };
      rec(0, 0);
      expect(got).toBe(best);
    }
  });
});

describe("score", () => {
  it("gives first-timers 0 and applies caps and weights", () => {
    expect(delegateScore({ firstTimer: true, pastEvents: 9, awards: 9, heldRole: true, certApproved: true }, S)).toBe(0);
    // min(12,10)*2 + min(7,5)*3 + 4 + 3 = 20 + 15 + 7 = 42
    expect(delegateScore({ firstTimer: false, pastEvents: 12, awards: 7, heldRole: true, certApproved: true }, S)).toBe(42);
    expect(delegateScore({ firstTimer: false, pastEvents: 1, awards: 0, heldRole: false, certApproved: false }, S)).toBe(2);
  });
});

describe("cost matrix", () => {
  const d = del({ id: "x", prefs: [pref(1, "A", "a1"), pref(2, "B"), pref(3, "C", "c1"), pref(4, "D", "d1")] });
  it("uses rank bases, any and different portfolio extras, and off list cost", () => {
    expect(baseCost(d, 0, port("a1", "A"), S)).toBe(0);
    expect(baseCost(d, 0, port("a2", "A"), S)).toBe(3);
    expect(baseCost(d, 0, port("b1", "B"), S)).toBe(3); // rank 2 base 2 + any 1
    expect(baseCost(d, 0, port("c1", "C"), S)).toBe(4);
    expect(baseCost(d, 0, port("d1", "D"), S)).toBe(6);
    expect(baseCost(d, 0, port("e1", "E"), S)).toBe(40);
  });
  it("adds the first-timer penalty on Key slots and subtracts merit for experienced delegates", () => {
    expect(baseCost(d, 0, port("a1", "A", { tier: "key" }), S)).toBe(15);
    const exp = { ...d, firstTimer: false };
    expect(baseCost(exp, 10, port("a1", "A", { tier: "key" }), S)).toBe(-5);
  });
  it("blocks non first-timers from reserved Standard seats", () => {
    const exp = { ...d, firstTimer: false };
    expect(baseCost(exp, 0, port("a1", "A", { tier: "standard", reservedForFirstTimers: true }), S)).toBeGreaterThan(1000);
    expect(baseCost(d, 0, port("a1", "A", { tier: "standard", reservedForFirstTimers: true }), S)).toBe(0);
  });
});

describe("allocate", () => {
  it("respects preference order when there is room", () => {
    const delegates = [
      del({ id: "d1", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "d2", prefs: [pref(1, "B", "b2"), pref(2, "A"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "d3", prefs: [pref(1, "C", "c1"), pref(2, "A"), pref(3, "B"), pref(4, "D")] }),
    ];
    const portfolios = [port("a1", "A"), port("a2", "A"), port("b1", "B"), port("b2", "B"), port("c1", "C"), port("c2", "C"), port("d1", "D")];
    const out = allocate({ delegates, portfolios, committees: [com("A"), com("B"), com("C"), com("D")], settings: S, seed: "s1" });
    expect(resultOf(out, "d1").portfolioId).toBe("a1");
    expect(resultOf(out, "d2").portfolioId).toBe("b2");
    expect(resultOf(out, "d3").portfolioId).toBe("c1");
    for (const r of out.results) {
      expect(r.rank).toBe(1);
      expect(r.reason.startsWith("Preference 1")).toBe(true);
    }
  });

  it("gives the second choice to the delegate who loses a contested seat", () => {
    const delegates = [
      del({ id: "d1", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "d2", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1"), pref(3, "C"), pref(4, "D")] }),
    ];
    const portfolios = [port("a1", "A"), port("b1", "B"), port("c1", "C"), port("d1", "D")];
    const out = allocate({ delegates, portfolios, committees: [com("A"), com("B"), com("C"), com("D")], settings: S, seed: "s" });
    const got = out.results.map((r) => r.portfolioId).sort();
    expect(got).toEqual(["a1", "b1"]);
    const winner = out.results.find((r) => r.portfolioId === "a1")!;
    expect(winner.reason).toContain("seeded draw");
  });

  it("reserves first-timer Standard seats for first-timers only", () => {
    const delegates = [
      del({ id: "exp", firstTimer: false, pastEvents: 3, prefs: [pref(1, "A", "r1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "ft", firstTimer: true, prefs: [pref(1, "A", "r1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
    ];
    const portfolios = [port("r1", "A", { tier: "standard", reservedForFirstTimers: true }), port("b1", "B"), port("c1", "C"), port("d1", "D")];
    for (const seed of ["a", "b", "c", "d", "e"]) {
      const out = allocate({ delegates, portfolios, committees: [com("A"), com("B"), com("C"), com("D")], settings: S, seed });
      expect(resultOf(out, "ft").portfolioId).toBe("r1");
      expect(resultOf(out, "ft").reason).toContain("first-timer reserved seat");
      expect(resultOf(out, "exp").portfolioId).not.toBe("r1");
    }
  });

  it("never seats an experienced delegate in a reserved seat, even if it is the only one", () => {
    const delegates = [del({ id: "exp", firstTimer: false, pastEvents: 1, prefs: [pref(1, "A", "r1")] })];
    const out = allocate({
      delegates,
      portfolios: [port("r1", "A", { tier: "standard", reservedForFirstTimers: true })],
      committees: [com("A")],
      settings: S,
      seed: "x",
    });
    expect(resultOf(out, "exp").portfolioId).toBeNull();
    expect(resultOf(out, "exp").flags).toContain("unplaced");
  });

  it("gives Key seats to the highest scores", () => {
    const delegates = [
      del({ id: "low", firstTimer: false, pastEvents: 1, prefs: [pref(1, "A", "k1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "high", firstTimer: false, pastEvents: 8, awards: 4, heldRole: true, prefs: [pref(1, "A", "k1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "mid", firstTimer: false, pastEvents: 4, awards: 1, prefs: [pref(1, "A", "k1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
      del({ id: "first", firstTimer: true, prefs: [pref(1, "A", "k1"), pref(2, "B"), pref(3, "C"), pref(4, "D")] }),
    ];
    const portfolios = [port("k1", "A", { tier: "key" }), port("k2", "A", { tier: "key" }), port("b1", "B", { seats: 5 }), port("c1", "C"), port("d1", "D")];
    for (const seed of ["1", "2", "3"]) {
      const out = allocate({ delegates, portfolios, committees: [com("A"), com("B"), com("C"), com("D")], settings: S, seed });
      expect(resultOf(out, "high").portfolioId).toBe("k1");
      // The second Key seat in A goes to the next best score, not the first-timer.
      expect(resultOf(out, "mid").portfolioId).toBe("k2");
      expect(resultOf(out, "first").portfolioId).toBe("b1");
      expect(resultOf(out, "high").reason).toContain("Key seat");
    }
  });

  it("flags a Key seat won by a small score gap", () => {
    const delegates = [
      del({ id: "a", firstTimer: false, pastEvents: 3, prefs: [pref(1, "A", "k1"), pref(2, "B")] }), // 6
      del({ id: "b", firstTimer: false, pastEvents: 2, awards: 0, heldRole: false, certApproved: false, prefs: [pref(1, "A", "k1"), pref(2, "B")] }), // 4
    ];
    const out = allocate({
      delegates,
      portfolios: [port("k1", "A", { tier: "key" }), port("b1", "B", { seats: 2 })],
      committees: [com("A"), com("B")],
      settings: { ...S, key_gap_threshold: 3 },
      seed: "gap",
    });
    expect(resultOf(out, "a").portfolioId).toBe("k1");
    expect(resultOf(out, "a").flags).toContain("key_close_gap");
  });

  it("gives identical results for the same seed", () => {
    const rng = mulberry32(7);
    const committees = ["A", "B", "C", "D", "E"].map((c) => com(c));
    const portfolios: EnginePortfolio[] = [];
    for (const c of committees) for (let i = 0; i < 12; i++) portfolios.push(port(`${c.id}${i}`, c.id, { tier: i < 2 ? "key" : i < 6 ? "standard" : "general", reservedForFirstTimers: i === 5 }));
    const delegates = Array.from({ length: 50 }, (_, i) => {
      const order = [...committees].sort(() => rng() - 0.5).slice(0, 4);
      return del({
        id: `r${i}`,
        firstTimer: rng() < 0.4,
        pastEvents: Math.floor(rng() * 6),
        awards: Math.floor(rng() * 3),
        prefs: order.map((c, k) => pref(k + 1, c.id, rng() < 0.6 ? `${c.id}${Math.floor(rng() * 12)}` : null)),
      });
    });
    const a = allocate({ delegates, portfolios, committees, settings: S, seed: "same-seed" });
    const b = allocate({ delegates: [...delegates].reverse(), portfolios: [...portfolios].reverse(), committees, settings: S, seed: "same-seed" });
    const pick = (o: typeof a) => Object.fromEntries(o.results.map((r) => [r.delegateId, [r.portfolioId, r.reason, r.flags.join("|")]]));
    expect(pick(a)).toEqual(pick(b));
    const c = allocate({ delegates, portfolios, committees, settings: S, seed: "other-seed" });
    expect(c.seed).toBe("other-seed");
  });

  it("applies the carry-over boost", () => {
    // The brief defines the boost as minus 3 on every slot. A uniform offset decides who gets a
    // scarce seat at all (and who keeps a seat when a committee is trimmed); it cannot change
    // which of two seats a delegate gets when everyone is placed.
    const delegates = [
      del({ id: "plain", prefs: [pref(1, "A", "a1")] }),
      del({ id: "carry", carryOver: true, prefs: [pref(1, "A", "a1")] }),
    ];
    for (const seed of ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]) {
      const out = allocate({ delegates, portfolios: [port("a1", "A")], committees: [com("A")], settings: S, seed });
      expect(resultOf(out, "carry").portfolioId).toBe("a1");
      expect(resultOf(out, "carry").reason).toContain("carry-over boost");
      expect(resultOf(out, "plain").portfolioId).toBeNull();
    }
  });

  it("keeps carry-over delegates when the balance loop trims a committee", () => {
    const delegates = [
      ...Array.from({ length: 9 }, (_, i) => del({ id: `n${i}`, prefs: [pref(1, "A"), pref(2, "B")] })),
      del({ id: "zcarry", carryOver: true, prefs: [pref(1, "A"), pref(2, "B")] }),
    ];
    for (const seed of ["t1", "t2", "t3", "t4"]) {
      const out = allocate({
        delegates,
        portfolios: [port("A1", "A", { seats: 10 }), port("B1", "B", { seats: 10 })],
        committees: [com("A"), com("B")],
        settings: { ...S, balance_tolerance: 1 },
        seed,
      });
      expect(resultOf(out, "zcarry").committeeId).toBe("A");
      expect(out.results.filter((r) => r.committeeId === "A").length).toBeLessThanOrEqual(6);
    }
  });

  it("runs the committee balance loop", () => {
    // 30 delegates all want A first. A, B, C have 30 seats each.
    const delegates = Array.from({ length: 30 }, (_, i) => del({ id: `b${String(i).padStart(2, "0")}`, prefs: [pref(1, "A"), pref(2, "B"), pref(3, "C")] }));
    const portfolios = [port("A1", "A", { seats: 30 }), port("B1", "B", { seats: 30 }), port("C1", "C", { seats: 30 })];
    const out = allocate({ delegates, portfolios, committees: [com("A"), com("B"), com("C")], settings: { ...S, balance_tolerance: 2 }, seed: "bal" });
    const fill = (cid: string) => out.results.filter((r) => r.committeeId === cid).length;
    // Average is 10, so no committee should exceed 12.
    expect(fill("A")).toBeLessThanOrEqual(12);
    expect(fill("A") + fill("B") + fill("C")).toBe(30);
    expect(out.iterations).toBeGreaterThan(1);
    expect(out.unplaced).toBe(0);
  });

  it("respects committee caps", () => {
    const delegates = Array.from({ length: 10 }, (_, i) => del({ id: `c${i}`, prefs: [pref(1, "A"), pref(2, "B")] }));
    const out = allocate({
      delegates,
      portfolios: [port("A1", "A", { seats: 10 }), port("B1", "B", { seats: 10 })],
      committees: [com("A", 4), com("B", 10)],
      settings: { ...S, balance_tolerance: 100 },
      seed: "cap",
    });
    expect(out.results.filter((r) => r.committeeId === "A").length).toBe(4);
    expect(out.results.filter((r) => r.committeeId === "B").length).toBe(6);
  });

  it("reports surplus delegates as unplaced", () => {
    const delegates = Array.from({ length: 5 }, (_, i) => del({ id: `u${i}`, prefs: [pref(1, "A")] }));
    const out = allocate({ delegates, portfolios: [port("a1", "A", { seats: 3 })], committees: [com("A")], settings: S, seed: "u" });
    expect(out.unplaced).toBe(2);
    const unplaced = out.results.filter((r) => r.portfolioId === null);
    expect(unplaced).toHaveLength(2);
    for (const r of unplaced) expect(r.flags).toContain("unplaced");
  });

  it("places delegates off list when their committees are full, and flags it", () => {
    const delegates = [del({ id: "o1", prefs: [pref(1, "A", "a1")] }), del({ id: "o2", prefs: [pref(1, "A", "a1")] })];
    const out = allocate({ delegates, portfolios: [port("a1", "A"), port("z1", "Z")], committees: [com("A"), com("Z")], settings: { ...S, balance_tolerance: 100 }, seed: "o" });
    const off = out.results.find((r) => r.portfolioId === "z1")!;
    expect(off.flags).toContain("off_list");
    expect(off.reason).toContain("Off list");
  });

  it("keeps locked rows fixed and re-runs around them", () => {
    const delegates = [
      del({ id: "l1", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1")] }),
      del({ id: "l2", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1")] }),
    ];
    const out = allocate({
      delegates,
      portfolios: [port("a1", "A"), port("b1", "B")],
      committees: [com("A"), com("B")],
      locked: [{ delegateId: "l1", portfolioId: "b1" }],
      settings: S,
      seed: "lock",
    });
    expect(resultOf(out, "l1").portfolioId).toBe("b1");
    expect(resultOf(out, "l1").locked).toBe(true);
    expect(resultOf(out, "l2").portfolioId).toBe("a1");
  });

  it("flags rank 3 or 4 placements and same college clusters", () => {
    const delegates = Array.from({ length: 4 }, (_, i) =>
      del({ id: `k${i}`, college: "Same College", prefs: [pref(1, "A", "a1"), pref(2, "B", "b1"), pref(3, "C"), pref(4, "D")] }),
    );
    const out = allocate({
      delegates,
      portfolios: [port("a1", "A"), port("b1", "B"), port("c1", "C", { seats: 2 }), port("d1", "D", { seats: 2 })],
      committees: [com("A"), com("B"), com("C"), com("D")],
      settings: { ...S, college_cluster_max: 1, balance_tolerance: 100 },
      seed: "fl",
    });
    const r3 = out.results.filter((r) => (r.rank ?? 0) >= 3);
    expect(r3.length).toBe(2);
    for (const r of r3) expect(r.flags).toContain("rank_3_or_4");
    expect(out.results.some((r) => r.flags.includes("college_cluster"))).toBe(true);
  });

  it("handles a realistic 200 delegate run quickly", () => {
    const rng = mulberry32(99);
    const committees = ["A", "B", "C", "D", "E"].map((c) => com(c, 50));
    const portfolios: EnginePortfolio[] = [];
    for (const c of committees) for (let i = 0; i < 44; i++) portfolios.push(port(`${c.id}-${i}`, c.id, { tier: i < 6 ? "key" : i < 26 ? "standard" : "general", reservedForFirstTimers: i >= 20 && i < 26 }));
    const delegates = Array.from({ length: 200 }, (_, i) => {
      const order = [...committees].sort(() => rng() - 0.5).slice(0, 4);
      const ft = rng() < 0.45;
      return del({
        id: `p${String(i).padStart(3, "0")}`,
        firstTimer: ft,
        pastEvents: ft ? 0 : 1 + Math.floor(rng() * 10),
        awards: ft ? 0 : Math.floor(rng() * 4),
        heldRole: !ft && rng() < 0.3,
        college: `C${Math.floor(rng() * 12)}`,
        prefs: order.map((c, k) => pref(k + 1, c.id, rng() < 0.7 ? `${c.id}-${Math.floor(rng() * 44)}` : null)),
      });
    });
    const t0 = Date.now();
    const out = allocate({ delegates, portfolios, committees, settings: S, seed: "big" });
    const ms = Date.now() - t0;
    expect(out.unplaced).toBe(0);
    expect(ms).toBeLessThan(15000);
    const firstOrSecond = out.results.filter((r) => r.rank === 1 || r.rank === 2).length;
    expect(firstOrSecond / 200).toBeGreaterThan(0.6);
  });
});
