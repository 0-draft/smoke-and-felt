/**
 * Chips you can pick up. Your bankroll stands as real stacks in a row in front
 * of the rail: a click on a stack (or a drag from it) moves the top chip into
 * the betting circle, a click on the bet takes the top one back, and at the
 * settle the dealer's chips slide out of the tray to pay. The other seats bet,
 * double, split and get paid the same way from their own stacks.
 */

import * as THREE from "three";
import {
  CHIP_R,
  CHIP_T,
  DEALER_TRAY,
  HUMAN,
  RACK_D,
  RACK_SPACING,
  TABLE_Y,
  betSpot,
  insuranceSpot,
  npcRack,
  seatPoint,
  type P3,
} from "./layout";
import { animate, ease, wait } from "./tween";
import { CHIP_STYLES, chipSideTexture, chipTopTexture } from "./textures";

export const DENOMS = CHIP_STYLES.map((s) => s.value);
const STACK_MAX = 24;
const COIN = 0.5;

const geometry = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_T, 40, 1);
const coinGeometry = new THREE.CylinderGeometry(CHIP_R * 0.7, CHIP_R * 0.7, CHIP_T * 0.7, 32, 1);
const materials = new Map<number, THREE.Material[]>();

function materialsFor(value: number): THREE.Material[] {
  const hit = materials.get(value);
  if (hit) return hit;
  let mats: THREE.Material[];
  if (value === COIN) {
    const m = new THREE.MeshStandardMaterial({ color: "#c9c4b8", metalness: 0.9, roughness: 0.3 });
    mats = [m, m, m];
  } else {
    const style = CHIP_STYLES.find((s) => s.value === value)!;
    const side = new THREE.MeshStandardMaterial({ map: chipSideTexture(style), roughness: 0.45 });
    const top = new THREE.MeshStandardMaterial({ map: chipTopTexture(style), roughness: 0.4 });
    mats = [side, top, top];
  }
  materials.set(value, mats);
  return mats;
}

export function chipMesh(value: number): THREE.Mesh {
  const m = new THREE.Mesh(value === COIN ? coinGeometry : geometry, materialsFor(value));
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.value = value;
  m.rotation.y = Math.random() * Math.PI * 2;
  return m;
}

/** Fewest chips for an amount, largest first. Halves come as a coin. */
export function greedy(amount: number): number[] {
  const out: number[] = [];
  let left = Math.round(amount * 2) / 2;
  for (const d of [...DENOMS].reverse()) {
    while (left >= d - 1e-9) {
      out.push(d);
      left -= d;
    }
  }
  if (left >= COIN - 1e-9) out.push(COIN);
  return out;
}

/**
 * How the bankroll stands in the rack: as few chips as possible, but with a
 * few of each small denomination kept back so there is always something to bet.
 */
export function breakdown(amount: number): Map<number, number> {
  const counts = new Map<number, number>([[COIN, 0], ...DENOMS.map((d) => [d, 0] as [number, number])]);
  for (const v of greedy(amount)) counts.set(v, counts.get(v)! + 1);
  const want = [5, 5, 4, 3];
  for (let i = 0; i < DENOMS.length - 1; i++) {
    while (counts.get(DENOMS[i])! < want[i]) {
      let j = i + 1;
      while (j < DENOMS.length && counts.get(DENOMS[j])! === 0) j++;
      if (j >= DENOMS.length) break;
      counts.set(DENOMS[j], counts.get(DENOMS[j])! - 1);
      counts.set(DENOMS[j - 1], counts.get(DENOMS[j - 1])! + DENOMS[j] / DENOMS[j - 1]);
    }
  }
  return counts;
}

/** Where chip `k` of a denomination stands in your rack: up to two columns. */
function rackPos(value: number, k: number): P3 {
  const i = value === COIN ? -1 : DENOMS.indexOf(value);
  const col = Math.floor(k / STACK_MAX) % 2;
  const h = (k % STACK_MAX) + Math.floor(k / (STACK_MAX * 2)) * STACK_MAX;
  const lx = (i - (DENOMS.length - 1) / 2) * RACK_SPACING + (col ? 0.046 : 0) - (value === COIN ? 0.02 : 0);
  const p = seatPoint(HUMAN, lx, RACK_D - (col ? 0.03 : 0));
  p.y = TABLE_Y + CHIP_T * (h + 0.5);
  return p;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export async function fly(m: THREE.Object3D, to: P3, ms = 380, lift = 0.07): Promise<void> {
  const from = m.position.clone();
  await animate(ms, (t) => {
    m.position.set(lerp(from.x, to.x, t), lerp(from.y, to.y, t) + lift * 4 * t * (1 - t), lerp(from.z, to.z, t));
  }, ease.inOutCubic);
}

export interface Stack {
  seat: number;
  chips: THREE.Mesh[];
  base: P3;
}

const sum = (chips: THREE.Mesh[]) => chips.reduce((a, c) => a + (c.userData.value as number), 0);

export class ChipLayer {
  group = new THREE.Group();
  /** Your rack: denomination -> chips bottom to top. */
  rack = new Map<number, THREE.Mesh[]>();
  /** Bets placed before the deal, by seat. */
  pending = new Map<number, Stack>();
  /** Bets in play, parallel to the table's hands. */
  bets: Stack[] = [];
  insurance = new Map<number, Stack>();
  /** The other seats' own stacks, for show. */
  private npcStacks = new Map<number, THREE.Mesh[]>();

  // ---- Your rack ------------------------------------------------------------

  setRack(amount: number) {
    for (const chips of this.rack.values()) for (const c of chips) this.group.remove(c);
    this.rack.clear();
    for (const [value, n] of breakdown(amount)) this.addToRack(value, n);
  }

  rackTotal(): number {
    let t = 0;
    for (const [v, chips] of this.rack) t += v * chips.length;
    return t;
  }

  private addToRack(value: number, n: number) {
    const chips = this.rack.get(value) ?? [];
    for (let k = 0; k < n; k++) {
      const m = chipMesh(value);
      const p = rackPos(value, chips.length);
      m.position.set(p.x, p.y, p.z);
      m.userData.rack = value;
      this.group.add(m);
      chips.push(m);
    }
    this.rack.set(value, chips);
  }

  /** Make change in the rack so a chip of `value` is on top, if the rack can afford it. */
  private change(value: number): boolean {
    if ((this.rack.get(value)?.length ?? 0) > 0) return true;
    const i = DENOMS.indexOf(value);
    if (i < 0) return false;
    for (let j = i + 1; j < DENOMS.length; j++) {
      const big = this.rack.get(DENOMS[j]);
      if (!big?.length) continue;
      // One bigger chip becomes a stack of the next size down, and so on.
      this.group.remove(big.pop()!);
      this.addToRack(DENOMS[j - 1], DENOMS[j] / DENOMS[j - 1]);
      return this.change(value);
    }
    return false;
  }

  /** Take the top chip of a denomination out of your rack (it stays in the scene). */
  take(value: number): THREE.Mesh | null {
    if (!this.change(value)) return null;
    const m = this.rack.get(value)!.pop()!;
    m.userData.rack = undefined;
    return m;
  }

  async returnToRack(m: THREE.Mesh, ms = 320) {
    const value = m.userData.value as number;
    const chips = this.rack.get(value) ?? [];
    this.rack.set(value, chips);
    const p = rackPos(value, chips.length);
    chips.push(m);
    m.userData.rack = value;
    m.userData.bet = undefined;
    await fly(m, p, ms);
  }

  // ---- The other seats' stacks ----------------------------------------------

  setNpcStack(seat: number) {
    for (const m of this.npcStacks.get(seat) ?? []) this.group.remove(m);
    const base = npcRack(seat);
    const chips: THREE.Mesh[] = [];
    // Three short stacks of mixed colours: enough to look like money.
    const stacks: [number, number][] = [[25, 7], [5, 9], [100, 4]];
    stacks.forEach(([v, n], col) => {
      for (let k = 0; k < n; k++) {
        const m = chipMesh(v);
        m.position.set(base.x + (col - 1) * 0.05, TABLE_Y + CHIP_T * (k + 0.5), base.z);
        this.group.add(m);
        chips.push(m);
      }
    });
    this.npcStacks.set(seat, chips);
  }

  /** Chips worth `amount`, from your rack (making change) or out of a seat's own stack. */
  private source(seat: number, amount: number): THREE.Mesh[] {
    if (seat !== HUMAN) {
      const base = npcRack(seat);
      return greedy(amount).map((v, k) => {
        const m = chipMesh(v);
        m.position.set(base.x, TABLE_Y + CHIP_T * (k + 8), base.z);
        this.group.add(m);
        return m;
      });
    }
    const out: THREE.Mesh[] = [];
    let left = Math.round(amount * 2) / 2;
    for (const d of [...DENOMS].reverse().concat(COIN)) {
      while (left >= d - 1e-9) {
        const m = this.take(d);
        if (!m) break;
        out.push(m);
        left -= d;
      }
    }
    return out;
  }

  // ---- Bets before the deal -------------------------------------------------

  private stackFor(seat: number): Stack {
    let s = this.pending.get(seat);
    if (!s) {
      s = { seat, chips: [], base: betSpot(seat, 0, 1) };
      this.pending.set(seat, s);
    }
    return s;
  }

  private topOf(s: Stack): P3 {
    return { x: s.base.x, y: s.base.y + CHIP_T * (s.chips.length + 0.5), z: s.base.z };
  }

  betTotal(seat = HUMAN): number {
    return sum(this.pending.get(seat)?.chips ?? []);
  }

  /** Click on a rack stack: its top chip goes into your circle. */
  async bet(value: number): Promise<boolean> {
    const m = this.take(value);
    if (!m) return false;
    await this.toBet(m);
    return true;
  }

  async toBet(m: THREE.Mesh) {
    const s = this.stackFor(HUMAN);
    const p = this.topOf(s);
    s.chips.push(m);
    m.userData.bet = HUMAN;
    await fly(m, { x: p.x + (Math.random() - 0.5) * 0.002, y: p.y, z: p.z + (Math.random() - 0.5) * 0.002 }, 340);
  }

  /** Click on your bet: the top chip goes home. */
  async unbet(): Promise<boolean> {
    const m = this.pending.get(HUMAN)?.chips.pop();
    if (!m) return false;
    await this.returnToRack(m);
    return true;
  }

  async clearBet() {
    const chips = this.pending.get(HUMAN)?.chips.splice(0).reverse() ?? [];
    await Promise.all(chips.map((m, i) => wait(i * 30).then(() => this.returnToRack(m))));
  }

  /** Another seat puts its bet down. */
  async npcBet(seat: number, amount: number) {
    const s = this.stackFor(seat);
    for (const m of this.source(seat, amount)) {
      const p = this.topOf(s);
      s.chips.push(m);
      await fly(m, p, 300, 0.05);
    }
  }

  /** At the deal, the pending stacks become the hands' stacks, in table order. */
  commit(seats: number[]) {
    this.bets = seats.map((seat) => this.stackFor(seat));
    this.pending.clear();
  }

  // ---- In play ----------------------------------------------------------------

  /** Respread after a split: `bases` is every hand's stack position, in table order. */
  async respread(bases: P3[]) {
    await Promise.all(
      this.bets.map((s, i) => {
        s.base = bases[i];
        let main = 0;
        let dbl = 0;
        return Promise.all(
          s.chips.map((m) =>
            m.userData.double
              ? fly(m, { x: s.base.x + CHIP_R * 2.2, y: TABLE_Y + CHIP_T * (dbl++ + 0.5), z: s.base.z }, 260, 0.01)
              : fly(m, { x: s.base.x, y: TABLE_Y + CHIP_T * (main++ + 0.5), z: s.base.z }, 260, 0.01),
          ),
        );
      }),
    );
  }

  /** A split: a new stack at `to` matching the bet at `from`, then everything respreads. */
  async split(from: number, to: number, bases: P3[]) {
    const seat = this.bets[from].seat;
    const amount = sum(this.bets[from].chips.filter((c) => !c.userData.double));
    this.bets.splice(to, 0, { seat, chips: [], base: bases[to] });
    await this.respread(bases);
    const s = this.bets[to];
    for (const m of this.source(seat, amount)) {
      const p = this.topOf(s);
      s.chips.push(m);
      await fly(m, p, 260);
    }
  }

  /** A double: a matching stack beside the original bet, as at a real table. */
  async double(i: number) {
    const s = this.bets[i];
    const amount = sum(s.chips);
    let k = 0;
    for (const m of this.source(s.seat, amount)) {
      m.userData.double = true;
      s.chips.push(m);
      await fly(m, { x: s.base.x + CHIP_R * 2.2, y: TABLE_Y + CHIP_T * (k++ + 0.5), z: s.base.z }, 260);
    }
  }

  async insure(seat: number, amount: number) {
    const s: Stack = { seat, chips: [], base: insuranceSpot(seat) };
    this.insurance.set(seat, s);
    for (const m of this.source(seat, amount)) {
      const p = this.topOf(s);
      s.chips.push(m);
      await fly(m, p, 300);
    }
  }

  // ---- The settle -----------------------------------------------------------

  private async toTray(chips: THREE.Mesh[]) {
    await Promise.all(
      chips.map((m, i) =>
        wait(i * 25)
          .then(() => fly(m, { x: DEALER_TRAY.x + (Math.random() - 0.5) * 0.2, y: TABLE_Y + 0.01, z: DEALER_TRAY.z }, 420, 0.04))
          .then(() => void this.group.remove(m)),
      ),
    );
  }

  private async home(seat: number, chips: THREE.Mesh[]) {
    const to = seat === HUMAN ? null : npcRack(seat);
    await Promise.all(
      chips.map((m, i) =>
        wait(i * 20)
          .then(() => fly(m, to ?? rackPos(m.userData.value, (this.rack.get(m.userData.value)?.length ?? 0) + 2), 420))
          .then(() => void this.group.remove(m)),
      ),
    );
  }

  /** Pay `amount` out of the tray beside a stack. */
  private async pay(base: P3, amount: number): Promise<THREE.Mesh[]> {
    const out: THREE.Mesh[] = [];
    const vals = greedy(amount);
    for (let k = 0; k < vals.length; k++) {
      const m = chipMesh(vals[k]);
      m.position.set(DEALER_TRAY.x, TABLE_Y + 0.02, DEALER_TRAY.z);
      this.group.add(m);
      out.push(m);
      await fly(m, { x: base.x - CHIP_R * 2.3, y: TABLE_Y + CHIP_T * (k + 0.5), z: base.z }, 240, 0.05);
    }
    return out;
  }

  /**
   * Take the losers, pay the winners (right to left, as a dealer does), then
   * stand your rack up again at `bankroll`.
   */
  async settle(results: { seat: number; result: string; net: number }[], insurance: Record<number, number>, bankroll: number) {
    const jobs: Promise<void>[] = [];
    for (const [seat, s] of this.insurance) {
      const net = insurance[seat] ?? 0;
      if (net > 0) jobs.push(this.pay(s.base, net).then((paid) => this.home(seat, [...s.chips, ...paid])));
      else jobs.push(this.toTray(s.chips));
    }
    this.insurance.clear();
    // Losers first, all at once.
    results.forEach((r, i) => {
      const s = this.bets[i];
      if (s && r.net < 0) jobs.push(this.toTray(s.chips));
    });
    for (let i = results.length - 1; i >= 0; i--) {
      const s = this.bets[i];
      const r = results[i];
      if (!s) continue;
      if (r.net > 0) {
        const paid = await this.pay(s.base, r.net);
        jobs.push(wait(250).then(() => this.home(s.seat, [...s.chips, ...paid])));
      } else if (r.net === 0) {
        jobs.push(this.home(s.seat, s.chips));
      }
    }
    await Promise.all(jobs);
    this.bets = [];
    this.setRack(bankroll);
  }

  /** Chips under the pointer: your rack and your pending bet. */
  pickable(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const chips of this.rack.values()) out.push(...chips);
    out.push(...(this.pending.get(HUMAN)?.chips ?? []));
    return out;
  }
}
