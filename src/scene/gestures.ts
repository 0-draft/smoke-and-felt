/**
 * Hand signals, as a casino wants them: the camera over the table records the
 * hand, not the voice. Each signal is a path for the right hand in world space,
 * drawn in the frame of the seat (`d` out from the dealer, `lx` along the arc)
 * around the hand being played.
 *
 * - hit: tap the felt behind the cards, twice
 * - stand: a flat hand waved side to side over the cards
 * - double: chips go next to the bet, then one finger up
 * - split: chips go next to the bet, then the hand parts the two cards
 * - surrender: a line drawn on the felt behind the bet
 */

import * as THREE from "three";
import type { Action } from "../engine/bjmath";
import { BET_D, TABLE_Y, handOffset, seatPoint } from "./layout";

export type Signal = Action | "slam" | "wave-off";

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The path for `signal` at hand k of n in `seat`, t from 0 to 1. */
export function signalPath(signal: Signal, seat: number, k = 0, n = 1): (t: number) => THREE.Vector3 {
  const lx0 = handOffset(k, n);
  // Relative to the bet circle: `out` toward the player, `side` along the arc, `up` above the felt.
  const at = (out: number, side: number, up: number) => {
    const p = seatPoint(seat, lx0 + side, BET_D + out, TABLE_Y + up);
    return new THREE.Vector3(p.x, p.y, p.z);
  };
  switch (signal) {
    case "hit":
      return (t) => at(0.1, 0, 0.03 + 0.07 * Math.abs(Math.sin(smooth(0.2, 0.8, t) * Math.PI * 2)));
    case "stand":
      return (t) => at(0.0, 0.09 * Math.sin(smooth(0.15, 0.85, t) * Math.PI * 4), 0.1);
    case "double": {
      const k = (t: number) => smooth(0.4, 0.6, t);
      return (t) => at(0.05 + 0.12 * k(t), 0.06, 0.03 + 0.32 * k(t));
    }
    case "split":
      return (t) => at(0.04, 0.07 * Math.cos(smooth(0.25, 0.75, t) * Math.PI), 0.04);
    case "surrender":
      return (t) => at(0.12, -0.09 + 0.18 * smooth(0.2, 0.8, t), 0.015);
    case "slam":
      // Up, a beat, then down hard on the felt in front.
      return (t) => at(0.12, 0, t < 0.45 ? 0.3 * smooth(0.0, 0.3, t) : 0.3 * (1 - smooth(0.45, 0.55, t)) + 0.01);
    case "wave-off":
      // Palm out toward the next seat: "no, no, no".
      return (t) => at(0.18, 0.05 * Math.sin(t * Math.PI * 6), 0.35);
  }
}
