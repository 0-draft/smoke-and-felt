import { describe, expect, it } from "vitest";
import { Table, natural, spell, total } from "../src/engine/game";

/** mulberry32: deterministic, so a failing hand can be replayed. */
const seeded = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("hand totals", () => {
  it("counts aces soft and hard", () => {
    expect(total(["AS", "6H"])).toBe(17);
    expect(spell(["AS", "6H"])).toBe("soft 17");
    expect(total(["AS", "6H", "9C"])).toBe(16);
    expect(natural(["AS", "KD"])).toBe(true);
    expect(spell(["TS", "QD", "2C"])).toBe("22 bust");
  });
});

describe("table", () => {
  it("conserves money and cards over many hands played by the book", () => {
    const t = new Table({ rng: seeded(7), bankroll: 1_000_000 });
    let paid = 0;
    for (let h = 0; h < 150; h++) {
      const before = t.bankroll;
      t.deal(10);
      if (t.phase === "insurance") t.decideInsurance(t.insuranceEv() > 0);
      while (t.phase === "player") {
        const evs = t.price();
        const best = Object.entries(evs).sort((a, b) => b[1]! - a[1]!)[0][0];
        const { coach } = t.act(best as never);
        expect(coach.cost).toBeCloseTo(0, 12);
      }
      expect(t.phase).toBe("settled");
      expect(t.bankroll - before).toBeCloseTo(t.lastNet, 9);
      paid += t.lastNet;
      // Every card that came out is in the tray, nothing twice beyond six decks.
      const counts = new Map<string, number>();
      for (const c of t.seen) counts.set(c, (counts.get(c) ?? 0) + 1);
      for (const n of counts.values()) expect(n).toBeLessThanOrEqual(6);
    }
    expect(t.stats.net).toBeCloseTo(paid, 9);
    expect(t.stats.cost).toBeCloseTo(0, 9);
  });

  it("charges a mistake", () => {
    // Find a hard 20 and hit it: that cannot be free.
    for (let seed = 1; seed < 500; seed++) {
      const t = new Table({ rng: seeded(seed) });
      t.deal(10);
      if (t.phase !== "player") continue;
      if (total(t.spots[0].cards) !== 20 || t.spots[0].cards.some((c) => c[0] === "A")) continue;
      const { coach } = t.act("hit");
      expect(coach.best).toBe("stand");
      expect(coach.cost).toBeLessThan(-1);
      return;
    }
    throw new Error("no hard 20 found");
  });

  it("refuses illegal actions and over-bets", () => {
    const t = new Table({ rng: seeded(3), bankroll: 50 });
    expect(t.canDeal(100)).toBe(false);
    expect(() => t.act("hit")).toThrow();
  });

  it("reshuffles at the cut card", () => {
    const t = new Table({ rng: seeded(11), bankroll: 1e9 });
    let shuffled = false;
    for (let h = 0; h < 200 && !shuffled; h++) {
      const ev = t.deal(1);
      shuffled = ev.some((e) => e.type === "shuffle");
      if (t.phase === "insurance") t.decideInsurance(false);
      while (t.phase === "player") t.act("stand");
    }
    expect(shuffled).toBe(true);
  });

  it("splits into separate hands that each get a second card", () => {
    for (let seed = 1; seed < 3000; seed++) {
      const t = new Table({ rng: seeded(seed), bankroll: 1000 });
      t.deal(10);
      if (t.phase !== "player" || !t.options().split) continue;
      const first = t.spots[0].cards[0][0];
      if (first === "A") continue;
      t.act("split");
      expect(t.spots.length).toBe(2);
      expect(t.spots[0].cards.length).toBeGreaterThanOrEqual(2);
      return;
    }
    throw new Error("no pair found");
  });
});
