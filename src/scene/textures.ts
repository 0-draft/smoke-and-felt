/**
 * Every texture the table needs is drawn here on a canvas: nothing to download,
 * and the cards are the same deck readme-casino draws (scripts/make_cards.py) —
 * the suits are the same paths, the face and ink the same colours.
 */

import * as THREE from "three";
import type { Card } from "../engine/game";
import type { Theme } from "./themes";

const FACE = "#fbf9f4";
const FACE_EDGE = "#d8d2c4";
const INK = "#1f2328";
const RED = "#b3261e";

/** Each suit drawn inside a 24x24 box, as in make_cards.py. */
const SUIT_PATHS: Record<string, string[]> = {
  S: [
    "M12 2C12 2 3.6 9.2 3.6 14.4a4.6 4.6 0 0 0 7.5 3.6c-.2 1.4-1.2 3.4-2.7 4.8h7.2c-1.5-1.4-2.5-3.4-2.7-4.8a4.6 4.6 0 0 0 7.5-3.6C20.4 9.2 12 2 12 2Z",
  ],
  H: ["M12 21.6S3 14.8 3 9.2A4.9 4.9 0 0 1 12 6.4 4.9 4.9 0 0 1 21 9.2c0 5.6-9 12.4-9 12.4Z"],
  D: ["M12 1.6 20.4 12 12 22.4 3.6 12Z"],
  C: [
    "M16.2 7.4a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 1 1 8.4 0Z",
    "M11.1 14.4a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 1 1 8.4 0Z",
    "M21.3 14.4a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 1 1 8.4 0Z",
    "M10.9 13.2h2.2c0 4.2.6 7.2 2.6 9.2h-7.4c2-2 2.6-5 2.6-9.2Z",
  ],
};

const SUIT_PATH2D = Object.fromEntries(
  Object.entries(SUIT_PATHS).map(([k, ds]) => [k, ds.map((d) => new Path2D(d))]),
);

function pip(ctx: CanvasRenderingContext2D, suit: string, cx: number, cy: number, size: number, ink: string, flip = false) {
  ctx.save();
  ctx.translate(cx, cy);
  if (flip) ctx.rotate(Math.PI);
  ctx.scale(size / 24, size / 24);
  ctx.translate(-12, -12);
  ctx.fillStyle = ink;
  for (const p of SUIT_PATH2D[suit]) ctx.fill(p);
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTexture(c: HTMLCanvasElement, anisotropy = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

// --------------------------------------------------------------------------
// Cards
// --------------------------------------------------------------------------

export const CARD_PX = { w: 250, h: 350 };
const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif";

/** Pip layouts for 2..10 on a 0..1 grid, as printed on a standard deck. */
const PIPS: Record<number, [number, number][]> = {
  2: [[0.5, 0.18], [0.5, 0.82]],
  3: [[0.5, 0.18], [0.5, 0.5], [0.5, 0.82]],
  4: [[0.28, 0.18], [0.72, 0.18], [0.28, 0.82], [0.72, 0.82]],
  5: [[0.28, 0.18], [0.72, 0.18], [0.5, 0.5], [0.28, 0.82], [0.72, 0.82]],
  6: [[0.28, 0.18], [0.72, 0.18], [0.28, 0.5], [0.72, 0.5], [0.28, 0.82], [0.72, 0.82]],
  7: [[0.28, 0.18], [0.72, 0.18], [0.5, 0.34], [0.28, 0.5], [0.72, 0.5], [0.28, 0.82], [0.72, 0.82]],
  8: [[0.28, 0.18], [0.72, 0.18], [0.5, 0.34], [0.28, 0.5], [0.72, 0.5], [0.5, 0.66], [0.28, 0.82], [0.72, 0.82]],
  9: [[0.28, 0.16], [0.72, 0.16], [0.28, 0.39], [0.72, 0.39], [0.5, 0.5], [0.28, 0.61], [0.72, 0.61], [0.28, 0.84], [0.72, 0.84]],
  10: [[0.28, 0.16], [0.72, 0.16], [0.5, 0.28], [0.28, 0.39], [0.72, 0.39], [0.28, 0.61], [0.72, 0.61], [0.5, 0.72], [0.28, 0.84], [0.72, 0.84]],
};

const faceCache = new Map<string, THREE.CanvasTexture>();

export function cardFace(card: Card): THREE.CanvasTexture {
  const hit = faceCache.get(card);
  if (hit) return hit;
  const { w, h } = CARD_PX;
  const [c, ctx] = canvas(w, h);
  const rank = card[0];
  const suit = card[1];
  const ink = suit === "H" || suit === "D" ? RED : INK;
  const label = rank === "T" ? "10" : rank;

  ctx.fillStyle = FACE;
  roundRect(ctx, 0, 0, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = FACE_EDGE;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Corner indices, both ends.
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) {
      ctx.translate(w, h);
      ctx.rotate(Math.PI);
    }
    ctx.fillStyle = ink;
    ctx.font = `700 46px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(label, 30, 54, 50);
    pip(ctx, suit, 30, 80, 28, ink);
    ctx.restore();
  }

  const box = { x: 58, y: 40, w: w - 116, h: h - 80 };
  const n = rank === "A" ? 1 : rank === "T" ? 10 : Number(rank);
  if (rank === "A") {
    pip(ctx, suit, w / 2, h / 2, 110, ink);
  } else if ("JQK".includes(rank)) {
    // Court cards: a framed panel with the letter large, no portrait to copy.
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    roundRect(ctx, box.x, box.y, box.w, box.h, 8);
    ctx.stroke();
    ctx.fillStyle = suit === "H" || suit === "D" ? "#f6e4dc" : "#e6e4df";
    roundRect(ctx, box.x + 6, box.y + 6, box.w - 12, box.h - 12, 6);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = `700 120px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(rank, w / 2, h / 2 - 20);
    pip(ctx, suit, w / 2, h / 2 + 70, 48, ink);
  } else {
    for (const [px, py] of PIPS[n]) {
      pip(ctx, suit, box.x + px * box.w, box.y + py * box.h, 40, ink, py > 0.55);
    }
  }

  const t = toTexture(c);
  faceCache.set(card, t);
  return t;
}

const backCache = new Map<string, THREE.CanvasTexture>();

export function cardBack(theme: Theme): THREE.CanvasTexture {
  const hit = backCache.get(theme.id);
  if (hit) return hit;
  const { w, h } = CARD_PX;
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = FACE;
  roundRect(ctx, 0, 0, w, h, 18);
  ctx.fill();
  ctx.save();
  roundRect(ctx, 12, 12, w - 24, h - 24, 10);
  ctx.clip();
  ctx.fillStyle = theme.cardBack;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = theme.cardBackLine;
  ctx.lineWidth = 5;
  // The diagonal hatch of readme-casino's back, both ways.
  for (let x = -h; x < w + h; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h * 0.6, h);
    ctx.moveTo(x + h * 0.6, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = theme.cardBackLine;
  ctx.lineWidth = 4;
  roundRect(ctx, 12, 12, w - 24, h - 24, 10);
  ctx.stroke();
  const t = toTexture(c);
  backCache.set(theme.id, t);
  return t;
}

// --------------------------------------------------------------------------
// Chips
// --------------------------------------------------------------------------

export interface ChipStyle {
  value: number;
  face: string;
  edge: string;
  ink: string;
  spot: string;
}

/** The colours a real rack uses for these denominations. */
export const CHIP_STYLES: ChipStyle[] = [
  { value: 1, face: "#f3efe6", edge: "#cfc9bb", ink: "#1f2328", spot: "#2f5fa8" },
  { value: 5, face: "#c1272d", edge: "#8e1c21", ink: "#fdf7f7", spot: "#f3efe6" },
  { value: 25, face: "#2e7d4f", edge: "#1f5a38", ink: "#f4faf6", spot: "#f3efe6" },
  { value: 100, face: "#1d1d20", edge: "#0d0d0f", ink: "#f2f2f2", spot: "#f3efe6" },
  { value: 500, face: "#5b2a86", edge: "#3e1c5c", ink: "#f6f0fb", spot: "#e8c766" },
];

const chipTop = new Map<number, THREE.CanvasTexture>();
const chipSide = new Map<number, THREE.CanvasTexture>();

export function chipTopTexture(s: ChipStyle): THREE.CanvasTexture {
  const hit = chipTop.get(s.value);
  if (hit) return hit;
  const size = 256;
  const [c, ctx] = canvas(size, size);
  const r = size / 2;
  ctx.fillStyle = s.face;
  ctx.fillRect(0, 0, size, size);
  // Edge spots: six inlays around the rim.
  ctx.fillStyle = s.spot;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.fillRect(-14, -r, 28, 30);
    ctx.restore();
  }
  // Inner ring and inlay.
  ctx.strokeStyle = s.spot;
  ctx.lineWidth = 5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.arc(r, r, r * 0.66, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = s.edge;
  ctx.beginPath();
  ctx.arc(r, r, r * 0.56, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = s.ink;
  ctx.font = `700 ${s.value >= 100 ? 64 : 76}px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(s.value), r, r + 4);
  const t = toTexture(c);
  chipTop.set(s.value, t);
  return t;
}

export function chipSideTexture(s: ChipStyle): THREE.CanvasTexture {
  const hit = chipSide.get(s.value);
  if (hit) return hit;
  const [c, ctx] = canvas(256, 16);
  ctx.fillStyle = s.face;
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillStyle = s.spot;
  for (let i = 0; i < 6; i++) ctx.fillRect(i * (256 / 6) + 6, 0, 256 / 6 / 3, 16);
  const t = toTexture(c, 4);
  t.wrapS = THREE.RepeatWrapping;
  chipSide.set(s.value, t);
  return t;
}

// --------------------------------------------------------------------------
// Felt: the layout printed on the cloth
// --------------------------------------------------------------------------

/**
 * The felt texture covers the table top's bounding box: x in [-R, R], z in
 * [zFlat, zFlat + R], mapped to the canvas with the dealer's edge at the top.
 */
export function feltTexture(theme: Theme, radius: number, circles: { x: number; z: number; r: number }[], zFlat: number): THREE.CanvasTexture {
  const W = 2048;
  const H = 1024;
  const [c, ctx] = canvas(W, H);
  const sx = (x: number) => ((x + radius) / (2 * radius)) * W;
  const sz = (z: number) => ((z - zFlat) / radius) * H;
  const px = W / (2 * radius);

  // Cloth: base colour with a little noise so it does not read as plastic.
  ctx.fillStyle = theme.felt;
  ctx.fillRect(0, 0, W, H);
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  // Vignette toward the rail: cloth always looks darker at the edge.
  const g = ctx.createRadialGradient(sx(0), sz(zFlat), 0, sx(0), sz(zFlat), radius * px);
  g.addColorStop(0.6, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = theme.feltPrint;
  ctx.strokeStyle = theme.feltPrint;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Arced lines of print, centred on the dealer, each letter advanced by its
  // own width along the arc so nothing crowds.
  const arcText = (text: string, r: number, size: number, weight = 700, tracking = 0.12) => {
    ctx.save();
    ctx.font = `${weight} ${size}px ${theme.printFont}`;
    const rp = r * px;
    const widths = [...text].map((ch) => ctx.measureText(ch).width + size * tracking);
    const totalAngle = widths.reduce((a, b) => a + b, 0) / rp;
    ctx.translate(sx(0), sz(zFlat));
    let a = totalAngle / 2;
    [...text].forEach((ch, i) => {
      const half = widths[i] / 2 / rp;
      a -= half;
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, rp);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      a -= half;
    });
    ctx.restore();
  };
  arcText(theme.feltTitle, radius * 0.47, 54);
  arcText("DEALER MUST DRAW TO 16 AND STAND ON ALL 17s", radius * 0.395, 24, 500, 0.08);
  // Insurance band.
  ctx.lineWidth = 4;
  for (const rr of [0.56, 0.63]) {
    ctx.beginPath();
    ctx.arc(sx(0), sz(zFlat), radius * rr * px, 0.35, Math.PI - 0.35);
    ctx.stroke();
  }
  arcText("INSURANCE PAYS 2 TO 1", radius * 0.595, 30, 700, 0.3);

  // A betting circle for every seat.
  for (const c of circles) {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(sx(c.x), sz(c.z), c.r * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx(c.x), sz(c.z), c.r * px * 0.86, 0, Math.PI * 2);
    ctx.stroke();
  }

  // The theme's emblem, under the dealer's cards.
  ctx.globalAlpha = 0.5;
  ctx.font = `400 46px ${theme.printFont}`;
  ctx.fillText(theme.emblem, sx(0), sz(zFlat + radius * 0.06));
  ctx.globalAlpha = 1;

  return toTexture(c, 16);
}

// --------------------------------------------------------------------------
// Room surfaces: planks and bricks, drawn rather than downloaded
// --------------------------------------------------------------------------

export function plankTexture(base: string, dark: string, boards = 8): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  const bw = 1024 / boards;
  for (let i = 0; i < boards; i++) {
    const shade = 0.85 + Math.random() * 0.3;
    ctx.fillStyle = base;
    ctx.fillRect(i * bw, 0, bw, 1024);
    ctx.fillStyle = `rgba(0,0,0,${(1 - shade + 0.15).toFixed(2)})`;
    ctx.fillRect(i * bw, 0, bw, 1024);
    // Grain.
    ctx.strokeStyle = dark;
    ctx.globalAlpha = 0.25;
    for (let k = 0; k < 14; k++) {
      ctx.lineWidth = 1 + Math.random() * 2;
      ctx.beginPath();
      const x0 = i * bw + Math.random() * bw;
      ctx.moveTo(x0, 0);
      for (let y = 0; y <= 1024; y += 64) ctx.lineTo(x0 + Math.sin(y / 90 + k) * 4, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark;
    ctx.fillRect(i * bw, 0, 3, 1024);
    // A butt joint somewhere along the board, and its nails.
    const joint = Math.random() * 1024;
    ctx.fillRect(i * bw, joint, bw, 3);
    ctx.fillStyle = "rgba(20,20,20,0.7)";
    for (const y of [joint - 10, joint + 13]) {
      ctx.beginPath();
      ctx.arc(i * bw + bw * 0.5, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function brickTexture(brick: string, mortar: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, 1024, 1024);
  const bh = 64;
  const bw = 128;
  for (let row = 0; row < 1024 / bh; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < 1024 + bw; x += bw) {
      const v = 0.8 + Math.random() * 0.35;
      ctx.fillStyle = brick;
      ctx.fillRect(x + off + 4, row * bh + 4, bw - 8, bh - 8);
      ctx.fillStyle = `rgba(0,0,0,${(1.1 - v).toFixed(2)})`;
      ctx.fillRect(x + off + 4, row * bh + 4, bw - 8, bh - 8);
    }
  }
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function wallpaperTexture(base: string, stripe: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = stripe;
  for (let x = 0; x < 512; x += 64) ctx.fillRect(x, 0, 18, 512);
  // A small damask-ish diamond between stripes.
  ctx.globalAlpha = 0.35;
  for (let y = 0; y < 512; y += 64)
    for (let x = 41; x < 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y + 12);
      ctx.lineTo(x + 10, y + 32);
      ctx.lineTo(x, y + 52);
      ctx.lineTo(x - 10, y + 32);
      ctx.closePath();
      ctx.fill();
    }
  ctx.globalAlpha = 1;
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Casino carpet: a dark ground with a busy repeat of medallions and scrolls. */
export function carpetTexture(ground: string, figure: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = figure;
  ctx.fillStyle = figure;
  ctx.lineWidth = 5;
  for (const [cx, cy] of [[128, 128], [384, 384], [384, 128], [128, 384]]) {
    const big = (cx + cy) % 512 === 256;
    ctx.globalAlpha = big ? 0.75 : 0.45;
    // A medallion: rings and eight petals.
    for (const r of big ? [70, 52] : [38]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = big ? 34 : 20;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, big ? 14 : 8, big ? 6 : 4, a, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Scrolls between them.
  ctx.globalAlpha = 0.3;
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 256 + 256;
    const y = Math.floor(i / 2) * 256;
    ctx.beginPath();
    ctx.moveTo(x - 60, y);
    ctx.bezierCurveTo(x - 30, y - 50, x + 30, y + 50, x + 60, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
