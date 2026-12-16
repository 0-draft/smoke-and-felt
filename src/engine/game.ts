/**
 * One blackjack table: a dealer, one human seat and the other people sitting
 * at it. Pure: no DOM, no three.js. The 3D layer drives it and animates the
 * events it returns, in order.
 *
 * Rules and table behaviour follow 0-draft/readme-casino: six decks dealt down to
 * a cut card at 75%, dealer peeks on an ace or a ten, late surrender, DAS, split
 * to four hands, split aces get one card. Every decision the human makes is
 * priced before it is applied, from the cards actually left in the shoe — the
 * other seats' cards included, since everyone at the table can see them — and
 * what a mistake cost is added up. That is the scoreboard that is not mostly
 * variance.
 *
 * Hands are kept flat, in the order they are played: first base (the dealer's
 * left) to third base, a split hand right after the one it came from. Each hand
 * knows its seat.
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

export const natural = (cards: readonly Card[]): boolean => cards.length === 2 && total(cards) === 21;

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
  seat: number;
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

export interface SettledSpot {
  seat: number;
  result: Result;
  net: number;
  bet: number;
}

export type TableEvent =
  | { type: "shuffle" }
  | { type: "card"; to: "player"; spot: number; seat: number; card: Card }
  | { type: "card"; to: "dealer"; card: Card; faceDown?: boolean }
  | { type: "split"; from: number; to: number; seat: number; bet: number }
  | { type: "double"; spot: number; seat: number; bet: number }
  | { type: "insurance"; seat: number; amount: number }
  | { type: "peek"; natural: boolean }
  | { type: "reveal"; card: Card }
  | { type: "active"; spot: number; seat: number }
  | { type: "settle"; spots: SettledSpot[]; insurance: Record<number, number>; net: number };

export interface Coach {
  action: Action | "insurance" | "no-insurance";
  evs: Record<string, number>;
  best: string;
  /** Money lost against the best play at this bet. Zero or negative. */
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
  readonly human: number;
  private rng: Rng;
  private shoe: Card[] = [];
  /** Every card that has come out and been shown, in order. The discard tray. */
  seen: Card[] = [];
  /** The human's money. Other seats bring their own. */
  bankroll: number;
  stats: Stats = { hands: 0, net: 0, decisions: 0, cost: 0 };

  phase: Phase = "betting";
  insurance: Record<number, number> = {};
  spots: Spot[] = [];
  active = 0;
  up: Card | null = null;
  hole: Card | null = null;
  holeShown = false;
  dealer: Card[] = [];
  /** The human's net on the last hand settled. */
  lastNet = 0;

  constructor(
    opts: { rules?: Rules; rng?: Rng; bankroll?: number; seen?: Card[]; stats?: Stats; human?: number } = {},
  ) {
    this.rules = opts.rules ?? VEGAS6;
    this.rng = opts.rng ?? cryptoRng;
    this.bankroll = opts.bankroll ?? 1000;
    this.human = opts.human ?? 0;
    if (opts.stats) this.stats = { ...opts.stats };
    this.shuffle();
    if (opts.seen?.length) this.restoreSeen(opts.seen);
  }

  // ------------------------------------------------------------------------
  // The shoe
  // ------------------------------------------------------------------------

  private shuffle(): void {
    const cards: Card[] = [];
    for (let d = 0; d < this.rules.decks; d++) for (const r of RANKS) for (const s of SUITS) cards.push(r + s);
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
    const all = this.rules.decks * 52;
    return all - this.shoe.length >= all * this.rules.penetration;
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

  /** The shoe as everyone at the table knows it: everything not yet shown, the hole card included. */
  composition(): number[] {
    const comp = Array(10).fill(0);
    for (const c of this.shoe) comp[indexOf(valueOf(c))]++;
    if (this.hole && !this.holeShown) comp[indexOf(valueOf(this.hole))]++;
    return comp;
  }

  // ------------------------------------------------------------------------
  // Seats
  // ------------------------------------------------------------------------

  isHuman(i = this.active): boolean {
    return this.spots[i]?.seat === this.human;
  }

  spotsOf(seat: number): Spot[] {
    return this.spots.filter((s) => s.seat === seat);
  }

  /** Index of hand `i` among its own seat's hands, and how many that seat has. */
  placeOf(i: number): { k: number; n: number } {
    const seat = this.spots[i].seat;
    let k = 0;
    let n = 0;
    this.spots.forEach((s, j) => {
      if (s.seat !== seat) return;
      if (j < i) k++;
      n++;
    });
    return { k, n };
  }

  // ------------------------------------------------------------------------
  // Betting and the deal
  // ------------------------------------------------------------------------

  canDeal(bet: number): boolean {
    return this.phase !== "player" && this.phase !== "insurance" && bet > 0 && bet <= this.bankroll;
  }

  /**
   * Deal a round. `bets` maps seat -> stake; seats are dealt in ascending order
   * (first base first). The human's seat must be in it.
   */
  deal(bets: Record<number, number>): TableEvent[] {
    const humanBet = bets[this.human] ?? 0;
    if (!this.canDeal(humanBet)) throw new Error("cannot deal");
    const events: TableEvent[] = [];
    if (this.cutReached) {
      this.shuffle();
      events.push({ type: "shuffle" });
    }
    this.bankroll -= humanBet;
    this.insurance = {};
    const seats = Object.keys(bets)
      .map(Number)
      .filter((s) => bets[s] > 0)
      .sort((a, b) => a - b);
    this.spots = seats.map((seat) => ({
      seat,
      cards: [],
      bet: bets[seat],
      doubled: false,
      done: false,
      surrendered: false,
      fromSplit: false,
    }));
    this.active = 0;
    this.dealer = [];
    this.hole = null;
    this.holeShown = false;
    this.lastNet = 0;
    this.stats.hands++;

    for (let round = 0; round < 2; round++) {
      this.spots.forEach((s, i) => {
        const c = this.show(this.draw());
        s.cards.push(c);
        events.push({ type: "card", to: "player", spot: i, seat: s.seat, card: c });
      });
      if (round === 0) {
        this.up = this.show(this.draw());
        events.push({ type: "card", to: "dealer", card: this.up });
      } else {
        this.hole = this.draw();
        events.push({ type: "card", to: "dealer", card: this.hole, faceDown: true });
      }
    }
    for (const s of this.spots) if (natural(s.cards)) s.done = true;

    const up = valueOf(this.up!);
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
    return [...events, ...this.advance()];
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

  /**
   * Everyone answers insurance at once. `take` is the human's answer; `others`
   * the other seats', by seat.
   */
  decideInsurance(take: boolean, others: Record<number, boolean> = {}): { events: TableEvent[]; coach: Coach } {
    if (this.phase !== "insurance") throw new Error("no insurance offered");
    const mine = this.spots.find((s) => s.seat === this.human)!;
    const unit = this.insuranceEv();
    const evs = { insurance: unit * 0.5, "no-insurance": 0 };
    const best = evs.insurance > 0 ? "insurance" : "no-insurance";
    const chosen = take ? "insurance" : "no-insurance";
    const coach: Coach = { action: chosen, evs, best, cost: (evs[chosen] - evs[best]) * mine.bet };
    this.record(coach.cost);

    const events: TableEvent[] = [];
    for (const s of this.spots) {
      const wants = s.seat === this.human ? take : others[s.seat];
      if (!wants || this.insurance[s.seat] !== undefined) continue;
      const half = s.bet / 2;
      if (s.seat === this.human) {
        if (half > this.bankroll) continue;
        this.bankroll -= half;
      }
      this.insurance[s.seat] = half;
      events.push({ type: "insurance", seat: s.seat, amount: half });
    }
    const nat = this.peek();
    events.push({ type: "peek", natural: nat });
    if (nat) return { events: [...events, ...this.settle()], coach };
    this.phase = "player";
    return { events: [...events, ...this.advance()], coach };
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
    const affordable = spot.seat !== this.human || spot.bet <= this.bankroll;
    const hands = this.spotsOf(spot.seat).length;
    return {
      hit: canHit,
      stand: true,
      double: two && canHit && affordable && (!spot.fromSplit || this.rules.doubleAfterSplit),
      split: pair && affordable && hands <= this.rules.maxSplits && (!splitAce || this.rules.resplitAces),
      surrender: two && !spot.fromSplit && hands === 1 && this.rules.lateSurrender,
    };
  }

  /** What pricing the hand in play needs: hand it to bjmath here or to a worker. */
  priceRequest() {
    const allowed = this.options();
    const spot = this.spots[this.active];
    return {
      comp: this.composition(),
      cards: spot.cards.map(valueOf),
      up: valueOf(this.up!),
      rules: this.rules,
      allowed: {
        canDouble: allowed.double,
        canSplit: allowed.split,
        canSurrender: allowed.surrender,
        splitsLeft: this.rules.maxSplits - this.spotsOf(spot.seat).length,
      },
    };
  }

  /** Price every allowed action for the hand in play, before anything changes. */
  price(): ActionEvs {
    const r = this.priceRequest();
    clearCaches();
    return actionEvs(r.comp, r.cards, r.up, r.rules, r.allowed);
  }

  /**
   * Take an action for the hand in play. For the human's hand it is priced
   * first (`priced` if a worker already did it) and the cost recorded; the
   * other seats' hands are not priced.
   */
  act(action: Action, priced?: ActionEvs): { events: TableEvent[]; coach: Coach | null } {
    if (this.phase !== "player") throw new Error("not your turn");
    const allowed = this.options();
    if (!allowed[action]) throw new Error(`${action} not allowed`);
    const spot = this.spots[this.active];
    const human = spot.seat === this.human;

    let coach: Coach | null = null;
    if (human) {
      const evs = priced ?? this.price();
      const best = bestAction(evs);
      const cost = ((evs[action] ?? 0) - (evs[best] ?? 0)) * spot.bet;
      coach = { action, evs: evs as Record<string, number>, best, cost };
      this.record(cost);
    }

    const events: TableEvent[] = [];
    const here = this.active;
    switch (action) {
      case "hit": {
        const c = this.show(this.draw());
        spot.cards.push(c);
        events.push({ type: "card", to: "player", spot: here, seat: spot.seat, card: c });
        if (total(spot.cards) >= 21) spot.done = true;
        break;
      }
      case "stand":
        spot.done = true;
        break;
      case "double": {
        if (human) this.bankroll -= spot.bet;
        spot.bet *= 2;
        spot.doubled = true;
        events.push({ type: "double", spot: here, seat: spot.seat, bet: spot.bet });
        const c = this.show(this.draw());
        spot.cards.push(c);
        events.push({ type: "card", to: "player", spot: here, seat: spot.seat, card: c });
        spot.done = true;
        break;
      }
      case "split": {
        if (human) this.bankroll -= spot.bet;
        const moved = spot.cards.pop()!;
        spot.fromSplit = true;
        this.spots.splice(here + 1, 0, {
          seat: spot.seat,
          cards: [moved],
          bet: spot.bet,
          doubled: false,
          done: false,
          surrendered: false,
          fromSplit: true,
        });
        events.push({ type: "split", from: here, to: here + 1, seat: spot.seat, bet: spot.bet });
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
        events.push({ type: "card", to: "player", spot: i, seat: spot.seat, card: c });
      }
      if (spot.fromSplit && valueOf(spot.cards[0]) === 1 && !this.rules.hitSplitAces) {
        spot.done = true;
        continue;
      }
      if (total(spot.cards) >= 21) {
        spot.done = true;
        continue;
      }
      events.push({ type: "active", spot: i, seat: spot.seat });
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
    const results: SettledSpot[] = [];
    for (const s of this.spots) {
      const t = total(s.cards);
      let r: Result;
      let n: number;
      if (s.surrendered) [r, n] = ["surrendered", -s.bet / 2];
      else if (natural(s.cards) && !s.fromSplit) [r, n] = dn ? ["push", 0] : ["blackjack", s.bet * this.rules.blackjackPays];
      else if (t > 21) [r, n] = ["bust", -s.bet];
      else if (dn || (dt <= 21 && dt > t)) [r, n] = ["lost", -s.bet];
      else if (dt > 21 || t > dt) [r, n] = ["won", s.bet];
      else [r, n] = ["push", 0];
      s.result = r;
      s.net = n;
      results.push({ seat: s.seat, result: r, net: n, bet: s.bet });
      if (s.seat === this.human) {
        net += n;
        this.bankroll += s.bet + n;
      }
    }
    const ins: Record<number, number> = {};
    for (const [seatKey, amount] of Object.entries(this.insurance)) {
      const seat = Number(seatKey);
      ins[seat] = dn ? amount * 2 : -amount;
      if (seat === this.human) {
        if (dn) this.bankroll += amount * 3;
        net += ins[seat];
      }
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
      bankroll += this.spotsOf(this.human).reduce((a, s) => a + s.bet, 0) + (this.insurance[this.human] ?? 0);
    return { bankroll, seen: [...this.seen], stats: { ...this.stats } };
  }
}

export { ACE, TEN };
