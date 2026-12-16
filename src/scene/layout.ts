/**
 * Where everything is, in metres. y is up; the dealer stands on the -z side
 * facing +z, and five seats sit around the arc on the +z side.
 *
 * The table is a half-moon (the layout ronpicard/blackjack-royale uses, MIT):
 * a straight dealer edge along z = FLAT_Z and an arc of radius FELT_R toward
 * the players, centred on (0, FLAT_Z). Every seat has its own frame: `d` is the
 * distance out from the dealer's centre, `lx` the offset across the seat
 * (positive toward world +x for the middle seat).
 */

export const TABLE_Y = 0.8;
export const FELT_R = 1.1;
export const RAIL_W = 0.1;
export const FLAT_Z = -0.42;

// Cards are drawn half again as large as a real bridge card: at a seat's
// distance a true-size card is a postage stamp.
export const CARD_W = 0.11;
export const CARD_H = 0.154;
export const CARD_T = 0.0008;

export const CHIP_R = 0.022;
export const CHIP_T = 0.0042;

export const SEATS = 5;
/** You sit in the middle. Seat 0 is first base, the dealer's left (+x). */
export const HUMAN = 2;
const SEAT_STEP = 0.44;

export const BET_D = FELT_R * 0.8;
export const BET_R = 0.075;
const CARD_D = BET_D - 0.17;
const INSURANCE_D = FELT_R * 0.545;
export const RACK_D = FELT_R * 0.935;
export const RACK_SPACING = 0.1;
const CHAIR_D = FELT_R + 0.42;

export const SHOE = { x: 0.68, z: FLAT_Z + 0.16 };
export const DISCARD = { x: -0.68, z: FLAT_Z + 0.16 };
export const DEALER_TRAY = { x: 0, z: FLAT_Z + 0.07 };
export const DEALER_STAND = { x: 0, z: FLAT_Z - 0.38 };

export const SPLIT_SPACING = 0.15;

export interface P3 {
  x: number;
  y: number;
  z: number;
}

export const seatAngle = (s: number) => Math.PI / 2 + (s - HUMAN) * SEAT_STEP;

/** A point in seat `s`'s frame, on the felt. */
export function seatPoint(s: number, lx: number, d: number, y = TABLE_Y): P3 {
  const a = seatAngle(s);
  return { x: Math.cos(a) * d + Math.sin(a) * lx, y, z: FLAT_Z + Math.sin(a) * d - Math.cos(a) * lx };
}

/** Yaw that turns a card (or anything drawn facing +z) to face seat `s`. */
export const seatYaw = (s: number) => Math.PI / 2 - seatAngle(s);

/** Yaw that turns a person (modelled facing +z) in seat `s` toward the dealer. */
export const personYaw = (s: number) => {
  const a = seatAngle(s);
  return Math.atan2(-Math.cos(a), -Math.sin(a));
};

export const chairAt = (s: number) => seatPoint(s, 0, CHAIR_D, 0);

/** The human's betting circle, for the drag target and its glow. */
export const BET = (() => {
  const p = seatPoint(HUMAN, 0, BET_D);
  return { x: p.x, z: p.z, r: BET_R };
})();

export const handOffset = (k: number, n: number) => (k - (n - 1) / 2) * SPLIT_SPACING;

/** Card `c` of a seat's hand `k` (of `n`): cascading up and to the right. */
export function playerCard(seat: number, k: number, n: number, c: number): P3 {
  const p = seatPoint(seat, handOffset(k, n) - 0.018 + c * 0.026, CARD_D - c * 0.03);
  p.y = TABLE_Y + CARD_T * (c + 0.5);
  return p;
}

/** The bet for a seat's hand `k` of `n`. */
export const betSpot = (seat: number, k: number, n: number): P3 => seatPoint(seat, handOffset(k, n), BET_D);

/** Where a hand's total is written: just in front of its bet, toward the player. */
export const handLabel = (seat: number, k: number, n: number): P3 => seatPoint(seat, handOffset(k, n), BET_D + 0.1);

export const insuranceSpot = (seat: number): P3 => seatPoint(seat, 0, INSURANCE_D);

/** Where a seat's own chips stand when they are not in play. */
export const npcRack = (seat: number): P3 => seatPoint(seat, 0.05, RACK_D);

export function dealerCard(k: number): P3 {
  return {
    x: -CARD_W * 0.55 + k * (CARD_W + 0.008),
    y: TABLE_Y + CARD_T * (k + 0.5),
    z: FLAT_Z + 0.24,
  };
}
