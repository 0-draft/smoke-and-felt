/**
 * One blackjack table, one seat. Pure: no DOM, no three.js. The 3D layer drives
 * it and animates the events it returns, in order.
 *
 * Rules and table behaviour follow 0-draft/readme-casino: six decks dealt down to
 * a cut card at 75%, dealer peeks on an ace or a ten, late surrender, DAS, split
 * to four hands, split aces get one card. Every decision is priced before it is
 * applied, from the cards actually left in the shoe, and what a mistake cost is
 * added up — that is the scoreboard that is not mostly variance.
 */

import {
  type Action,
  type ActionEvs,
  type Rules,
  ACE,
  TEN,
  VEGAS6,
  actionEvs,
  bestAction,
  bestTotal,
  clearCaches,
  edgeAt,
  handState,
  hiLo,
  indexOf,
  isSoft as softState,
  trueCount,
} from "./bjmath";

export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K"] as const;
export const SUITS = ["S", "H", "D", "C"] as const;
export type Card = string; // rank + suit, "TH", "AS"

export const valueOf = (card: Card): number => {
  const r = card[0];
  if (r === "A") return 1;
  return "TJQK".includes(r) ? 10 : Number(r);
};

export const total = (cards: readonly Card[]): number => {
  const [hard, ace] = handState(cards.map(valueOf));
  return bestTotal(hard, ace);
};

export const soft = (cards: readonly Card[]): boolean => {
  const [hard, ace] = handState(cards.map(valueOf));
  return softState(hard, ace);
};

export const natural = (cards: readonly Card[]): boolean =>
  cards.length === 2 && total(cards) === 21;

export function spell(cards: readonly Card[]): string {
  const t = total(cards);
  if (t > 21) return `${t} bust`;
  if (natural(cards)) return "blackjack";
  return `${soft(cards) ? "soft " : ""}${t}`;
}

/** Uniform float in [0, 1). Crypto by default; tests pass a seeded one. */
export type Rng = () => number;

export const cryptoRng: Rng = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
};

export type Result = "blackjack" | "won" | "push" | "lost" | "bust" | "surrendered";

export interface Spot {
  cards: Card[];
  bet: number;
  doubled: boolean;
  done: boolean;
  surrendered: boolean;
  fromSplit: boolean;
  result?: Result;
  net?: number;
}

export type Phase = "betting" | "insurance" | "player" | "settled";

export type TableEvent =
  | { type: "shuffle" }
  | { type: "card"; to: "player"; spot: number; card: Card }
  | { type: "card"; to: "dealer"; card: Card; faceDown?: boolean }
  | { type: "split"; from: number; to: number; bet: number }
  | { type: "double"; spot: number; bet: number }
  | { type: "insurance"; amount: number }
  | { type: "peek"; natural: boolean }
  | { type: "reveal"; card: Card }
  | { type: "active"; spot: number }
  | { type: "settle"; spots: { result: Result; net: number; bet: number }[]; insurance: number; net: number };

export interface Coach {
  action: Action | "insurance" | "no-insurance";
  evs: Record<string, number>;
  best: string;
  /** Units lost against the best play, scaled by the bet. Zero or negative. */
  cost: number;
}

export interface Stats {
  hands: number;
  net: number;
  decisions: number;
  cost: number;
}

export interface Snapshot {
  bankroll: number;
  seen: Card[];
  stats: Stats;
}

export class Table {
  readonly rules: Rules;
  private rng: Rng;
  private shoe: Card[] = [];
  /** Every card that has come out and been shown, in order. The discard tray. */
  seen: Card[] = [];
  bankroll: number;
  stats: Stats = { hands: 0, net: 0, decisions: 0, cost: 0 };

  phase: Phase = "betting";
  bet = 0;
  insurance = 0;
  spots: Spot[] = [];
  active = 0;
  up: Card | null = null;
  hole: Card | null = null;
  holeShown = false;
  dealer: Card[] = [];
  lastNet = 0;

  constructor(opts: { rules?: Rules; rng?: Rng; bankroll?: number; seen?: Card[]; stats?: Stats } = {}) {
    this.rules = opts.rules ?? VEGAS6;
    this.rng = opts.rng ?? cryptoRng;
    this.bankroll = opts.bankroll ?? 1000;
    if (opts.stats) this.stats = { ...opts.stats };
    this.shuffle();
    if (opts.seen?.length) this.restoreSeen(opts.seen);
  }

  // ------------------------------------------------------------------------
  // The shoe
  // ------------------------------------------------------------------------

  private shuffle(): void {
    const cards: Card[] = [];
    for (let d = 0; d < this.rules.decks; d++)
      for (const r of RANKS) for (const s of SUITS) cards.push(r + s);
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    this.shoe = cards;
    this.seen = [];
  }

  /** Resume a saved shoe: take the seen cards out of a fresh shuffle. */
  private restoreSeen(seen: Card[]): void {
    for (const c of seen) {
      const i = this.shoe.indexOf(c);
      if (i >= 0) {
        this.shoe.splice(i, 1);
        this.seen.push(c);
      }
    }
  }

  get cardsLeft(): number {
    return this.shoe.length + (this.hole && !this.holeShown ? 1 : 0);
  }

  get cutReached(): boolean {
    const total = this.rules.decks * 52;
    return total - this.shoe.length >= total * this.rules.penetration;
  }

  get decksLeft(): number {
    return this.cardsLeft / 52;
  }

  private draw(): Card {
    const c = this.shoe.pop();
    if (!c) throw new Error("shoe ran out");
    return c;
  }

  private show(c: Card): Card {
    this.seen.push(c);
    return c;
  }

  /**
   * The shoe as the player knows it: everything not yet shown, the face-down
   * hole card included.
   */
  composition(): number[] {
    const comp = Array(10).fill(0);
    for (const c of this.shoe) comp[indexOf(valueOf(c))]++;
    if (this.hole && !this.holeShown) comp[indexOf(valueOf(this.hole))]++;
    return comp;
  }

  // ------------------------------------------------------------------------
  // Betting
  // ------------------------------------------------------------------------

  canDeal(bet: number): boolean {
    return this.phase !== "player" && this.phase !== "insurance" && bet > 0 && bet <= this.bankroll;
  }

  deal(bet: number): TableEvent[] {
    if (!this.canDeal(bet)) throw new Error("cannot deal");
    const events: TableEvent[] = [];
    if (this.cutReached) {
      this.shuffle();
      events.push({ type: "shuffle" });
    }
    this.bet = bet;
    this.bankroll -= bet;
    this.insurance = 0;
    this.spots = [{ cards: [], bet, doubled: false, done: false, surrendered: false, fromSplit: false }];
    this.active = 0;
    this.dealer = [];
    this.hole = null;
    this.holeShown = false;
    this.lastNet = 0;
    this.stats.hands++;

    const p1 = this.show(this.draw());
    this.spots[0].cards.push(p1);
    events.push({ type: "card", to: "player", spot: 0, card: p1 });
    this.up = this.show(this.draw());
    events.push({ type: "card", to: "dealer", card: this.up });
    const p2 = this.show(this.draw());
    this.spots[0].cards.push(p2);
    events.push({ type: "card", to: "player", spot: 0, card: p2 });
    this.hole = this.draw();
    events.push({ type: "card", to: "dealer", card: this.hole, faceDown: true });

    const up = valueOf(this.up);
    if (up === 1) {
      this.phase = "insurance";
      return events;
    }
    if (up === 10) {
      const nat = this.peek();
      events.push({ type: "peek", natural: nat });
      if (nat) return [...events, ...this.settle()];
    }
    this.phase = "player";
    if (natural(this.spots[0].cards)) return [...events, ...this.settle()];
    events.push({ type: "active", spot: 0 });
    return events;
  }

  private peek(): boolean {
    return natural([this.up!, this.hole!]);
  }

  /** What insurance is worth per unit insured, to a player who cannot see the hole. */
  insuranceEv(): number {
    const comp = this.composition();
    const left = comp.reduce((a, b) => a + b, 0);
    const p = left ? comp[TEN] / left : 0;
    return 3 * p - 1;
  }

  /** Take or decline insurance (even money on a natural is the same bet). */
  decideInsurance(take: boolean): { events: TableEvent[]; coach: Coach } {
    if (this.phase !== "insurance") throw new Error("no insurance offered");
    const half = this.bet / 2;
    const unit = this.insuranceEv();
    const evs = { insurance: unit * 0.5, "no-insurance": 0 };
    const best = evs.insurance > 0 ? "insurance" : "no-insurance";
    const chosen = take ? "insurance" : "no-insurance";
    const cost = (evs[chosen] - evs[best]) * this.bet;
    const coach: Coach = { action: chosen, evs, best, cost };
    this.record(cost);

    const events: TableEvent[] = [];
    if (take && half <= this.bankroll) {
      this.insurance = half;
      this.bankroll -= half;
      events.push({ type: "insurance", amount: half });
    }
    const nat = this.peek();
    events.push({ type: "peek", natural: nat });
    if (nat || natural(this.spots[0].cards)) return { events: [...events, ...this.settle()], coach };
    this.phase = "player";
    events.push({ type: "active", spot: 0 });
    return { events, coach };
  }

  // ------------------------------------------------------------------------
  // Playing
  // ------------------------------------------------------------------------

  options(): Record<Action, boolean> {
    const none = { hit: false, stand: false, double: false, split: false, surrender: false };
    if (this.phase !== "player") return none;
    const spot = this.spots[this.active];
    const two = spot.cards.length === 2;
    const pair = two && valueOf(spot.cards[0]) === valueOf(spot.cards[1]);
    const splitAce = spot.fromSplit && valueOf(spot.cards[0]) === 1;
    const canHit = !(splitAce && !this.rules.hitSplitAces);
    const affordable = spot.bet <= this.bankroll;
    return {
      hit: canHit,
      stand: true,
      double: two && canHit && affordable && (!spot.fromSplit || this.rules.doubleAfterSplit),
      split:
        pair && affordable && this.spots.length <= this.rules.maxSplits &&
        (!splitAce || this.rules.resplitAces),
      surrender: two && !spot.fromSplit && this.spots.length === 1 && this.rules.lateSurrender,
    };
  }

  /** Price every allowed action for the hand in play, before anything changes. */
  price(): ActionEvs {
    const allowed = this.options();
    const spot = this.spots[this.active];
    clearCaches();
    return actionEvs(this.composition(), spot.cards.map(valueOf), valueOf(this.up!), this.rules, {
      canDouble: allowed.double,
      canSplit: allowed.split,
      canSurrender: allowed.surrender,
      splitsLeft: this.rules.maxSplits - this.spots.length,
    });
  }

  act(action: Action): { events: TableEvent[]; coach: Coach } {
    if (this.phase !== "player") throw new Error("not your turn");
    const allowed = this.options();
    if (!allowed[action]) throw new Error(`${action} not allowed`);

    const evs = this.price();
    const best = bestAction(evs);
    const spot = this.spots[this.active];
    const cost = ((evs[action] ?? 0) - (evs[best] ?? 0)) * spot.bet;
    const coach: Coach = { action, evs: evs as Record<string, number>, best, cost };
    this.record(cost);

    const events: TableEvent[] = [];
    switch (action) {
      case "hit": {
        const c = this.show(this.draw());
        spot.cards.push(c);
        events.push({ type: "card", to: "player", spot: this.active, card: c });
        if (total(spot.cards) >= 21) spot.done = true;
        break;
      }
      case "stand":
        spot.done = true;
        break;
      case "double": {
        this.bankroll -= spot.bet;
        spot.bet *= 2;
        spot.doubled = true;
        events.push({ type: "double", spot: this.active, bet: spot.bet });
        const c = this.show(this.draw());
        spot.cards.push(c);
        events.push({ type: "card", to: "player", spot: this.active, card: c });
        spot.done = true;
        break;
      }
      case "split": {
        this.bankroll -= spot.bet;
        const moved = spot.cards.pop()!;
        const fresh: Spot = {
          cards: [moved],
          bet: spot.bet,
          doubled: false,
          done: false,
          surrendered: false,
          fromSplit: true,
        };
        spot.fromSplit = true;
        this.spots.splice(this.active + 1, 0, fresh);
        events.push({ type: "split", from: this.active, to: this.active + 1, bet: spot.bet });
        break;
      }
      case "surrender":
        spot.surrendered = true;
        spot.done = true;
        break;
    }
    return { events: [...events, ...this.advance()], coach };
  }

  private advance(): TableEvent[] {
    const events: TableEvent[] = [];
    for (let i = 0; i < this.spots.length; i++) {
      const spot = this.spots[i];
      if (spot.done) continue;
      this.active = i;
      if (spot.cards.length === 1) {
        const c = this.show(this.draw());
        spot.cards.push(c);
        events.push({ type: "card", to: "player", spot: i, card: c });
      }
      if (spot.fromSplit && valueOf(spot.cards[0]) === 1 && !this.rules.hitSplitAces) {
        spot.done = true;
        continue;
      }
      if (total(spot.cards) >= 21) {
        spot.done = true;
        continue;
      }
      events.push({ type: "active", spot: i });
      return events;
    }
    return [...events, ...this.settle()];
  }

  private reveal(events: TableEvent[]): void {
    if (this.holeShown || !this.hole) return;
    this.holeShown = true;
    this.show(this.hole);
    events.push({ type: "reveal", card: this.hole });
  }

  dealerCards(): Card[] {
    const out: Card[] = this.up ? [this.up] : [];
    if (this.hole && this.holeShown) out.push(this.hole);
    return out.concat(this.dealer);
  }

  private settle(): TableEvent[] {
    const events: TableEvent[] = [];
    // The dealer draws only where drawing can change something: no burning
    // cards out of a shoe the player is counting.
    const playable = this.spots.filter(
      (s) => !s.surrendered && total(s.cards) <= 21 && !(natural(s.cards) && !s.fromSplit),
    );
    this.reveal(events);
    if (playable.length) {
      for (;;) {
        const cards = this.dealerCards();
        const t = total(cards);
        if (t > 17 || (t === 17 && !(this.rules.hitSoft17 && soft(cards)))) break;
        const c = this.show(this.draw());
        this.dealer.push(c);
        events.push({ type: "card", to: "dealer", card: c });
      }
    }

    const dealer = this.dealerCards();
    const dt = total(dealer);
    const dn = natural(dealer);
    let net = 0;
    const results: { result: Result; net: number; bet: number }[] = [];
    for (const s of this.spots) {
      const t = total(s.cards);
      let r: Result;
      let n: number;
      if (s.surrendered) [r, n] = ["surrendered", -s.bet / 2];
      else if (natural(s.cards) && !s.fromSplit)
        [r, n] = dn ? ["push", 0] : ["blackjack", s.bet * this.rules.blackjackPays];
      else if (t > 21) [r, n] = ["bust", -s.bet];
      else if (dn || (dt <= 21 && dt > t)) [r, n] = ["lost", -s.bet];
      else if (dt > 21 || t > dt) [r, n] = ["won", s.bet];
      else [r, n] = ["push", 0];
      s.result = r;
      s.net = n;
      net += n;
      this.bankroll += s.bet + n;
      results.push({ result: r, net: n, bet: s.bet });
    }
    let ins = 0;
    if (this.insurance) {
      ins = dn ? this.insurance * 2 : -this.insurance;
      if (dn) this.bankroll += this.insurance * 3;
      net += ins;
    }
    this.stats.net += net;
    this.lastNet = net;
    this.phase = "settled";
    events.push({ type: "settle", spots: results, insurance: ins, net });
    return events;
  }

  private record(cost: number): void {
    this.stats.decisions++;
    this.stats.cost += cost;
  }

  // ------------------------------------------------------------------------
  // Counting, answered after the bet
  // ------------------------------------------------------------------------

  count(): { running: number; trueCount: number; edge: number } {
    const running = hiLo(this.seen.map(valueOf));
    const tc = trueCount(running, this.cardsLeft);
    return { running, trueCount: tc, edge: edgeAt(tc) };
  }

  snapshot(): Snapshot {
    // Mid-hand state is not saved: a reload forfeits nothing, it just returns
    // the stake. Settled hands are already in the bankroll.
    let bankroll = this.bankroll;
    if (this.phase === "player" || this.phase === "insurance")
      bankroll += this.spots.reduce((a, s) => a + s.bet, 0) + this.insurance;
    return { bankroll, seen: [...this.seen], stats: { ...this.stats } };
  }
}

export { ACE, TEN };
