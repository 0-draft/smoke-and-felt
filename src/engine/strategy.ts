/**
 * How the other people at the table play. They are not priced: they are
 * characters, and the cards they take out of the shoe are what matters to you.
 *
 * `basic` is the textbook chart for these rules (six decks, S17, DAS, late
 * surrender); every personality is a set of departures from it.
 */

import type { Action } from "./bjmath";
import { bestTotal, handState, isSoft } from "./bjmath";

export interface Can {
  double: boolean;
  split: boolean;
  surrender: boolean;
}

type Code = "H" | "S" | "D" | "Ds" | "P" | "R";

/** Upcard index: 2..10 -> 0..8, ace -> 9. */
const col = (up: number) => (up === 1 ? 9 : up - 2);

//                      2    3    4    5    6    7    8    9    T    A
const HARD: Record<number, Code[]> = {
  8: ["H", "H", "H", "H", "H", "H", "H", "H", "H", "H"],
  9: ["H", "D", "D", "D", "D", "H", "H", "H", "H", "H"],
  10: ["D", "D", "D", "D", "D", "D", "D", "D", "H", "H"],
  11: ["D", "D", "D", "D", "D", "D", "D", "D", "D", "H"],
  12: ["H", "H", "S", "S", "S", "H", "H", "H", "H", "H"],
  13: ["S", "S", "S", "S", "S", "H", "H", "H", "H", "H"],
  14: ["S", "S", "S", "S", "S", "H", "H", "H", "H", "H"],
  15: ["S", "S", "S", "S", "S", "H", "H", "H", "R", "H"],
  16: ["S", "S", "S", "S", "S", "H", "H", "R", "R", "R"],
};

// Soft totals by the non-ace card: A2 .. A9.
const SOFT: Record<number, Code[]> = {
  13: ["H", "H", "H", "D", "D", "H", "H", "H", "H", "H"],
  14: ["H", "H", "H", "D", "D", "H", "H", "H", "H", "H"],
  15: ["H", "H", "D", "D", "D", "H", "H", "H", "H", "H"],
  16: ["H", "H", "D", "D", "D", "H", "H", "H", "H", "H"],
  17: ["H", "D", "D", "D", "D", "H", "H", "H", "H", "H"],
  18: ["S", "Ds", "Ds", "Ds", "Ds", "S", "S", "H", "H", "H"],
  19: ["S", "S", "S", "S", "S", "S", "S", "S", "S", "S"],
  20: ["S", "S", "S", "S", "S", "S", "S", "S", "S", "S"],
};

// Pairs by card value; "N" falls through to the hard/soft chart.
const PAIR: Record<number, (Code | "N")[]> = {
  1: ["P", "P", "P", "P", "P", "P", "P", "P", "P", "P"],
  2: ["P", "P", "P", "P", "P", "P", "N", "N", "N", "N"],
  3: ["P", "P", "P", "P", "P", "P", "N", "N", "N", "N"],
  4: ["N", "N", "N", "P", "P", "N", "N", "N", "N", "N"],
  5: ["N", "N", "N", "N", "N", "N", "N", "N", "N", "N"],
  6: ["P", "P", "P", "P", "P", "N", "N", "N", "N", "N"],
  7: ["P", "P", "P", "P", "P", "P", "N", "N", "N", "N"],
  8: ["P", "P", "P", "P", "P", "P", "P", "P", "P", "P"],
  9: ["P", "P", "P", "P", "P", "S", "P", "P", "S", "S"],
  10: ["N", "N", "N", "N", "N", "N", "N", "N", "N", "N"],
};

export function basic(cards: readonly number[], up: number, can: Can): Action {
  const c = col(up);
  if (cards.length === 2 && cards[0] === cards[1] && can.split) {
    const p = PAIR[cards[0]][c];
    if (p === "P") return "split";
    if (p === "S") return "stand";
  }
  const [hard, ace] = handState(cards);
  const total = bestTotal(hard, ace);
  let code: Code;
  if (isSoft(hard, ace) && total < 21) code = SOFT[Math.max(13, total)]?.[c] ?? "S";
  else if (total >= 17) code = "S";
  else if (total <= 8) code = "H";
  else code = HARD[total][c];

  switch (code) {
    case "D":
      return can.double ? "double" : "hit";
    case "Ds":
      return can.double ? "double" : "stand";
    case "R":
      return can.surrender ? "surrender" : total >= 17 ? "stand" : "hit";
    case "P":
      return "split";
    case "S":
      return "stand";
    default:
      return "hit";
  }
}

// --------------------------------------------------------------------------
// Personalities
// --------------------------------------------------------------------------

export type Style = "book" | "hunch" | "counter" | "reckless";

export interface Npc {
  name: string;
  style: Style;
  /** A line or two the character says, by event. */
  quips: { win: string[]; lose: string[]; bj: string[] };
}

export function npcAction(style: Style, cards: readonly number[], up: number, can: Can, rng: () => number): Action {
  const book = basic(cards, up, can);
  const [hard, ace] = handState(cards);
  const total = bestTotal(hard, ace);
  switch (style) {
    case "book":
    case "counter":
      return book;
    case "hunch":
      // Never busts on purpose: stands on twelve and up, doubles only eleven.
      if (total >= 12) return "stand";
      if (total === 11 && can.double && cards.length === 2) return "double";
      return "hit";
    case "reckless":
      if (cards.length === 2 && cards[0] === cards[1] && can.split && cards[0] !== 10) return "split";
      if ((total === 10 || total === 11 || (total === 9 && rng() < 0.5)) && can.double) return "double";
      if (total < 17) return "hit";
      return rng() < 0.15 && total === 17 ? "hit" : "stand";
  }
}

/** What a character bets, in dollars, given the true count they could see. */
export function npcBet(style: Style, trueCount: number, rng: () => number): number {
  switch (style) {
    case "book":
      return 25;
    case "hunch":
      return [10, 15, 25, 50][Math.floor(rng() * 4)];
    case "counter": {
      // A one-to-eight spread keyed to the true count, rounded down.
      const tc = Math.floor(trueCount);
      return tc <= 1 ? 10 : Math.min(80, 10 * tc);
    }
    case "reckless":
      return [25, 50, 100][Math.floor(rng() * 3)];
  }
}

export function npcInsurance(style: Style, trueCount: number): boolean {
  if (style === "counter") return trueCount >= 3;
  return style === "reckless";
}
