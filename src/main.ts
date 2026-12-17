/**
 * Smoke & Felt: the stage, the room, the people at the table, and the round
 * being played.
 *
 * The engine (src/engine) decides everything and returns events; this file
 * animates them one after another, plays the other four seats when it is their
 * turn, and asks a worker what each of your decisions is worth while you are
 * looking at the cards.
 */

import "./style.css";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

import type { Action, ActionEvs } from "./engine/bjmath";
import { Table, type Coach, type TableEvent, natural, spell, total, valueOf } from "./engine/game";
import { basic, npcAction, npcBet, npcInsurance } from "./engine/strategy";
import { bestTotal, handState, isSoft } from "./engine/bjmath";
import { Critic, handZh } from "./critic";
import { signalPath, type Signal } from "./scene/gestures";
import type { PriceRequest } from "./engine/pricer.worker";
import PricerWorker from "./engine/pricer.worker?worker";
import * as sfx from "./audio";
import { CardLayer, type CardMesh } from "./scene/cards";
import { ChipLayer, DENOMS } from "./scene/chips";
import { Person } from "./scene/characters";
import {
  BET,
  DEALER_STAND,
  SHOE,
  HUMAN,
  TABLE_Y,
  betSpot,
  chairAt,
  dealerCard,
  handLabel,
  personYaw,
  playerCard,
  seatYaw,
} from "./scene/layout";
import { buildRoom, type Room } from "./scene/room";
import { buildTable, type TableView } from "./scene/table";
import { THEMES, type Costume, type Regular, type Theme } from "./scene/themes";
import { animate, setSpeed, tick, wait } from "./scene/tween";

// ---------------------------------------------------------------------------
// Saved state
// ---------------------------------------------------------------------------

const KEY = "smoke-and-felt:v1";
interface Saved {
  bankroll: number;
  seen: string[];
  stats: { hands: number; net: number; decisions: number; cost: number };
  theme: Theme["id"];
  costume: Record<Theme["id"], string>;
  lastBet: number[];
  odds: boolean;
  sound: boolean;
  credit: number;
}

function load(): Saved {
  const fresh: Saved = {
    bankroll: 1000,
    seen: [],
    stats: { hands: 0, net: 0, decisions: 0, cost: 0 },
    theme: "saloon",
    costume: { saloon: "outlaw", speakeasy: "don", city: "highroller" },
    lastBet: [25],
    odds: false,
    sound: true,
    credit: 0,
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (s && typeof s === "object") return { ...fresh, ...s, costume: { ...fresh.costume, ...(s.costume ?? {}) } };
  } catch {
    /* a broken save is a fresh one */
  }
  return fresh;
}

const saved = load();
const table = new Table({ bankroll: saved.bankroll, seen: saved.seen, stats: saved.stats, human: HUMAN });
const save = () => {
  const snap = table.snapshot();
  saved.bankroll = snap.bankroll;
  saved.seen = snap.seen;
  saved.stats = snap.stats;
  localStorage.setItem(KEY, JSON.stringify(saved));
};

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const money = (n: number, signed = false) => {
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return `${n < 0 ? "−" : signed && n > 0 ? "+" : ""}$${s}`;
};
const ui = {
  door: $("door"),
  bar: $("bar"),
  actions: $("actions"),
  betRow: $("bet-row"),
  playRow: $("play-row"),
  insRow: $("ins-row"),
  bet: $<HTMLOutputElement>("bet"),
  bankroll: $<HTMLOutputElement>("bankroll"),
  shoe: $<HTMLOutputElement>("shoe"),
  cost: $<HTMLOutputElement>("cost"),
  say: $("say"),
  hands: $("hands"),
  ledger: $("ledger"),
  ledgerList: $("ledger-list"),
  tray: $("tray-panel"),
  trayList: $("tray-list"),
  loading: $("loading"),
};

let sayTimer = 0;
function say(text: string, ms = 3200) {
  ui.say.textContent = text;
  ui.say.classList.add("on");
  clearTimeout(sayTimer);
  sayTimer = window.setTimeout(() => ui.say.classList.remove("on"), ms);
}
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

// ---------------------------------------------------------------------------
// Stage
// ---------------------------------------------------------------------------

const canvas = $<HTMLCanvasElement>("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, 1, 0.02, 40);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 0.98));
composer.addPass(new OutputPass());
// Vignette and a little film grain, after tone mapping.
const grain = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, amount: { value: 0.035 }, vignette: { value: 0.9 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform float amount; uniform float vignette; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + time) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      c.rgb *= smoothstep(0.85, 0.85 - vignette * 0.55, d);
      c.rgb += (rnd(vUv * 1000.0) - 0.5) * amount;
      gl_FragColor = c;
    }`,
});
composer.addPass(grain);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  // Narrow screens need a wider lens to keep the felt in view.
  camera.fov = (w / h < 1 ? 66 : w / h < 1.4 ? 52 : 44) * (view === "shoulder" ? 1.35 : 1);
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------------------
// The world for the chosen room
// ---------------------------------------------------------------------------

interface World {
  theme: Theme;
  group: THREE.Group;
  room: Room;
  table: TableView;
  cards: CardLayer;
  chips: ChipLayer;
  dealer: Person | null;
  player: Person | null;
  regulars: Map<number, Person>;
}

let world: World | null = null;
let theme: Theme = THEMES[saved.theme] ?? THEMES.saloon;

const costumeFor = (t: Theme): Costume => t.costumes.find((c) => c.id === saved.costume[t.id]) ?? t.costumes[0];
const regularAt = (seat: number): Regular | undefined => theme.regulars.find((r) => r.seat === seat);
/** What the table calls them: "The Professor" is Professor, "Doc Halloway" is Doc. */
const nick = (r: Regular | undefined) => r?.name.replace(/^(The|Uncle) /, "").split(" ")[0] ?? "";

function chair(t: Theme): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshPhysicalMaterial({ color: t.id === "saloon" ? "#4a2a14" : "#1e1210", roughness: 0.5, clearcoat: 0.5 });
  const cushion = new THREE.MeshStandardMaterial({ color: t.id === "saloon" ? "#5a1f1f" : "#4a1018", roughness: 0.8 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.44), cushion);
  seat.position.y = 0.48;
  g.add(seat);
  for (const [x, z] of [[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.46, 8), wood);
    leg.position.set(x, 0.23, z);
    g.add(leg);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.04), wood);
  back.position.set(0, 0.76, 0.21);
  g.add(back);
  g.traverse((o) => (o.castShadow = o.receiveShadow = true));
  return g;
}

/** Rocketbox clips (people.json): a player's, sitting at a table; the dealer's, standing. */
const SEATED = ["sit_idle", "sit_breathe", "sit_waiting", "sit_thoughtful", "sit_shrug"];
const STANDING = ["stand_idle", "stand_talk", "stand_wave"];

/** Sit a person in seat `s`: facing the dealer, hips on the chair. */
async function seatPerson(w: World, s: number, dress: Costume | Regular): Promise<Person> {
  const p = await Person.create(dress, 1.78, SEATED);
  const c = chairAt(s);
  p.root.position.set(c.x, 0, c.z);
  p.root.rotation.y = personYaw(s);
  p.play("sit_idle", 0);
  // Start everyone at a different point in the loop, so they do not breathe in unison.
  p.update(Math.random() * 2);
  w.group.add(p.root);
  p.root.updateMatrixWorld(true);
  const hips = (p.hips ?? p.root).getWorldPosition(new THREE.Vector3());
  // The chair's back is behind the hips, so the seat centre is a little toward the table.
  const toward = new THREE.Vector3(-c.x, 0, -0.42 - c.z).normalize().multiplyScalar(0.02);
  p.root.position.x += c.x + toward.x - hips.x;
  p.root.position.y += 0.56 - hips.y;
  p.root.position.z += c.z + toward.z - hips.z;
  return p;
}

async function buildWorld(t: Theme): Promise<World> {
  const group = new THREE.Group();
  const room = buildRoom(t);
  const tbl = buildTable(t);
  const cards = new CardLayer(t, tbl.shoeMouth);
  const chips = new ChipLayer();
  group.add(room.group, tbl.group, cards.group, chips.group);
  for (let s = 0; s < 5; s++) {
    const ch = chair(t);
    const c = chairAt(s);
    ch.position.set(c.x, 0, c.z);
    ch.rotation.y = personYaw(s) - Math.PI;
    group.add(ch);
  }

  scene.fog = new THREE.FogExp2(t.fog, t.fogDensity);
  scene.background = new THREE.Color(t.fog);
  renderer.toneMappingExposure = t.exposure;

  const w: World = { theme: t, group, room, table: tbl, cards, chips, dealer: null, player: null, regulars: new Map() };
  // Cigar smoke rises from every lit cigar at the table.
  room.smoke.addSource(() => {
    const smokers = [w.player, ...w.regulars.values()].filter((p) => p?.smokeFrom);
    const p = smokers.length ? pick(smokers) : null;
    return p?.smokeFrom ? p.smokeFrom.getWorldPosition(new THREE.Vector3()) : null;
  });

  const dealer = Person.create({ ...t.dealer, extraColor: "#111" }, 1.68, STANDING).then((p) => {
    p.root.position.set(DEALER_STAND.x, 0, DEALER_STAND.z);
    p.play("stand_idle");
    group.add(p.root);
    w.dealer = p;
  });
  const regulars = t.regulars.map((r) => seatPerson(w, r.seat, r).then((p) => void w.regulars.set(r.seat, p)));
  await Promise.all([dealer, ...regulars, dressPlayer(w, costumeFor(t))]);
  for (const r of t.regulars) chips.setNpcStack(r.seat);
  return w;
}

async function dressPlayer(w: World, c: Costume) {
  const old = w.player;
  const p = await seatPerson(w, HUMAN, c);
  if (old) w.group.remove(old.root);
  w.player = p;
  applyView();
}

async function enterRoom(t: Theme) {
  theme = t;
  document.body.dataset.theme = t.id;
  ui.loading.classList.remove("done");
  const next = await buildWorld(t);
  if (world) scene.remove(world.group);
  world = next;
  scene.add(world.group);
  world.chips.setRack(table.bankroll);
  world.table.setDiscardHeight(table.seen.length);
  npcBets = null;
  critic = new Critic();
  ui.loading.classList.add("done");
  if (saved.sound && navigator.userActivation?.hasBeenActive) sfx.ambient(t.id);
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

type View = "shoulder" | "seat" | "overhead" | "door";
let view: View = "door";
resize();
const camTarget = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const camNow = { pos: new THREE.Vector3(2.2, 1.7, 3), look: new THREE.Vector3(0, 1, 0) };
const pointer = new THREE.Vector2();

function applyView() {
  const p = chairAt(HUMAN);
  switch (view) {
    case "shoulder":
      // High over the right shoulder: your rack, the circle and the dealer all in frame.
      // From just above your own head: the neighbours sit too close for a shoulder shot.
      camTarget.pos.set(p.x, 1.78, p.z - 0.02);
      camTarget.look.set(0, TABLE_Y + 0.1, BET.z - 0.7);
      break;
    case "seat":
      camTarget.pos.set(p.x, 1.3, p.z - 0.2);
      camTarget.look.set(0, TABLE_Y + 0.05, BET.z - 0.6);
      break;
    case "overhead":
      camTarget.pos.set(0, 2.5, BET.z + 0.7);
      camTarget.look.set(0, TABLE_Y, -0.1);
      break;
    case "door":
      // From across the felt, so the costume is what you see; the panel sits to the left.
      camTarget.pos.set(0.62, 1.3, p.z - 1.3);
      camTarget.look.set(0.36, 0.98, p.z);
      break;
  }
  // In the first-person seat, your own hat would fill the screen.
  // Seen from your own seat, your own hat would fill the screen; at the door, it is the point.
  // From the seat itself there is no body to see; from just above it, the
  // head (and hat) would fill the screen, so only the shoulders and arms stay.
  resize();
  if (world?.player) {
    world.player.root.visible = view !== "seat";
    world.player.hideHead(view === "shoulder");
  }
}

window.addEventListener("pointermove", (e) => {
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
});

// ---------------------------------------------------------------------------
// Labels over the felt: each hand's total, each regular's name
// ---------------------------------------------------------------------------

const labels = new Map<string, HTMLElement>();
function label(key: string): HTMLElement {
  let el = labels.get(key);
  if (!el) {
    el = document.createElement("span");
    el.className = "tag";
    ui.hands.append(el);
    labels.set(key, el);
  }
  return el;
}

function placeLabels() {
  const live = new Set<string>();
  const v = new THREE.Vector3();
  const put = (key: string, p: { x: number; y: number; z: number }, text: string, cls: string) => {
    live.add(key);
    const el = label(key);
    if (el.textContent !== text) el.textContent = text;
    el.className = `tag ${cls}`;
    v.set(p.x, p.y + 0.01, p.z).project(camera);
    const hidden = v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1;
    el.style.display = hidden ? "none" : "";
    el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * window.innerWidth}px, ${((1 - v.y) / 2) * window.innerHeight}px)`;
  };
  if (world && !ui.bar.hidden) {
    const inPlay = table.phase !== "betting" && table.spots.length > 0;
    if (inPlay) {
      table.spots.forEach((s, i) => {
        const { k, n } = table.placeOf(i);
        const who = s.seat === HUMAN ? "" : `${nick(regularAt(s.seat))} · `;
        const active = table.phase === "player" && i === table.active;
        put(`h${i}`, handLabel(s.seat, k, n), `${who}${s.result ? `${spell(s.cards)} · ${s.result}` : spell(s.cards)}`,
          `${s.seat === HUMAN ? "you" : "npc"}${active ? " active" : ""}${s.result ? " " + s.result : ""}`);
      });
      const dc = table.dealerCards();
      if (dc.length) put("dealer", { ...dealerCard(0), z: dealerCard(0).z - 0.12 }, `Dealer ${table.holeShown ? spell(dc) : total(dc)}`, "dealer");
    } else {
      for (const r of theme.regulars) put(`n${r.seat}`, handLabel(r.seat, 0, 1), r.name, "npc name");
    }
  }
  for (const [key, el] of labels) if (!live.has(key)) {
    el.remove();
    labels.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

/** Now and then someone at the table fidgets: a breath, a look round, a thought. */
let nextFidget = 4;
function fidget(dt: number) {
  nextFidget -= dt;
  if (nextFidget > 0 || !world) return;
  nextFidget = 3 + Math.random() * 6;
  const people = [...world.regulars.values()];
  const p = people[Math.floor(Math.random() * people.length)];
  if (p && !p.busy) void p.gesture(pick(["sit_breathe", "sit_waiting", "sit_thoughtful"]), "sit_idle");
}

/** For the console: hold the camera wherever it was put. */
const debug = { freezeCamera: false };
const timer = new THREE.Timer();
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (reduceMotion) setSpeed(0.35);

renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.1);
  tick(time);
  if (world) {
    world.dealer?.update(dt);
    world.player?.update(dt);
    for (const p of world.regulars.values()) p.update(dt);
    fidget(dt);
    world.room.smoke.update(dt);
    world.room.flicker(time / 1000);
  }
  // Ease toward the chosen view, with a little sway from the pointer.
  const sway = reduceMotion ? 0 : 0.05;
  const k = 1 - Math.exp(-dt * 3);
  const wantPos = camTarget.pos.clone().add(new THREE.Vector3(pointer.x * sway, pointer.y * sway * 0.5, 0));
  camNow.pos.lerp(wantPos, k);
  camNow.look.lerp(camTarget.look, k);
  if (!debug.freezeCamera) {
    camera.position.copy(camNow.pos);
    camera.lookAt(camNow.look);
  }
  grain.uniforms.time.value = (time / 1000) % 100;
  composer.render();
  placeLabels();
});

// ---------------------------------------------------------------------------
// The door
// ---------------------------------------------------------------------------

function renderDoor() {
  for (const b of document.querySelectorAll<HTMLButtonElement>(".room")) b.setAttribute("aria-checked", String(b.dataset.room === theme.id));
  $("tagline").textContent = theme.tagline;
  const list = $("costumes");
  list.replaceChildren(
    ...theme.costumes.map((c) => {
      const b = document.createElement("button");
      b.className = "costume";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(c.id === costumeFor(theme).id));
      b.innerHTML = `<strong></strong><small></small>`;
      b.querySelector("strong")!.textContent = c.name;
      b.querySelector("small")!.textContent = c.blurb;
      b.onclick = async () => {
        saved.costume[theme.id] = c.id;
        save();
        renderDoor();
        if (world) await dressPlayer(world, c);
      };
      return b;
    }),
  );
}

for (const b of document.querySelectorAll<HTMLButtonElement>(".room")) {
  b.onclick = async () => {
    const t = THEMES[b.dataset.room as Theme["id"]];
    if (t.id === theme.id) return;
    saved.theme = t.id;
    save();
    theme = t;
    renderDoor();
    await enterRoom(t);
  };
}

$("sit").onclick = () => {
  if (saved.sound) sfx.ambient(theme.id);
  ui.door.hidden = true;
  ui.bar.hidden = false;
  ui.actions.hidden = false;
  view = "shoulder";
  applyView();
  say(theme.lines.welcome, 4200);
  void world?.dealer?.gesture("stand_wave", "stand_idle");
  void regularsBet();
  refresh();
};

function leave() {
  if (busy || table.phase === "player" || table.phase === "insurance") return;
  ui.door.hidden = false;
  ui.bar.hidden = true;
  ui.actions.hidden = true;
  ui.ledger.hidden = true;
  ui.tray.hidden = true;
  view = "door";
  applyView();
  renderDoor();
}
$("leave").onclick = leave;

// ---------------------------------------------------------------------------
// Pricing, off the main thread
// ---------------------------------------------------------------------------

const worker = new PricerWorker();
let priceId = 0;
let pricing: Promise<ActionEvs> | null = null;
const waiting = new Map<number, (e: ActionEvs) => void>();
worker.onmessage = (e: MessageEvent<{ id: number; evs: ActionEvs }>) => {
  waiting.get(e.data.id)?.(e.data.evs);
  waiting.delete(e.data.id);
};

function requestPrice(): Promise<ActionEvs> {
  const id = ++priceId;
  const req: PriceRequest = { id, ...table.priceRequest() };
  const p = new Promise<ActionEvs>((resolve) => waiting.set(id, resolve));
  worker.postMessage(req);
  return p;
}

// ---------------------------------------------------------------------------
// The round
// ---------------------------------------------------------------------------

let busy = false;
let handCards: CardMesh[][] = [];
let dealerCards: CardMesh[] = [];
let holeCard: CardMesh | null = null;
let lastBet: number[] = saved.lastBet;
let handNo = saved.stats.hands;
/** The regulars' stakes for the coming round, once they have put them down. */
let npcBets: Record<number, number> | null = null;
let npcBetting: Promise<void> = Promise.resolve();
/** Your chip clicks, in order, so quick clicks are never dropped. */
let chipQueue: Promise<unknown> = Promise.resolve();
/** What your clicks have committed so far, ahead of the animation. */
let pendingBet = 0;

function refresh() {
  const w = world;
  ui.bankroll.value = money(table.phase === "betting" || table.phase === "settled" ? table.bankroll - pendingBet : table.bankroll);
  ui.shoe.value = `${table.decksLeft.toFixed(1)} decks${table.cutReached ? " · cut card out" : ""}`;
  ui.cost.value = money(table.stats.cost);
  ui.bet.value = `Bet ${money(pendingBet)}`;

  const phase = table.phase;
  const betting = phase === "betting" || phase === "settled";
  ui.betRow.hidden = !betting;
  ui.playRow.hidden = phase !== "player" || !table.isHuman();
  ui.insRow.hidden = phase !== "insurance";
  w?.table.setBetGlow(betting && !busy && pendingBet === 0);

  const myTurn = phase === "player" && table.isHuman() && !busy;
  for (const b of ui.actions.querySelectorAll<HTMLButtonElement>("button[data-act]")) {
    const act = b.dataset.act!;
    let ok = !busy;
    if (act === "deal") ok &&= pendingBet > 0;
    if (act === "clear") ok &&= pendingBet > 0;
    if (act === "rebet") ok &&= pendingBet === 0 && lastBet.reduce((a, v) => a + v, 0) <= table.bankroll;
    if (["hit", "stand", "double", "split", "surrender"].includes(act)) ok = myTurn && table.options()[act as Action];
    b.disabled = !ok;
  }
  ui.trayList.textContent = table.seen.map((c) => (c[0] === "T" ? "10" : c[0])).join(" ") || "(fresh shoe)";
}

function showOdds(evs: ActionEvs | null) {
  const best = evs ? (Object.entries(evs).sort((a, b) => b[1]! - a[1]!)[0]?.[0] as Action) : null;
  for (const b of ui.playRow.querySelectorAll<HTMLButtonElement>("button[data-act]")) {
    const act = b.dataset.act as Action;
    const ev = evs?.[act];
    b.querySelector(".ev")!.textContent = saved.odds && ev !== undefined ? `${ev >= 0 ? "+" : ""}${ev.toFixed(3)}` : "";
    b.classList.toggle("best", saved.odds && act === best);
  }
}

function ledger(html: string) {
  const li = document.createElement("li");
  li.innerHTML = html;
  ui.ledgerList.prepend(li);
  while (ui.ledgerList.children.length > 80) ui.ledgerList.lastElementChild!.remove();
}

const NAMES: Record<string, string> = {
  hit: "Hit", stand: "Stand", double: "Double", split: "Split", surrender: "Surrender",
  insurance: "Insure", "no-insurance": "No insurance",
};

function ledgerCoach(c: Coach, what: string) {
  const rows = Object.entries(c.evs)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<tr class="${k === c.action ? "you" : ""}"><td>${NAMES[k] ?? k}</td><td>${v >= 0 ? "+" : ""}${v.toFixed(4)}</td><td>${k === c.best ? "best" : k === c.action ? "← you" : ""}</td></tr>`)
    .join("");
  const verdict = Math.abs(c.cost) < 1e-9 ? `<span class="ok">Best play.</span>` : `<span class="bad">Cost ${money(c.cost)}</span> against ${NAMES[c.best]}.`;
  ledger(`<strong>${what}</strong> — ${NAMES[c.action]}. ${verdict}<table>${rows}</table>`);
}

/** Positions of every hand's stack, in table order. */
const betBases = () =>
  table.spots.map((s, i) => {
    const { k, n } = table.placeOf(i);
    return betSpot(s.seat, k, n);
  });

// ---- The regulars --------------------------------------------------------------

function regularsBet(): Promise<void> {
  if (npcBets || !world) return npcBetting;
  const w = world;
  const tc = table.count().trueCount;
  const bets: Record<number, number> = {};
  for (const r of theme.regulars) bets[r.seat] = npcBet(r.style, tc, Math.random);
  npcBets = bets;
  npcBetting = Promise.all(
    theme.regulars.map((r, i) => wait(150 + i * 180 + Math.random() * 200).then(() => w.chips.npcBet(r.seat, bets[r.seat])).then(() => sfx.chip())),
  ).then(() => undefined);
  return npcBetting;
}

function quip(seat: number, kind: "win" | "lose" | "bj") {
  const r = regularAt(seat);
  if (r) say(`${r.name}: “${pick(r.quips[kind])}”`, 2600);
}

/** Play the regulars' hands until it is your turn or the round is over. */
async function playRegulars() {
  while (table.phase === "player" && !table.isHuman()) {
    const spot = table.spots[table.active];
    const r = regularAt(spot.seat);
    await wait(450 + Math.random() * 450);
    const o = table.options();
    const a = npcAction(r?.style ?? "book", spot.cards.map(valueOf), valueOf(table.up!), { double: o.double, split: o.split, surrender: o.surrender }, Math.random);
    await handSignal(spot.seat, a, table.active);
    const { events } = table.act(a);
    if (a !== "hit" && a !== "stand") say(`${r?.name ?? "Seat " + spot.seat} ${a === "double" ? "doubles down" : a === "split" ? "splits" : "surrenders"}.`, 1600);
    await run(events);
  }
}

// ---- Hand signals and the critic ---------------------------------------------

const personAt = (seat: number) => (seat === HUMAN ? world?.player : world?.regulars.get(seat)) ?? null;

/** The signal a player makes for `action` on the hand at `spot`. */
async function handSignal(seat: number, action: Signal, spot = -1) {
  const p = personAt(seat);
  if (!p) return;
  const { k, n } = spot >= 0 ? table.placeOf(spot) : { k: 0, n: 1 };
  const pose = ({ hit: "tap", stand: "flat", double: "point", split: "vee", surrender: "point", slam: "fist", "wave-off": "flat" } as const)[action];
  await p.signal(signalPath(action, seat, k, n), action === "hit" || action === "stand" ? 1000 : 1300, pose);
}

let critic = new Critic();
const criticSeat = () => theme.regulars.find((r) => r.critic);

function scold(line: ReturnType<Critic["judge"]>) {
  const r = criticSeat();
  if (!line || !r) return;
  say(`${r.name}: 「${line.zh}」 ${line.en}`, 4200);
  if (line.heat === 2) {
    void handSignal(r.seat, "slam").then(() => sfx.chip(2));
  } else if (line.heat === 1) void handSignal(r.seat, "wave-off");
}

/** How the critic says your hand, in both languages. */
function handWords(cards: readonly string[]) {
  const v = cards.map((c) => valueOf(c as Parameters<typeof valueOf>[0]));
  const [hard, ace] = handState(v);
  const t = bestTotal(hard, ace);
  const soft = isSoft(hard, ace);
  const pair = v.length === 2 && v[0] === v[1];
  return {
    zh: handZh(v, t, soft),
    en: pair ? `Pair of ${v[0] === 1 ? "aces" : `${v[0]}s`}` : soft ? `Soft ${t}` : String(t),
  };
}

// ---- Animating the engine's events ----------------------------------------

async function run(events: TableEvent[]) {
  const w = world!;
  for (const e of events) {
    switch (e.type) {
      case "shuffle":
        say(theme.lines.shuffle);
        sfx.shuffle();
        w.table.setDiscardHeight(0);
        await wait(900);
        break;
      case "card": {
        sfx.card();
        {
          // The dealer's hand follows the card out of the shoe.
          const to = e.to === "player" ? playerCard(e.seat, table.placeOf(e.spot).k, table.placeOf(e.spot).n, 0) : dealerCard(dealerCards.length);
          const from = new THREE.Vector3(0.45, TABLE_Y + 0.08, SHOE.z + 0.1);
          const dest = new THREE.Vector3(to.x, TABLE_Y + 0.04, to.z);
          void w.dealer?.signal((t) => from.clone().lerp(dest, Math.min(1, t * 1.6)), 520, "flat");
        }
        if (e.to === "player") {
          handCards[e.spot] ??= [];
          const c = handCards[e.spot].length;
          const { k, n } = table.placeOf(e.spot);
          const doubled = table.spots[e.spot]?.doubled && c === 2;
          const yaw = seatYaw(e.seat) + (doubled ? Math.PI / 2 : (Math.random() - 0.5) * 0.08);
          const card = await w.cards.deal(e.card, playerCard(e.seat, k, n, c), false, yaw, e.seat === HUMAN ? 420 : 330);
          handCards[e.spot].push(card);
        } else {
          const c = dealerCards.length;
          const card = await w.cards.deal(e.card, dealerCard(c), !!e.faceDown, (Math.random() - 0.5) * 0.05, 380);
          dealerCards.push(card);
          if (e.faceDown) holeCard = card;
        }
        refresh();
        await wait(80);
        break;
      }
      case "split": {
        const moved = handCards[e.from].pop()!;
        handCards.splice(e.to, 0, [moved]);
        await Promise.all(
          handCards.flatMap((cs, i) => {
            const s = table.spots[i];
            const { k, n } = table.placeOf(i);
            return cs.map((c, j) => w.cards.move(c, playerCard(s.seat, k, n, j)));
          }),
        );
        await w.chips.split(e.from, e.to, betBases());
        sfx.chip(3);
        break;
      }
      case "double":
        await w.chips.double(e.spot);
        sfx.chip(3);
        break;
      case "insurance":
        await w.chips.insure(e.seat, e.amount);
        sfx.chip(2);
        break;
      case "peek":
        if (holeCard) {
          // The dealer lifts the corner of the hole card and looks.
          const m = holeCard.mesh;
          const x0 = m.rotation.x;
          await animate(500, (t) => (m.rotation.x = x0 - Math.sin(Math.PI * t) * 0.35));
        }
        if (!e.natural) say(theme.id === "saloon" ? "No blackjack. Play on." : "Nothing. Go ahead.", 1800);
        break;
      case "reveal":
        if (holeCard) {
          sfx.card();
          await w.cards.flip(holeCard);
        }
        refresh();
        await wait(250);
        break;
      case "active":
        refresh();
        break;
      case "settle":
        await settle(e);
        break;
    }
  }
}

async function settle(e: Extract<TableEvent, { type: "settle" }>) {
  const w = world!;
  refresh();
  const mine = e.spots.filter((s) => s.seat === HUMAN);
  const r = mine.map((s) => s.result);
  const line = r.includes("blackjack")
    ? pick(theme.lines.blackjack)
    : e.net > 0
      ? pick(theme.lines.win)
      : e.net < 0
        ? r.every((x) => x === "bust") ? pick(theme.lines.bust) : pick(theme.lines.lose)
        : pick(theme.lines.push);
  say(`${line} ${e.net ? money(e.net, true) : ""}`.trim(), 3000);
  await wait(500);
  sfx.chip(4);
  await w.chips.settle(e.spots, e.insurance, table.bankroll);
  // The critic blames you first; otherwise one of the regulars talks about their own hand.
  const cr = criticSeat();
  const blame = cr ? critic.settle(e.spots.some((s) => s.seat === cr.seat && (s.result === "lost" || s.result === "bust"))) : null;
  const loud = e.spots.filter((s) => s.seat !== HUMAN && (s.result === "blackjack" || Math.abs(s.net) >= 50));
  // The regulars who lost shrug it off.
  for (const sp of e.spots) {
    if (sp.seat !== HUMAN && (sp.result === "lost" || sp.result === "bust") && Math.random() < 0.6) {
      void w.regulars.get(sp.seat)?.gesture("sit_shrug", "sit_idle");
    }
  }
  if (blame) scold(blame);
  else if (loud.length) {
    const s = pick(loud);
    quip(s.seat, s.result === "blackjack" ? "bj" : s.net > 0 ? "win" : "lose");
  }
  await wait(700);
  await w.cards.sweep(w.table.discardBase);
  w.table.setDiscardHeight(table.seen.length);
  handCards = [];
  dealerCards = [];
  holeCard = null;
  ledger(`Hand ${handNo}: ${r.join(", ")} — <strong>${money(e.net, true)}</strong>`);

  if (table.bankroll < 1) {
    table.bankroll += 1000;
    saved.credit++;
    say(theme.lines.broke, 5000);
    w.chips.setRack(table.bankroll);
  }
  table.phase = "betting";
  save();
  npcBets = null;
  void regularsBet();
}

// ---- Your input -----------------------------------------------------------------

async function guarded(f: () => Promise<void>) {
  if (busy) return;
  busy = true;
  refresh();
  try {
    await f();
  } finally {
    busy = false;
    refresh();
  }
}

const canBet = () => !busy && (table.phase === "betting" || table.phase === "settled") && !ui.bar.hidden;

/** Queue a chip move; `amount` is what it adds to (or takes from) your bet. */
function queueChip(amount: number, f: () => Promise<boolean | void>) {
  pendingBet += amount;
  refresh();
  chipQueue = chipQueue.then(async () => {
    const ok = await f();
    if (ok === false) pendingBet -= amount;
    sfx.chip();
    refresh();
  });
}

function betChip(value: number) {
  if (!canBet() || !world || pendingBet + value > table.bankroll) return;
  const w = world;
  queueChip(value, () => w.chips.bet(value));
}

async function deal() {
  const w = world;
  if (!w || !canBet() || pendingBet <= 0) return;
  await guarded(async () => {
    await chipQueue;
    await regularsBet();
    await npcBetting;
    const bet = w.chips.betTotal(HUMAN);
    if (!table.canDeal(bet)) return;
    // The count when the chip went down, answered afterwards (as readme-casino does).
    const before = table.count();
    lastBet = w.chips.pending.get(HUMAN)!.chips.map((c) => c.userData.value as number);
    saved.lastBet = lastBet;
    handNo++;
    const bets = { ...npcBets!, [HUMAN]: bet };
    const events = table.deal(bets);
    w.chips.commit(table.spots.map((s) => s.seat));
    pendingBet = 0;
    npcBets = null;
    ledger(
      `<strong>Hand ${handNo}</strong> for ${money(bet)}. When that chip went down the true count was ${before.trueCount >= 0 ? "+" : ""}${before.trueCount.toFixed(1)}, a shoe worth about ${(before.edge * 100).toFixed(2)}% a unit — so the bet was worth ${money(before.edge * bet, true)} before a card came out.`,
    );
    await run(events);
    await turn();
  });
}

/** Whatever comes next: the regulars, then you, or the insurance question. */
async function turn() {
  await playRegulars();
  if (table.phase === "player" && table.isHuman()) {
    pricing = requestPrice();
    showOdds(null);
    void pricing.then((evs) => {
      if (table.phase === "player" && table.isHuman()) showOdds(evs);
    });
  } else if (table.phase === "insurance") {
    const ev = table.insuranceEv() * 0.5;
    const mine = table.spotsOf(HUMAN)[0];
    $("ins-q").textContent = natural(mine.cards) ? "Dealer shows an ace. Even money?" : "Dealer shows an ace. Insurance?";
    const [yes, no] = ui.insRow.querySelectorAll<HTMLButtonElement>("button");
    yes.querySelector(".ev")!.textContent = saved.odds ? `${ev >= 0 ? "+" : ""}${ev.toFixed(3)}` : "";
    no.querySelector(".ev")!.textContent = saved.odds ? "+0.000" : "";
    yes.classList.toggle("best", saved.odds && ev > 0);
    no.classList.toggle("best", saved.odds && ev <= 0);
  }
}

async function act(action: Action) {
  if (table.phase !== "player" || !table.isHuman() || !table.options()[action]) return;
  await guarded(async () => {
    const evs = await (pricing ?? requestPrice());
    pricing = null;
    const spot = table.spots[table.active];
    const up = table.up!;
    const what = `${spell(spot.cards)} v ${up[0] === "T" ? "10" : up[0]}`;
    const o = table.options();
    const book = basic(spot.cards.map(valueOf), valueOf(up), { double: o.double, split: o.split, surrender: o.surrender });
    const words = handWords(spot.cards);
    showOdds(null);
    await handSignal(HUMAN, action, table.active);
    const { events, coach } = table.act(action, evs);
    if (coach) ledgerCoach(coach, what);
    if (criticSeat()) scold(critic.judge(action, book, words, valueOf(up) === 1 ? "A" : String(valueOf(up))));
    await run(events);
    await turn();
  });
}

async function insurance(take: boolean) {
  if (table.phase !== "insurance") return;
  await guarded(async () => {
    const tc = table.count().trueCount;
    const others: Record<number, boolean> = {};
    for (const r of theme.regulars) others[r.seat] = npcInsurance(r.style, tc);
    const { events, coach } = table.decideInsurance(take, others);
    ledgerCoach(coach, "Insurance");
    if (criticSeat()) scold(critic.insurance(take));
    await run(events);
    await turn();
  });
}

for (const b of ui.actions.querySelectorAll<HTMLButtonElement>("button[data-act]")) {
  b.onclick = () => {
    const a = b.dataset.act!;
    if (a === "deal") void deal();
    else if (a === "clear") {
      if (canBet() && world) {
        const w = world;
        const amount = pendingBet;
        queueChip(-amount, () => w.chips.clearBet());
      }
    } else if (a === "rebet") for (const v of lastBet) betChip(v);
    else if (a === "ins-yes") void insurance(true);
    else if (a === "ins-no") void insurance(false);
    else void act(a as Action);
  };
}

// ---- Chips under the pointer -----------------------------------------------

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TABLE_Y + 0.03));
let press: { x: number; y: number; value?: number; bet?: boolean } | null = null;
let dragging: THREE.Mesh | null = null;

function hitChip(e: PointerEvent) {
  ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return world ? (ray.intersectObjects(world.chips.pickable(), false)[0]?.object as THREE.Mesh | undefined) : undefined;
}

canvas.addEventListener("pointerdown", (e) => {
  if (!canBet()) return;
  const m = hitChip(e);
  if (!m) return;
  press = { x: e.clientX, y: e.clientY, value: m.userData.rack as number | undefined, bet: m.userData.bet !== undefined };
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!press) {
    canvas.style.cursor = canBet() && hitChip(e) ? "pointer" : "default";
    return;
  }
  if (!dragging && press.value !== undefined && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
    if (pendingBet + press.value <= table.bankroll) {
      dragging = world!.chips.take(press.value);
      if (dragging) sfx.chip();
    }
  }
  if (dragging) {
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (p) dragging.position.lerp(p, 0.6);
    world!.table.setBetGlow(!!p && Math.hypot(p.x - BET.x, p.z - BET.z) < BET.r * 1.8);
  }
});

canvas.addEventListener("pointerup", (e) => {
  const p = press;
  press = null;
  if (!p || !world) return;
  const w = world;
  if (dragging) {
    const m = dragging;
    dragging = null;
    const inCircle = Math.hypot(m.position.x - BET.x, m.position.z - BET.z) < BET.r * 1.8;
    const v = m.userData.value as number;
    if (inCircle) queueChip(v, () => w.chips.toBet(m));
    else queueChip(0, () => w.chips.returnToRack(m));
    return;
  }
  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) return;
  if (p.value !== undefined) betChip(p.value);
  else if (p.bet) unbetTop();
});

function unbetTop() {
  if (!canBet() || !world) return;
  const w = world;
  const top = w.chips.pending.get(HUMAN)?.chips.at(-1);
  if (!top) return;
  queueChip(-(top.userData.value as number), () => w.chips.unbet());
}

canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  unbetTop();
});

// ---- Keys and toggles --------------------------------------------------------

const toggle = (btn: HTMLElement, on: boolean) => btn.setAttribute("aria-pressed", String(on));

$("view").onclick = () => {
  const order: View[] = ["shoulder", "seat", "overhead"];
  view = order[(order.indexOf(view) + 1) % order.length];
  applyView();
};
$("odds").onclick = () => {
  saved.odds = !saved.odds;
  toggle($("odds"), saved.odds);
  save();
  void pricing?.then((evs) => table.phase === "player" && table.isHuman() && showOdds(evs));
  if (table.phase === "insurance") void turn();
};
$("ledger-btn").onclick = () => {
  ui.ledger.hidden = !ui.ledger.hidden;
  ui.tray.hidden = true;
};
$("tray").onclick = () => {
  ui.tray.hidden = !ui.tray.hidden;
  ui.ledger.hidden = true;
};
$("sound").onclick = () => {
  saved.sound = !saved.sound;
  toggle($("sound"), saved.sound);
  sfx.setMuted(!saved.sound);
  if (saved.sound) sfx.ambient(theme.id);
  save();
};
toggle($("odds"), saved.odds);
toggle($("sound"), saved.sound);
sfx.setMuted(!saved.sound);

window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || ui.bar.hidden) return;
  const k = e.key.toLowerCase();
  const map: Record<string, () => void> = {
    h: () => void act("hit"),
    s: () => void act("stand"),
    d: () => void act("double"),
    p: () => void act("split"),
    r: () => void act("surrender"),
    y: () => void insurance(true),
    n: () => void insurance(false),
    " ": () => void deal(),
    backspace: unbetTop,
    v: () => $("view").click(),
    o: () => $("odds").click(),
    l: () => $("ledger-btn").click(),
    t: () => $("tray").click(),
    m: () => $("sound").click(),
    escape: leave,
  };
  const chipKeys: Record<string, number> = { "1": DENOMS[0], "2": DENOMS[1], "3": DENOMS[2], "4": DENOMS[3], "5": DENOMS[4] };
  if (map[k]) {
    e.preventDefault();
    map[k]();
  } else if (chipKeys[k] !== undefined) betChip(chipKeys[k]);
});

// A reload mid-hand returns the stake (snapshot() does that); save on the way out.
window.addEventListener("beforeunload", save);

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------

renderDoor();
applyView();
enterRoom(theme).catch((err) => {
  ui.loading.textContent = `Could not set the table: ${err instanceof Error ? err.message : String(err)}`;
});

// For the console and for tests.
Object.assign(window, { __sf: { table, camera, scene, get world() { return world; }, THREE, handSignal, debug } });
