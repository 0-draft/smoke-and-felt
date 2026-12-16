/**
 * What every action is worth, computed from the cards actually left in the shoe.
 *
 * Ported from 0-draft/readme-casino `scripts/bjmath.py`. Same model, same three
 * rules that make it exact:
 *
 * - cards are drawn without replacement all the way down, the dealer's included;
 * - nothing ever sees the hole card: every decision is the average over the hole
 *   cards the player cannot tell apart;
 * - the peek is priced: a dealer showing an ace or a ten has already looked, so
 *   the hole card that would have made a natural is gone and the rest
 *   renormalised, which tilts the player's own draws too.
 *
 * Splitting is the one approximation: each split hand is priced as if it were
 * the only one.
 *
 * A composition is (aces, twos, ..., nines, tens): index 0 is the ace, index 9
 * the ten bucket, and card values run 1..10.
 */

export type Comp = readonly number[];

export interface Rules {
  decks: number;
  hitSoft17: boolean;
  blackjackPays: number;
  doubleAfterSplit: boolean;
  maxSplits: number;
  resplitAces: boolean;
  hitSplitAces: boolean;
  lateSurrender: boolean;
  penetration: number;
}

/** Six decks, S17, DAS, late surrender, 3:2. Basic-strategy edge ~0.26%. */
export const VEGAS6: Rules = {
  decks: 6,
  hitSoft17: false,
  blackjackPays: 1.5,
  doubleAfterSplit: true,
  maxSplits: 3,
  resplitAces: false,
  hitSplitAces: false,
  lateSurrender: true,
  penetration: 0.75,
};

export const ACE = 0;
export const TEN = 9;
const VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const fresh = (decks = 6): number[] => [...Array(9).fill(4 * decks), 16 * decks];

export const indexOf = (value: number): number => (value === 1 ? 0 : value - 1);

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** Cards -> [total counting every ace as one, whether an ace is present]. */
export const handState = (values: readonly number[]): [number, boolean] => [
  sum(values),
  values.includes(1),
];

export const bestTotal = (hard: number, ace: boolean): number =>
  ace && hard + 10 <= 21 ? hard + 10 : hard;

export const isSoft = (hard: number, ace: boolean): boolean => ace && hard + 10 <= 21;

export const isNatural = (values: readonly number[]): boolean =>
  values.length === 2 && values.includes(1) && values.includes(10);

// --------------------------------------------------------------------------
// Caches.
//
// Every composition reached while pricing one decision is the root composition
// with a few cards taken out, so it is keyed by what was taken out: five bits a
// bucket, ten buckets, fifty bits — an exact integer, and a Map on numbers is
// many times faster than one on joined strings. The caches are only valid for
// one root, so `actionEvs` clears them before it starts.
// --------------------------------------------------------------------------

const POW = Array.from({ length: 10 }, (_, i) => 2 ** (5 * i));
const MAX_TAKEN = 31;

// The composition being priced, mutated in place on the way down and restored
// on the way up: no arrays are allocated per node.
let C: number[] = [];
let K = 0;
let TAKEN: number[] = [];
let LEFT = 0;

function take(i: number): void {
  C[i]--;
  LEFT--;
  K += POW[i];
  if (++TAKEN[i] > MAX_TAKEN) throw new Error("cache key overflow");
}

function untake(i: number): void {
  C[i]++;
  LEFT++;
  K -= POW[i];
  TAKEN[i]--;
}

function setRoot(comp: Comp): void {
  clearCaches();
  C = comp.slice();
  K = 0;
  TAKEN = Array(10).fill(0);
  LEFT = sum(comp);
}

// One map per small-integer context, so the numeric key holds only the cards.
const dealerCache: Map<number, number[]>[] = [];
const playCache: Map<number, number>[] = [];
const splitCache: Map<number, number>[] = [];
const holeCache: Map<number, number[]>[] = [];

const bucket = <T>(caches: Map<number, T>[], slot: number): Map<number, T> =>
  (caches[slot] ??= new Map<number, T>());

export function clearCaches(): void {
  for (const c of [dealerCache, playCache, splitCache, holeCache]) c.length = 0;
}

// --------------------------------------------------------------------------
// The dealer
// --------------------------------------------------------------------------

function dealerDistN(hard: number, ace: boolean, h17: boolean): number[] {
  const total = bestTotal(hard, ace);
  if (total > 21) return [0, 0, 0, 0, 0, 1];
  if (total >= 18 || (total === 17 && !(h17 && isSoft(hard, ace)))) {
    const out = [0, 0, 0, 0, 0, 0];
    out[total - 17] = 1;
    return out;
  }
  const cache = bucket(dealerCache, hard * 4 + (ace ? 2 : 0) + (h17 ? 1 : 0));
  const hit = cache.get(K);
  if (hit) return hit;

  const comp = C;
  const left = LEFT;
  const acc = [0, 0, 0, 0, 0, 0];
  if (left === 0) {
    acc[Math.max(total - 17, 0)] = 1;
  } else {
    for (let i = 0; i < 10; i++) {
      if (comp[i] === 0) continue;
      const p = comp[i] / left;
      take(i);
      const sub = dealerDistN(hard + VALUES[i], ace || i === ACE, h17);
      untake(i);
      for (let k = 0; k < 6; k++) acc[k] += p * sub[k];
    }
  }
  cache.set(K, acc);
  return acc;
}

/** Where the dealer's hand ends up: [17, 18, 19, 20, 21, bust]. */
export function dealerDist(comp: Comp, hard: number, ace: boolean, h17: boolean): number[] {
  setRoot(comp);
  return dealerDistN(hard, ace, h17);
}

/** What the player believes the hole card is, after the peek. */
export function holeWeights(comp: Comp, up: number): number[] {
  const partner = up === 1 ? TEN : up === 10 ? ACE : -1;
  let left = 0;
  for (let i = 0; i < 10; i++) if (i !== partner) left += comp[i];
  if (left === 0) return Array(10).fill(0);
  return comp.map((c, i) => (i === partner ? 0 : c / left));
}

/**
 * What the next card off the shoe is, to a player who cannot see the hole.
 * The hole card is one of the cards in `comp` and cannot be dealt again.
 */
export function drawProbs(comp: Comp, up: number): number[] {
  const left = sum(comp);
  if (left <= 1) return Array(10).fill(0);
  const w = holeWeights(comp, up);
  return comp.map((c, i) => (c - w[i]) / (left - 1));
}

function dealerFinalN(up: number, h17: boolean): number[] {
  const cache = bucket(holeCache, up * 2 + (h17 ? 1 : 0));
  const hit = cache.get(K);
  if (hit) return hit;
  const w = holeWeights(C, up);
  const acc = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 10; i++) {
    if (w[i] === 0) continue;
    const [hard, ace] = handState([up, VALUES[i]]);
    take(i);
    const sub = dealerDistN(hard, ace, h17);
    untake(i);
    for (let k = 0; k < 6; k++) acc[k] += w[i] * sub[k];
  }
  cache.set(K, acc);
  return acc;
}

/** Where the dealer ends up, averaged over a hole card nobody has seen. */
export function dealerFinal(comp: Comp, up: number, h17: boolean): number[] {
  setRoot(comp);
  return dealerFinalN(up, h17);
}

function standEvN(total: number, up: number, rules: Rules): number {
  if (total > 21) return -1;
  const dist = dealerFinalN(up, rules.hitSoft17);
  let ev = dist[5];
  for (let k = 0; k < 5; k++) {
    const final = 17 + k;
    if (total > final) ev += dist[k];
    else if (total < final) ev -= dist[k];
  }
  return ev;
}

// --------------------------------------------------------------------------
// The player
// --------------------------------------------------------------------------

function playEvN(hard: number, ace: boolean, up: number, rules: Rules): number {
  const total = bestTotal(hard, ace);
  if (total > 21) return -1;
  const cache = bucket(playCache, (hard * 2 + (ace ? 1 : 0)) * 11 + up);
  const cached = cache.get(K);
  if (cached !== undefined) return cached;
  let best = standEvN(total, up, rules);
  if (total !== 21 && LEFT > 1) best = Math.max(best, hitEvN(hard, ace, up, rules));
  cache.set(K, best);
  return best;
}

function hitEvN(hard: number, ace: boolean, up: number, rules: Rules): number {
  const probs = drawProbs(C, up);
  let ev = 0;
  for (let i = 0; i < 10; i++) {
    if (probs[i] === 0) continue;
    take(i);
    ev += probs[i] * playEvN(hard + VALUES[i], ace || i === ACE, up, rules);
    untake(i);
  }
  return ev;
}

/** One card, then stand. Doubling is this at twice the stake. */
function drawOnceEvN(hard: number, ace: boolean, up: number, rules: Rules): number {
  if (LEFT <= 1) return standEvN(bestTotal(hard, ace), up, rules);
  const probs = drawProbs(C, up);
  let ev = 0;
  for (let i = 0; i < 10; i++) {
    if (probs[i] === 0) continue;
    const t = bestTotal(hard + VALUES[i], ace || i === ACE);
    take(i);
    ev += probs[i] * standEvN(t, up, rules);
    untake(i);
  }
  return ev;
}

/** One hand created by a split, from its lone card onward. */
function splitHandEvN(pair: number, splitsLeft: number, up: number, rules: Rules): number {
  if (LEFT <= 1) return 0;
  const cache = bucket(splitCache, (pair * 8 + splitsLeft) * 11 + up);
  const cached = cache.get(K);
  if (cached !== undefined) return cached;

  const acePair = pair === 1;
  const probs = drawProbs(C, up);
  let ev = 0;
  for (let i = 0; i < 10; i++) {
    const p = probs[i];
    if (p === 0) continue;
    const value = VALUES[i];
    take(i);
    if (value === pair && splitsLeft > 0 && (!acePair || rules.resplitAces)) {
      ev += p * 2 * splitHandEvN(pair, splitsLeft - 1, up, rules);
    } else {
      const [hard, ace] = handState([pair, value]);
      if (acePair && !rules.hitSplitAces) {
        ev += p * standEvN(bestTotal(hard, ace), up, rules);
      } else {
        let best = playEvN(hard, ace, up, rules);
        if (rules.doubleAfterSplit) best = Math.max(best, 2 * drawOnceEvN(hard, ace, up, rules));
        ev += p * best;
      }
    }
    untake(i);
  }
  cache.set(K, ev);
  return ev;
}

// --------------------------------------------------------------------------
// What each action is worth
// --------------------------------------------------------------------------

export type Action = "stand" | "hit" | "double" | "split" | "surrender";

export type ActionEvs = Partial<Record<Action, number>>;

export interface Allowed {
  canDouble?: boolean;
  canSplit?: boolean;
  canSurrender?: boolean;
  splitsLeft?: number;
}

/**
 * Every action available to `cards` (values 1..10) against `up`, priced
 * against `comp`: the shoe with every visible card taken out and the hole
 * card still in.
 */
export function actionEvs(
  comp: Comp,
  cards: readonly number[],
  up: number,
  rules: Rules = VEGAS6,
  allowed: Allowed = {},
): ActionEvs {
  const { canDouble = true, canSplit = true, canSurrender = true } = allowed;
  const splitsLeft = allowed.splitsLeft ?? rules.maxSplits - 1;
  const [hard, ace] = handState(cards);
  const two = cards.length === 2;
  const pair = two && cards[0] === cards[1];
  setRoot(comp);
  const out: ActionEvs = {
    stand: standEvN(bestTotal(hard, ace), up, rules),
    hit: hitEvN(hard, ace, up, rules),
  };
  if (canDouble && two) out.double = 2 * drawOnceEvN(hard, ace, up, rules);
  if (canSplit && pair) out.split = 2 * splitHandEvN(cards[0], splitsLeft, up, rules);
  if (canSurrender && rules.lateSurrender && two) out.surrender = -0.5;
  return out;
}

export function bestAction(evs: ActionEvs): Action {
  let best: Action = "stand";
  let value = -Infinity;
  for (const [name, v] of Object.entries(evs) as [Action, number][]) {
    if (v > value) {
      value = v;
      best = name;
    }
  }
  return best;
}

// --------------------------------------------------------------------------
// Counting. Never used to play anything; it answers a bet afterwards.
// --------------------------------------------------------------------------

export const HI_LO = [-1, 1, 1, 1, 1, 1, 0, 0, 0, -1] as const;

/** Edge per unit at each true count: 200M rounds of these rules (readme-casino). */
const MEASURED_EDGE: readonly [number, number][] = [
  [-6, -0.0291], [-5, -0.0243], [-4, -0.0197], [-3, -0.0151], [-2, -0.0088],
  [-1, -0.0052], [0, -0.0012], [1, 0.0057], [2, 0.0094], [3, 0.0174],
  [4, 0.0228], [5, 0.0274], [6, 0.0382],
];
const EDGE_PER_TC = 0.004795;

export const hiLo = (values: readonly number[]): number =>
  values.reduce((acc, v) => acc + HI_LO[indexOf(v)], 0);

export function trueCount(running: number, cardsLeft: number): number {
  const decks = cardsLeft / 52;
  return decks > 0.05 ? running / decks : 0;
}

export function edgeAt(tc: number): number {
  const low = MEASURED_EDGE[0];
  const high = MEASURED_EDGE[MEASURED_EDGE.length - 1];
  if (tc <= low[0]) return low[1] + (tc - low[0]) * EDGE_PER_TC;
  if (tc >= high[0]) return high[1] + (tc - high[0]) * EDGE_PER_TC;
  for (let i = 0; i < MEASURED_EDGE.length - 1; i++) {
    const [x0, y0] = MEASURED_EDGE[i];
    const [x1, y1] = MEASURED_EDGE[i + 1];
    if (tc >= x0 && tc <= x1) return y0 + ((y1 - y0) * (tc - x0)) / (x1 - x0);
  }
  return 0;
}
