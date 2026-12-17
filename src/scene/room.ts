/**
 * The room around the table: walls, floor, the lamp over the felt, a bar, and
 * the smoke. Three dressings from one builder; nothing here is downloaded
 * except the revolver on the saloon's bar.
 */

import * as THREE from "three";
import { loadModel } from "./characters";
import { TABLE_Y } from "./layout";
import { brickTexture, carpetTexture, plankTexture, wallpaperTexture } from "./textures";
import type { Theme } from "./themes";

const W = 11;
const D = 10;
const H = 3.6;

function lathe(profile: [number, number][], segs = 24) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

function bottle(color: string, h = 0.3): THREE.Mesh {
  const geo = lathe([[0, 0], [0.04, 0], [0.042, 0.02], [0.042, h * 0.6], [0.03, h * 0.72], [0.014, h * 0.8], [0.014, h], [0, h]]);
  geo.scale(h / 0.3, 1, h / 0.3);
  return new THREE.Mesh(
    geo,
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, transmission: 0.6, thickness: 0.02, transparent: true, opacity: 0.85 }),
  );
}

function sign(text: string, sub: string, w: number, h: number, bg: string, ink: string, font: string): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, c.width - 28, c.height - 28);
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${c.height * 0.28}px ${font}`;
  ctx.fillText(text, c.width / 2, c.height * 0.4, c.width - 60);
  ctx.font = `500 ${c.height * 0.12}px ${font}`;
  ctx.fillText(sub, c.width / 2, c.height * 0.72, c.width - 60);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }));
}

/** Smoke: soft sprites drifting up and spreading under the lamp. */
export class Smoke {
  points: THREE.Points;
  private vel: Float32Array;
  private life: Float32Array;
  private sources: (() => THREE.Vector3 | null)[] = [];
  constructor(count: number, color: string) {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: tex, color, size: 0.5, transparent: true, opacity: 0.09, depthWrite: false, sizeAttenuation: true }),
    );
    this.points.frustumCulled = false;
    for (let i = 0; i < count; i++) this.respawn(i, true);
  }

  addSource(f: () => THREE.Vector3 | null) {
    this.sources.push(f);
  }

  private respawn(i: number, scatter = false) {
    const pos = this.points.geometry.attributes.position.array as Float32Array;
    const src = this.sources.length && Math.random() < 0.35 ? this.sources[Math.floor(Math.random() * this.sources.length)]() : null;
    if (src) {
      pos.set([src.x, src.y, src.z], i * 3);
      this.vel.set([(Math.random() - 0.5) * 0.02, 0.06 + Math.random() * 0.04, (Math.random() - 0.5) * 0.02], i * 3);
    } else {
      pos.set([(Math.random() - 0.5) * 6, scatter ? 1 + Math.random() * 2.2 : 1 + Math.random() * 0.5, (Math.random() - 0.5) * 5], i * 3);
      this.vel.set([(Math.random() - 0.5) * 0.03, 0.01 + Math.random() * 0.02, (Math.random() - 0.5) * 0.03], i * 3);
    }
    this.life[i] = scatter ? Math.random() * 30 : 20 + Math.random() * 20;
  }

  update(dt: number) {
    const pos = this.points.geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < this.life.length; i++) {
      this.life[i] -= dt;
      for (let k = 0; k < 3; k++) pos[i * 3 + k] += this.vel[i * 3 + k] * dt;
      // Curl a little, as smoke does.
      this.vel[i * 3] += Math.sin(pos[i * 3 + 1] * 3 + i) * 0.0008;
      if (this.life[i] <= 0 || pos[i * 3 + 1] > H - 0.2) this.respawn(i);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

export interface Room {
  group: THREE.Group;
  lamp: THREE.SpotLight;
  smoke: Smoke;
  flicker(t: number): void;
}

export function buildRoom(theme: Theme): Room {
  const group = new THREE.Group();
  const saloon = theme.id === "saloon";
  const city = theme.id === "city";

  // ---- Floor, walls, ceiling ---------------------------------------------
  const floorTex = theme.floorKind === "carpet" ? carpetTexture(theme.floor[0], theme.floor[1]) : plankTexture(theme.floor[0], theme.floor[1], 8);
  floorTex.repeat.set(theme.floorKind === "carpet" ? 12 : 4, theme.floorKind === "carpet" ? 12 : 4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTex, roughness: theme.floorKind === "carpet" ? 1 : 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const wallTex =
    theme.wall === "planks" ? plankTexture(theme.wallColors[0], theme.wallColors[1], 10)
    : theme.wall === "brick" ? brickTexture(theme.wallColors[0], theme.wallColors[1])
    : wallpaperTexture(theme.wallColors[0], theme.wallColors[1]);
  wallTex.repeat.set(4, 1.4);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9 });
  const walls: [number, number, number, number][] = [
    [0, -D / 2, 0, W],
    [0, D / 2, Math.PI, W],
    [-W / 2, 0, Math.PI / 2, D],
    [W / 2, 0, -Math.PI / 2, D],
  ];
  for (const [x, z, ry, w] of walls) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallMat);
    m.position.set(x, H / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    group.add(m);
  }
  // Wainscot / dado rail.
  const dado = city
    ? new THREE.MeshStandardMaterial({ color: "#b8913f", metalness: 0.9, roughness: 0.3 })
    : new THREE.MeshStandardMaterial({ color: saloon ? "#3a2412" : "#1a1210", roughness: 0.6 });
  for (const [x, z, ry, w] of walls) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, city ? 0.06 : 1.0, 0.04), dado);
    m.position.set(x, city ? 1.0 : 0.5, z);
    m.rotation.y = ry;
    m.translateZ(0.02);
    group.add(m);
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: "#151010", roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  group.add(ceiling);
  if (city) {
    // A coffered ceiling with a grid of downlights.
    const glow = new THREE.MeshStandardMaterial({ color: "#fff3dc", emissive: "#fff3dc", emissiveIntensity: 2.5 });
    const disc = new THREE.CircleGeometry(0.09, 20);
    for (let x = -W / 2 + 0.9; x < W / 2; x += 1.4)
      for (let z = -D / 2 + 0.9; z < D / 2; z += 1.4) {
        if (Math.hypot(x, z) < 1.4) continue;
        const d = new THREE.Mesh(disc, glow);
        d.rotation.x = Math.PI / 2;
        d.position.set(x, H - 0.01, z);
        group.add(d);
      }
    const coffer = new THREE.MeshStandardMaterial({ color: "#2a2018", roughness: 0.7 });
    for (let x = -W / 2 + 0.2; x < W / 2; x += 1.4) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, D), coffer);
      b.position.set(x, H - 0.08, 0);
      group.add(b);
    }
  } else {
    const beamMat = new THREE.MeshStandardMaterial({ color: saloon ? "#2b1a0e" : "#120c0a", roughness: 0.8 });
    for (let x = -W / 2 + 1; x < W / 2; x += 1.8) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, D), beamMat);
      beam.position.set(x, H - 0.11, 0);
      group.add(beam);
    }
  }

  // ---- The lamp over the table ------------------------------------------
  const lampY = 2.05;
  const lampGroup = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: "#b08d4a", metalness: 0.9, roughness: 0.35 });
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, H - lampY, 6), brass);
  chain.position.y = (H - lampY) / 2;
  lampGroup.add(chain);
  if (saloon) {
    const fount = new THREE.Mesh(lathe([[0, 0], [0.12, 0.02], [0.14, 0.08], [0.06, 0.12], [0, 0.12]]), brass);
    fount.position.y = -0.12;
    lampGroup.add(fount);
    const chimney = new THREE.Mesh(
      lathe([[0.05, 0], [0.07, 0.05], [0.04, 0.12], [0.035, 0.22]]),
      new THREE.MeshPhysicalMaterial({ color: "#fff1d6", transparent: true, opacity: 0.35, roughness: 0.05, side: THREE.DoubleSide }),
    );
    chimney.position.y = -0.02;
    lampGroup.add(chimney);
    const shade = new THREE.Mesh(lathe([[0.06, 0.2], [0.32, 0.04], [0.34, 0.02]]), new THREE.MeshStandardMaterial({ color: "#e8dcc0", roughness: 0.6, side: THREE.DoubleSide }));
    shade.position.y = -0.05;
    lampGroup.add(shade);
  } else if (city) {
    // A crystal chandelier: brass rings hung with drops.
    const crystal = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.02, transmission: 0.8, thickness: 0.02, ior: 1.9, transparent: true, opacity: 0.9, emissive: "#fff3dc", emissiveIntensity: 0.25 });
    const drop = new THREE.OctahedronGeometry(0.022, 0);
    drop.scale(1, 1.8, 1);
    for (const [r, y, n] of [[0.42, -0.02, 28], [0.3, 0.1, 20], [0.17, 0.22, 12]] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 48), brass);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      lampGroup.add(ring);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        for (let k = 0; k < 2; k++) {
          const d = new THREE.Mesh(drop, crystal);
          d.position.set(Math.cos(a) * r, y - 0.05 - k * 0.055, Math.sin(a) * r);
          lampGroup.add(d);
        }
      }
    }
  } else {
    const shade = new THREE.Mesh(
      lathe([[0.05, 0.22], [0.12, 0.2], [0.42, 0.0], [0.44, -0.02]]),
      new THREE.MeshStandardMaterial({ color: "#1d4a2c", roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide }),
    );
    lampGroup.add(shade);
  }
  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 16, 12),
    new THREE.MeshStandardMaterial({ color: theme.lamp, emissive: theme.lamp, emissiveIntensity: 6 }),
  );
  bulb.position.y = 0.04;
  lampGroup.add(bulb);
  lampGroup.position.set(0, lampY, 0.05);
  group.add(lampGroup);

  const lamp = new THREE.SpotLight(theme.lamp, theme.lampIntensity, 6, Math.PI / 3.2, 0.55, 1.6);
  lamp.position.set(0, lampY, 0.05);
  lamp.target.position.set(0, TABLE_Y, 0.08);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0002;
  lamp.shadow.normalBias = 0.01;
  lamp.shadow.radius = 4;
  group.add(lamp, lamp.target);

  // Light thrown back up off the felt onto the dealer's face.
  const bounce = new THREE.SpotLight(theme.felt, 2.2, 2.2, Math.PI / 5, 0.8, 1.5);
  bounce.color.lerp(new THREE.Color(theme.lamp), 0.6);
  bounce.position.set(0, TABLE_Y + 0.05, -0.1);
  bounce.target.position.set(0, 1.55, -0.85);
  group.add(bounce, bounce.target);

  // A little light that is not the lamp, so the room is not black.
  const fill = new THREE.HemisphereLight(theme.ambient, "#1a0f08", theme.ambientIntensity);
  group.add(fill);
  const back = new THREE.PointLight(saloon ? "#ff9b4a" : city ? "#ffd8a0" : "#6f86ff", saloon ? 6 : city ? 8 : 4, 8, 1.6);
  back.position.set(-3, 2.4, -3.4);
  group.add(back);

  // ---- The bar along the back wall ---------------------------------------
  const barWood = new THREE.MeshPhysicalMaterial({ color: saloon ? "#5a3318" : city ? "#1a1412" : "#2a1812", roughness: 0.45, clearcoat: 0.7 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 0.6), barWood);
  counter.position.set(-2.2, 0.55, -D / 2 + 1.5);
  counter.castShadow = counter.receiveShadow = true;
  group.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.05, 0.7), barWood);
  top.position.set(-2.2, 1.12, -D / 2 + 1.5);
  group.add(top);
  // Shelves and bottles against the wall, a mirror behind them.
  const mirror = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 1.2),
    new THREE.MeshStandardMaterial({ color: "#8a8f96", metalness: 1, roughness: 0.12 }),
  );
  mirror.position.set(-2.2, 2.05, -D / 2 + 0.02);
  group.add(mirror);
  const bottleColors = saloon ? ["#7a4a12", "#4e6b2a", "#8b5a1a", "#3a2a1a", "#a0702a"] : ["#2f5f3a", "#8a6a2a", "#c9c9c0", "#5a2030", "#3a4f7a"];
  for (const y of [1.55, 2.05]) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.03, 0.25), barWood);
    shelf.position.set(-2.2, y, -D / 2 + 0.14);
    group.add(shelf);
    for (let i = 0; i < 16; i++) {
      const b = bottle(bottleColors[(i * 7 + Math.round(y * 10)) % bottleColors.length], 0.22 + ((i * 13) % 5) * 0.025);
      b.position.set(-3.85 + i * 0.22, y + 0.015, -D / 2 + 0.14);
      group.add(b);
    }
  }
  // Stools.
  for (let i = 0; i < 5; i++) {
    const stool = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 20), barWood);
    seat.position.y = 0.75;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.75, 10), brass);
    post.position.y = 0.375;
    stool.add(seat, post);
    stool.position.set(-3.8 + i * 0.8, 0, -D / 2 + 2.15);
    stool.traverse((o) => (o.castShadow = true));
    group.add(stool);
  }
  // A revolver left on the bar (Quaternius, CC0).
  if (saloon) loadModel("revolver").then((src) => {
    const gun = src.clone();
    const box = new THREE.Box3().setFromObject(gun);
    const size = box.getSize(new THREE.Vector3());
    gun.scale.multiplyScalar(0.26 / Math.max(size.x, size.y, size.z));
    gun.rotation.set(Math.PI / 2, 0, 0.6);
    gun.position.set(-1.2, 1.155, -D / 2 + 1.45);
    gun.traverse((o) => (o.castShadow = true));
    group.add(gun);
  }).catch(() => {});

  // ---- Theme pieces --------------------------------------------------------
  if (saloon) {
    // Wanted posters.
    const posters: [string, string, number][] = [["WANTED", "DEAD OR ALIVE · $500", -1.2], ["WANTED", "FOR CARD SHARPING", 0.1]];
    for (const [t, s, x] of posters) {
      const p = sign(t, s, 0.5, 0.7, "#e6d3a3", "#3a2412", "'Rockwell','Georgia',serif");
      p.position.set(x + 2.6, 1.7, -D / 2 + 0.03);
      p.rotation.z = (Math.random() - 0.5) * 0.08;
      group.add(p);
    }
    // An upright piano on the left wall.
    const piano = new THREE.Group();
    const pb = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 0.6), new THREE.MeshPhysicalMaterial({ color: "#2a160b", roughness: 0.3, clearcoat: 1 }));
    pb.position.y = 0.65;
    const keys = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.04, 0.2), new THREE.MeshStandardMaterial({ color: "#efe8d8" }));
    keys.position.set(0, 0.75, 0.38);
    piano.add(pb, keys);
    piano.rotation.y = Math.PI / 2;
    piano.position.set(-W / 2 + 0.4, 0, 1.2);
    piano.traverse((o) => (o.castShadow = true));
    group.add(piano);
    // Swinging doors on the right wall, daylight behind them.
    const doorLight = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshBasicMaterial({ color: "#ffe2a8" }));
    doorLight.position.set(W / 2 - 0.01, 1.2, -1.5);
    doorLight.rotation.y = -Math.PI / 2;
    group.add(doorLight);
    for (const s of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.66), barWood);
      door.position.set(W / 2 - 0.08, 1.15, -1.5 + s * 0.35);
      group.add(door);
    }
    const sun = new THREE.PointLight("#ffd08a", 5, 5, 1.5);
    sun.position.set(W / 2 - 0.4, 1.4, -1.5);
    group.add(sun);
  } else if (city) {
    // The casino floor behind: slot machines in banks, gold pillars, a big screen.
    const screenTex = (hue: number) => {
      const c = document.createElement("canvas");
      c.width = 64;
      c.height = 96;
      const ctx = c.getContext("2d")!;
      const g = ctx.createLinearGradient(0, 0, 0, 96);
      g.addColorStop(0, `hsl(${hue},90%,55%)`);
      g.addColorStop(1, `hsl(${(hue + 40) % 360},90%,30%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 96);
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < 3; i++) ctx.fillRect(6 + i * 19, 40, 14, 22);
      ctx.fillStyle = "#ffd75a";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("777", 32, 20);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const cabinet = new THREE.MeshStandardMaterial({ color: "#1c1c22", metalness: 0.6, roughness: 0.35 });
    const bank = (x0: number, z: number, ry: number, n: number, parent: THREE.Object3D = group) => {
      for (let i = 0; i < n; i++) {
        const m = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.5, 0.6), cabinet);
        body.position.y = 0.75;
        const tex = screenTex((i * 47 + Math.round(x0 * 31)) % 360);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 1.4 }));
        screen.position.set(0, 1.1, 0.301);
        const topper = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.5), new THREE.MeshStandardMaterial({ color: "#ffcf5a", emissive: "#ffb020", emissiveIntensity: 1.2 }));
        topper.position.y = 1.6;
        m.add(body, screen, topper);
        m.position.set(x0 + i * 0.66, 0, z);
        m.rotation.y = ry;
        parent.add(m);
      }
    };
    bank(0.9, -D / 2 + 0.4, 0, 6);
    // A row along the left wall, facing in.
    const left = new THREE.Group();
    bank(-1.6, 0, 0, 5, left);
    left.rotation.y = Math.PI / 2;
    left.position.set(-W / 2 + 0.45, 0, 0);
    group.add(left);
    const gold = new THREE.MeshStandardMaterial({ color: "#c9a24a", metalness: 1, roughness: 0.25 });
    for (const [x, z] of [[-3.4, -2.6], [3.4, -2.6], [-3.4, 2.8], [3.4, 2.8]]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, H, 24), gold);
      pillar.position.set(x, H / 2, z);
      pillar.castShadow = true;
      group.add(pillar);
    }
    const led = sign("HANEUL CITY", "CASINO · 24 HOURS", 2.4, 0.7, "#0b0d18", "#ffd36a", "'Avenir Next','Helvetica Neue',sans-serif");
    const lm = led.material as THREE.MeshStandardMaterial;
    lm.emissive = new THREE.Color("#ffd36a");
    lm.emissiveMap = lm.map;
    lm.emissiveIntensity = 1.3;
    led.position.set(W / 2 - 0.03, 2.5, -0.8);
    led.rotation.y = -Math.PI / 2;
    group.add(led);
    const warm = new THREE.PointLight("#ffd36a", 3, 4, 1.8);
    warm.position.set(W / 2 - 0.8, 2.3, -0.8);
    group.add(warm);
  } else {
    // Neon-ish sign and a gramophone.
    const neon = sign("MEMBERS ONLY", "knock twice", 1.4, 0.45, "#130b0d", "#ff5a7a", "'Futura','Avenir Next',sans-serif");
    (neon.material as THREE.MeshStandardMaterial).emissive = new THREE.Color("#ff5a7a");
    (neon.material as THREE.MeshStandardMaterial).emissiveMap = (neon.material as THREE.MeshStandardMaterial).map;
    (neon.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6;
    neon.position.set(2.6, 2.2, -D / 2 + 0.03);
    group.add(neon);
    const pink = new THREE.PointLight("#ff4f74", 3, 3, 1.8);
    pink.position.set(2.6, 2.1, -D / 2 + 0.6);
    group.add(pink);
    const gram = new THREE.Group();
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 0.5), barWood);
    cabinet.position.y = 0.4;
    const horn = new THREE.Mesh(lathe([[0.02, 0], [0.04, 0.2], [0.1, 0.38], [0.26, 0.5]], 32), new THREE.MeshStandardMaterial({ color: "#b08d4a", metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide }));
    horn.position.set(0.05, 0.85, -0.05);
    horn.rotation.z = -0.8;
    const record = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.01, 32), new THREE.MeshStandardMaterial({ color: "#111", roughness: 0.3 }));
    record.position.y = 0.81;
    gram.add(cabinet, horn, record);
    gram.position.set(W / 2 - 0.6, 0, -2.6);
    gram.traverse((o) => (o.castShadow = true));
    group.add(gram);
    // Booths along the right wall.
    for (const z of [0.2, 2.2]) {
      const booth = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 1.5), new THREE.MeshStandardMaterial({ color: "#4a1018", roughness: 0.7 }));
      booth.position.set(W / 2 - 0.35, 0.6, z);
      booth.castShadow = true;
      group.add(booth);
    }
  }

  // The resort is not smoke-free, but its air handlers are better than a saloon's.
  const smoke = new Smoke(saloon ? 160 : city ? 70 : 240, saloon ? "#e8d5b8" : city ? "#e8e2d8" : "#c8c8d8");
  group.add(smoke.points);

  let base = theme.lampIntensity;
  const flicker = (t: number) => {
    // Oil flickers; a bulb hums steady with a rare dip.
    lamp.intensity = city ? base : saloon ? base * (0.93 + 0.05 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 17.1)) : base * (Math.sin(t * 0.5) > 0.995 ? 0.7 : 1);
  };

  return { group, lamp, smoke, flicker };
}
