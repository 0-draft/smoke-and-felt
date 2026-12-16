import { describe, expect, it } from "vitest";
import golden from "./data/readme-casino-evs.json";
import { VEGAS6, actionEvs, clearCaches, edgeAt, hiLo, trueCount } from "../src/engine/bjmath";

// Generated from 0-draft/readme-casino scripts/bjmath.py: the port must agree
// with the original to the last digit that matters.
describe("bjmath matches readme-casino", () => {
  for (const c of golden as { comp: number[]; cards: number[]; up: number; evs: Record<string, number> }[]) {
    it(`${c.cards.join(",")} vs ${c.up} (${c.comp.reduce((a, b) => a + b, 0)} left)`, () => {
      clearCaches();
      const evs = actionEvs(c.comp, c.cards, c.up, VEGAS6);
      expect(Object.keys(evs).sort()).toEqual(Object.keys(c.evs).sort());
      for (const [k, v] of Object.entries(c.evs)) expect(evs[k as keyof typeof evs]).toBeCloseTo(v, 10);
    });
  }
});

describe("counting", () => {
  it("hi-lo", () => {
    expect(hiLo([2, 3, 4, 5, 6])).toBe(5);
    expect(hiLo([1, 10, 7, 8, 9])).toBe(-2);
  });
  it("true count and edge", () => {
    expect(trueCount(6, 156)).toBeCloseTo(2);
    expect(edgeAt(0)).toBeCloseTo(-0.0012);
    expect(edgeAt(0.5)).toBeCloseTo((-0.0012 + 0.0057) / 2);
  });
});
