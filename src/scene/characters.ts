/**
 * People: Microsoft Rocketbox avatars (MIT, see CREDITS.md), photographed
 * faces and a full Biped rig down to the finger joints, with hats and props
 * made here and parented to their bones so they move with the animation.
 *
 * Nothing about a model's size or proportions is hard-coded: after loading, the
 * skinned vertices are measured in the bind pose to find the top and width of
 * the head and the front of the chest, and everything is placed from those.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Extra, HatKind } from "./themes";

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const cache = new Map<string, Promise<THREE.Group & { animations: THREE.AnimationClip[] }>>();

/** Rocketbox avatars live in public/people (scripts/fetch-people.mjs); props in public/models. */
const isPerson = (name: string) => /^(Business|Male|Female)_/.test(name);

export function loadModel(name: string): Promise<THREE.Group & { animations: THREE.AnimationClip[] }> {
  let p = cache.get(name);
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}${isPerson(name) ? "people" : "models"}/${name}.glb`).then((g) => {
      const scene = g.scene as THREE.Group & { animations: THREE.AnimationClip[] };
      scene.animations = g.animations;
      return scene;
    });
    cache.set(name, p);
  }
  return p;
}

const clips = new Map<string, Promise<THREE.AnimationClip>>();

/** One of the Rocketbox clips; every avatar shares the Biped skeleton, so any clip fits any body. */
export function loadClip(name: string): Promise<THREE.AnimationClip> {
  let p = clips.get(name);
  if (!p) {
    p = loader.loadAsync(`${import.meta.env.BASE_URL}people/${name}.glb`).then((g) => {
      const clip = g.animations[0];
      clip.name = name;
      return clip;
    });
    clips.set(name, p);
  }
  return p;
}

/** Bone names in the Rocketbox (3ds Max Biped) rig, as three.js spells them. */
const BIP = {
  hips: "Bip01_Pelvis",
  chest: "Bip01_Spine2",
  neck: "Bip01_Neck",
  head: "Bip01_Head",
  nose: "Bip01_MNose",
  upper: "Bip01_R_UpperArm",
  lower: "Bip01_R_Forearm",
  hand: "Bip01_R_Hand",
};

/** Finger curl per signal: thumb, index, middle, ring, little (0 straight .. 1 closed), and spread. */
export type HandPose = "rest" | "flat" | "point" | "tap" | "vee" | "fist";
const POSES: Record<HandPose, { curl: [number, number, number, number, number]; spread: number }> = {
  rest: { curl: [0.2, 0.25, 0.3, 0.35, 0.4], spread: 0 },
  flat: { curl: [0.05, 0, 0, 0, 0], spread: 0.1 },
  point: { curl: [0.7, 0, 0.95, 0.95, 0.95], spread: 0 },
  tap: { curl: [0.6, 0, 0.05, 0.9, 0.9], spread: -0.05 },
  vee: { curl: [0.7, 0, 0, 0.95, 0.95], spread: 0.45 },
  fist: { curl: [0.8, 1, 1, 1, 1], spread: 0 },
};

// --------------------------------------------------------------------------
// Measuring
// --------------------------------------------------------------------------

interface Body {
  height: number;
  head: { top: number; bottom: number; cx: number; cz: number; width: number; front: number };
  /** Front of the torso (max z) at a given height. */
  frontAt(y: number): number;
  neckY: number;
  chestY: number;
}

function measure(model: THREE.Object3D, headBone: THREE.Object3D, neckBone: THREE.Object3D | undefined): Body {
  model.updateMatrixWorld(true);
  const pts: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  model.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    const pos = m.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 6000));
    for (let i = 0; i < pos.count; i += step) {
      if (m.isSkinnedMesh) m.getVertexPosition(i, v);
      else v.fromBufferAttribute(pos, i);
      pts.push(v.clone().applyMatrix4(m.matrixWorld));
    }
  });
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const headPos = headBone.getWorldPosition(new THREE.Vector3());
  const neckY = neckBone ? neckBone.getWorldPosition(new THREE.Vector3()).y : headPos.y - 0.05;
  // The head is everything above the neck joint.
  const headCut = Math.min(neckY, headPos.y) + 0.01;
  let hx0 = Infinity, hx1 = -Infinity, hz0 = Infinity, hz1 = -Infinity, hy0 = Infinity;
  for (const p of pts) {
    if (p.y < headCut) continue;
    hx0 = Math.min(hx0, p.x);
    hx1 = Math.max(hx1, p.x);
    hz0 = Math.min(hz0, p.z);
    hz1 = Math.max(hz1, p.z);
    hy0 = Math.min(hy0, p.y);
  }
  const frontAt = (y: number) => {
    let z = -Infinity;
    for (const p of pts) if (Math.abs(p.y - y) < 0.03 && Math.abs(p.x) < 0.12) z = Math.max(z, p.z);
    return Number.isFinite(z) ? z : 0.1;
  };
  return {
    height: maxY - minY,
    head: { top: maxY, bottom: hy0, cx: (hx0 + hx1) / 2, cz: (hz0 + hz1) / 2, width: hx1 - hx0, front: hz1 },
    frontAt,
    neckY,
    chestY: neckY - (maxY - minY) * 0.12,
  };
}

// --------------------------------------------------------------------------
// Hats, in head widths: a hat of scale 1 fits a head one unit wide.
// --------------------------------------------------------------------------

const mat = (color: string, rough = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

function lathe(profile: [number, number][], segs = 40): THREE.LatheGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

/** A brim: a thick ring from r0 to r1, bent by `bend(x, z, k)` where k is 0 at r0 and 1 at r1. */
function brim(r0: number, r1: number, thick: number, bend: (x: number, z: number, k: number) => number) {
  const g = lathe([[r0, -thick / 2], [r1, -thick / 4], [r1 + thick / 2, 0], [r1, thick / 4], [r0, thick / 2]], 64);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    const k = Math.max(0, (r - r0) / (r1 - r0));
    p.setY(i, p.getY(i) + bend(x / r1, z / r1, k));
  }
  g.computeVertexNormals();
  return g;
}

function crown(profile: [number, number][], dent: number, pinch: number) {
  const g = lathe(profile, 48);
  const p = g.attributes.position;
  const top = Math.max(...profile.map(([, y]) => y));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = Math.max(0, (y - top * 0.55) / (top * 0.45));
    // A crease down the middle of the top, front to back.
    const crease = dent * k * Math.max(0, 1 - Math.abs(x) / 0.22);
    // Pinched in at the front, as a hand pinches it.
    const pin = z > 0 ? 1 - pinch * k * (z / 0.55) : 1;
    p.setXYZ(i, x * pin, y - crease, z);
  }
  g.computeVertexNormals();
  return g;
}

export function makeHat(kind: HatKind, color: string, band: string): THREE.Group | null {
  const g = new THREE.Group();
  // Both sides: a hat seen from above shows the inside of its brim and crown.
  const felt = mat(color, 0.9, { side: THREE.DoubleSide });
  const ribbon = mat(band, 0.6, { side: THREE.DoubleSide });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.y = y;
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  switch (kind) {
    case "cowboy":
      add(crown([[0.0, 0.62], [0.28, 0.6], [0.46, 0.54], [0.53, 0.3], [0.56, 0.0]], 0.12, 0.28), felt);
      add(new THREE.CylinderGeometry(0.565, 0.57, 0.1, 48, 1, true), ribbon, 0.06);
      // Brim rolled up at the sides, dipping at the front and back.
      add(brim(0.54, 1.05, 0.03, (x, z, k) => k * k * (0.3 * x * x - 0.06 * z * z)), felt);
      break;
    case "gambler":
      add(lathe([[0.0, 0.44], [0.5, 0.44], [0.52, 0.42], [0.55, 0.0]]), felt);
      add(new THREE.CylinderGeometry(0.555, 0.56, 0.12, 48, 1, true), ribbon, 0.07);
      add(brim(0.54, 1.0, 0.025, () => 0), felt);
      break;
    case "fedora":
      add(crown([[0.0, 0.5], [0.3, 0.52], [0.47, 0.46], [0.52, 0.2], [0.54, 0.0]], 0.13, 0.3), felt);
      add(new THREE.CylinderGeometry(0.545, 0.55, 0.12, 48, 1, true), ribbon, 0.07);
      // Snap brim: down at the front, up at the back.
      add(brim(0.53, 0.86, 0.025, (x, z, k) => k * (-0.1 * Math.max(z, 0) ** 2 * 3 + 0.08 * Math.max(-z, 0) + 0.04 * x * x)), felt);
      break;
    case "bowler": {
      const dome = add(new THREE.SphereGeometry(0.55, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), felt);
      dome.scale.y = 0.9;
      add(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 40, 1, true), ribbon, 0.03);
      add(brim(0.54, 0.72, 0.03, (x, _z, k) => k * k * 0.12 * (0.4 + x * x)), felt);
      break;
    }
    case "newsboy": {
      const puff = add(new THREE.SphereGeometry(0.62, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), felt);
      puff.scale.set(1, 0.42, 1.05);
      puff.position.z = -0.04;
      add(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 40, 1, true), ribbon, 0.03);
      const visor = add(new THREE.CylinderGeometry(0.62, 0.62, 0.03, 32, 1, false, -Math.PI / 2.6, Math.PI / 1.3), felt, 0.0);
      visor.scale.set(1, 1, 1);
      visor.rotation.x = 0.25;
      visor.position.set(0, -0.01, 0.12);
      // Only the front half sticks out from under the crown.
      break;
    }
    case "visor": {
      const shade = add(
        new THREE.CylinderGeometry(0.58, 0.86, 0.22, 40, 1, true, -Math.PI * 0.42, Math.PI * 0.84),
        new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity: 0.75, roughness: 0.2, transmission: 0.3, side: THREE.DoubleSide }),
        0.0,
      );
      shade.rotation.x = 0.1;
      add(new THREE.TorusGeometry(0.54, 0.025, 8, 48), ribbon, 0.08).rotation.x = Math.PI / 2;
      break;
    }
    case "cap": {
      const crownMesh = add(new THREE.SphereGeometry(0.56, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), felt);
      crownMesh.scale.set(1, 0.62, 1.04);
      add(new THREE.SphereGeometry(0.06, 12, 8), ribbon, 0.34);
      // The bill: a flat, slightly curved half-disc out the front.
      const bill = add(new THREE.CylinderGeometry(0.5, 0.5, 0.025, 32, 1, false, -Math.PI / 2, Math.PI), ribbon);
      bill.scale.set(1, 1, 0.9);
      bill.position.set(0, 0.02, 0.36);
      bill.rotation.x = 0.12;
      break;
    }
    default:
      return null;
  }
  return g;
}

// --------------------------------------------------------------------------
// Smaller things
// --------------------------------------------------------------------------

function star(color: string): THREE.Mesh {
  const s = new THREE.Shape();
  for (let i = 0; i < 12; i++) {
    const r = i % 2 ? 0.45 : 1;
    const a = (i / 12) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    i ? s.lineTo(x, y) : s.moveTo(x, y);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.15, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
  geo.center();
  const m = new THREE.Mesh(geo, mat(color, 0.25, { metalness: 0.9 }));
  return m;
}

export interface Cigar {
  tip: THREE.Object3D;
}

// --------------------------------------------------------------------------
// A dressed, animated person
// --------------------------------------------------------------------------

export interface Dress {
  body: string;
  hat: HatKind;
  hatColor: string;
  bandColor: string;
  extras: Extra[];
  extraColor?: string;
}

export class Person {
  root = new THREE.Group();
  mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current?: THREE.AnimationAction;
  /** Where a cigar's smoke comes from, if there is one. */
  smokeFrom: THREE.Object3D | null = null;
  head: THREE.Object3D | null = null;
  /** Meshes above the neck, hidden in the first-person camera. */
  headParts: THREE.Object3D[] = [];

  /** The hips, for putting a seated person on a chair. */
  hips: THREE.Object3D | null = null;

  static async create(dress: Dress, height: number, clipNames: string[]): Promise<Person> {
    const p = new Person();
    await p.build(dress, height, clipNames);
    return p;
  }

  private async build(dress: Dress, height: number, clipNames: string[]) {
    const [src, ...clipList] = await Promise.all([loadModel(dress.body), ...clipNames.map(loadClip)]);
    const model = clone(src) as THREE.Group;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false; // skinned bounds do not follow the animation
      const fix = (mm: THREE.Material) => {
        const c = (mm as THREE.MeshStandardMaterial).clone();
        if (c.transparent || c.alphaTest > 0 || /opacity/i.test(c.name)) {
          // Hair cards and lashes: soft edges, drawn after the head and tested against it.
          c.transparent = true;
          c.alphaTest = 0.05;
          c.side = THREE.DoubleSide;
          c.depthWrite = false;
        }
        c.metalness = 0;
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(fix) : fix(m.material);
    });

    this.root.add(model);
    model.updateMatrixWorld(true);
    const bone = (name: string) => model.getObjectByName(name) ?? undefined;
    // Face +z, whatever way the export left the body: the nose says which way is front.
    {
      const h = bone(BIP.head)!.getWorldPosition(new THREE.Vector3());
      const n = bone(BIP.nose)?.getWorldPosition(new THREE.Vector3());
      if (n) model.rotation.y -= Math.atan2(n.x - h.x, n.z - h.z);
      model.updateMatrixWorld(true);
    }

    // Stand it at the requested height, feet on y = 0.
    const box = new THREE.Box3().setFromObject(model, true);
    const s = height / (box.max.y - box.min.y);
    model.scale.multiplyScalar(s);
    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model, true);
    model.position.y -= box2.min.y;
    model.position.x -= (box2.min.x + box2.max.x) / 2;
    model.updateMatrixWorld(true);

    const head = bone(BIP.head)!;
    const neck = bone(BIP.neck);
    const chest = bone(BIP.chest) ?? neck ?? head;
    this.head = head;
    this.hips = bone(BIP.hips) ?? null;
    const b = measure(model, head, neck);
    const w = b.head.width;
    const hh = b.head.top - b.head.bottom;

    const at = (parent: THREE.Object3D, obj: THREE.Object3D, x: number, y: number, z: number) => {
      obj.position.set(x, y, z);
      this.root.add(obj);
      obj.updateMatrixWorld(true);
      parent.attach(obj);
      return obj;
    };

    const hat = makeHat(dress.hat, dress.hatColor, dress.bandColor);
    if (hat) {
      hat.scale.setScalar(w * 0.92);
      const y = dress.hat === "visor" ? b.head.top - hh * 0.3 : b.head.top - hh * (dress.hat === "newsboy" ? 0.18 : 0.26);
      hat.rotation.x = dress.hat === "visor" ? 0.18 : -0.06;
      at(head, hat, b.head.cx, y, b.head.cz - (dress.hat === "visor" ? 0 : w * 0.02));
      this.headParts.push(hat);
    }

    // The face, from its own bones: the eyes and the lips.
    const wp = (n: string) => bone(n)?.getWorldPosition(new THREE.Vector3());
    const eyeL = wp("Bip01_LEye");
    const eyeR = wp("Bip01_REye");
    const eyes = eyeL && eyeR ? eyeL.clone().add(eyeR).multiplyScalar(0.5) : new THREE.Vector3(b.head.cx, b.head.bottom + hh * 0.52, b.head.front - w * 0.1);
    const eyeGap = eyeL && eyeR ? eyeL.distanceTo(eyeR) : w * 0.34;
    const lipU = wp("Bip01_MUpperLip");
    const lipB = wp("Bip01_MBottomLip");
    const mouth = lipU && lipB ? lipU.clone().add(lipB).multiplyScalar(0.5) : new THREE.Vector3(b.head.cx, b.head.bottom + hh * 0.2, b.head.front - w * 0.05);

    const ex = dress.extraColor ?? "#a31d1d";
    for (const e of dress.extras) {
      switch (e) {
        case "bandana": {
          const g = new THREE.Group();
          const ring = new THREE.Mesh(new THREE.TorusGeometry(w * 0.32, w * 0.07, 8, 24), mat(ex));
          ring.rotation.x = Math.PI / 2 - 0.25;
          g.add(ring);
          const flap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.2, w * 0.32, 3), mat(ex));
          flap.rotation.set(Math.PI + 0.25, 0, 0);
          flap.scale.z = 0.3;
          flap.position.set(0, -w * 0.12, w * 0.3);
          g.add(flap);
          at(neck ?? head, g, 0, b.neckY - w * 0.02, b.frontAt(b.neckY) - w * 0.3);
          break;
        }
        case "star": {
          const st = star(ex);
          st.scale.setScalar(w * 0.11);
          at(chest, st, w * 0.28, b.chestY, b.frontAt(b.chestY) + 0.004);
          break;
        }
        case "cigar": {
          const g = new THREE.Group();
          const body = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.035, w * 0.04, w * 0.42, 10), mat("#5a3a22", 0.9));
          body.rotation.x = Math.PI / 2;
          body.position.z = w * 0.2;
          g.add(body);
          const tip = new THREE.Mesh(
            new THREE.CylinderGeometry(w * 0.036, w * 0.036, w * 0.04, 10),
            new THREE.MeshStandardMaterial({ color: "#ff6a1a", emissive: "#ff4a00", emissiveIntensity: 3 }),
          );
          tip.rotation.x = Math.PI / 2;
          tip.position.z = w * 0.42;
          g.add(tip);
          g.rotation.set(0.25, 0.35, 0);
          at(head, g, mouth.x + eyeGap * 0.35, mouth.y, mouth.z + eyeGap * 0.1);
          this.smokeFrom = tip;
          this.headParts.push(g);
          break;
        }
        case "moustache": {
          const m = new THREE.Mesh(new THREE.TorusGeometry(w * 0.13, w * 0.04, 6, 16, Math.PI), mat(dress.extraColor ?? "#3a2418"));
          m.scale.y = 0.6;
          at(head, m, b.head.cx, b.head.bottom + hh * 0.3, b.head.front - w * 0.01);
          this.headParts.push(m);
          break;
        }
        case "stringtie": {
          const g = new THREE.Group();
          const bow = new THREE.Mesh(new THREE.TorusGeometry(w * 0.05, w * 0.018, 6, 12), mat("#111", 0.5));
          bow.scale.set(1.6, 1, 1);
          g.add(bow);
          for (const sx of [-1, 1]) {
            const tail = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.012, w * 0.012, w * 0.35, 5), mat("#111", 0.5));
            tail.position.set(sx * w * 0.03, -w * 0.18, 0);
            tail.rotation.z = sx * 0.12;
            g.add(tail);
          }
          at(neck ?? chest, g, 0, b.neckY - w * 0.08, b.frontAt(b.neckY - w * 0.08) + 0.004);
          break;
        }
        case "shades": {
          const g = new THREE.Group();
          const glass = new THREE.MeshPhysicalMaterial({ color: "#0b0b0d", roughness: 0.05, metalness: 0.6, clearcoat: 1 });
          const e = eyeGap;
          for (const sx of [-1, 1]) {
            const lens = new THREE.Mesh(new THREE.CylinderGeometry(e * 0.4, e * 0.37, e * 0.06, 24), glass);
            lens.rotation.x = Math.PI / 2;
            lens.scale.set(1.2, 1, 0.85);
            lens.position.x = (sx * e) / 2;
            g.add(lens);
            const arm = new THREE.Mesh(new THREE.BoxGeometry(e * 0.05, e * 0.05, e * 1.6), mat("#111", 0.4));
            arm.position.set(sx * e * 1.0, e * 0.05, -e * 0.8);
            g.add(arm);
          }
          const bridge = new THREE.Mesh(new THREE.BoxGeometry(e * 0.3, e * 0.05, e * 0.05), mat("#111", 0.4));
          bridge.position.y = e * 0.08;
          g.add(bridge);
          at(head, g, eyes.x, eyes.y, eyes.z + e * 0.42);
          this.headParts.push(g);
          break;
        }
        case "pocketsquare": {
          const sq = new THREE.Mesh(new THREE.ConeGeometry(w * 0.07, w * 0.1, 3), mat(ex, 0.6));
          sq.rotation.x = Math.PI;
          sq.scale.z = 0.3;
          at(chest, sq, w * 0.3, b.chestY + w * 0.05, b.frontAt(b.chestY) + 0.003);
          break;
        }
      }
    }

    // The right arm and its fingers, for hand signals.
    const upper = bone(BIP.upper);
    const lower = bone(BIP.lower);
    const hand = bone(BIP.hand);
    if (upper && lower && hand) this.arm = { upper, lower, hand };
    for (let f = 0; f < 5; f++) {
      const segs = [`Bip01_R_Finger${f}`, `Bip01_R_Finger${f}1`, `Bip01_R_Finger${f}2`].map((n) => bone(n)).filter((b): b is THREE.Object3D => !!b);
      this.fingers.push(segs.map((b) => ({ bone: b, rest: b.quaternion.clone() })));
    }
    this.headScale = head.scale.clone();
    // Upper lids: they close by sliding down the head bone's x.
    for (const n of ["Bip01_LEyeBlinkTop", "Bip01_REyeBlinkTop"]) {
      const lid = bone(n);
      if (lid) this.lids.push({ bone: lid, rest: lid.position.clone() });
    }
    this.nextBlink = 1 + Math.random() * 4;

    // Animations: the clips are shared, so bind each to this skeleton.
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of clipList) this.actions.set(clip.name, this.mixer.clipAction(clip));
  }

  has(name: string) {
    return this.actions.has(name);
  }

  play(name: string, fade = 0.35, once = false): THREE.AnimationAction | undefined {
    const next = this.actions.get(name);
    if (!next) return;
    if (this.current === next && !once) return next;
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, fade, false);
    this.current = next;
    return next;
  }

  /** Whether a one-shot gesture or a hand signal is under way. */
  get busy() {
    return this.gesturing || !!this.signalling;
  }
  private gesturing = false;

  /** Play a one-shot gesture, then go back to `idle`. */
  async gesture(name: string, idle: string) {
    const a = this.play(name, 0.4, true);
    if (!a) return;
    this.gesturing = true;
    await new Promise<void>((resolve) => {
      const done = (e: { action: THREE.AnimationAction }) => {
        if (e.action !== a) return;
        this.mixer.removeEventListener("finished", done);
        resolve();
      };
      this.mixer.addEventListener("finished", done);
    });
    this.gesturing = false;
    this.play(idle, 0.5);
  }

  update(dt: number) {
    this.mixer?.update(dt);
    // Blink every few seconds, sometimes twice.
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blinkT = 0;
      this.nextBlink = Math.random() < 0.2 ? 0.35 : 2 + Math.random() * 4;
    }
    if (this.blinkT >= 0) this.blinkT += dt;
    const shut = this.blinkT >= 0 && this.blinkT < 0.16 ? Math.sin((this.blinkT / 0.16) * Math.PI) : 0;
    if (this.blinkT >= 0.16) this.blinkT = -1;
    for (const { bone, rest } of this.lids) bone.position.set(rest.x - 1.25 * shut, rest.y, rest.z);
    if (this.head && this.headScale) {
      if (this.headHidden) this.head.scale.setScalar(1e-4);
      else this.head.scale.copy(this.headScale);
    }
    const s = this.signalling;
    if (s && this.arm) {
      s.t = Math.min(1, s.t + (dt * 1000) / s.ms);
      // Reach in, do the signal, put the hand back.
      const w = smooth(0, 0.18, s.t) * (1 - smooth(0.82, 1, s.t));
      if (w > 0) {
        this.reach(s.path(s.t), w);
        this.pose(s.pose, w);
      }
      if (s.t >= 1) {
        this.signalling = null;
        s.done();
      }
    }
  }

  setHeadVisible(v: boolean) {
    for (const o of this.headParts) o.visible = v;
  }

  /** Shrink the head (and the hat on it) away: for a camera just above it. */
  hideHead(hidden: boolean) {
    this.headHidden = hidden;
  }

  /**
   * Make a hand signal: the right hand follows `path(t)` (world space, t from
   * 0 to 1) over `ms`, blended in and out over the animation underneath.
   */
  signal(path: (t: number) => THREE.Vector3, ms = 1100, pose: HandPose = "rest"): Promise<void> {
    this.signalling?.done();
    if (!this.arm) return Promise.resolve();
    return new Promise((done) => (this.signalling = { path, ms, t: 0, done, pose }));
  }

  /** Bend the right hand's fingers toward `pose`, by weight `w`, over the animation. */
  private pose(name: HandPose, w: number) {
    const p = POSES[name];
    const q = new THREE.Quaternion();
    this.fingers.forEach((segs, f) => {
      segs.forEach(({ bone, rest }, k) => {
        // Biped fingers bend about their local z; the thumb's first joint less.
        const bend = p.curl[f] * (f === 0 ? [0.5, 0.8, 0.8] : [1.3, 1.5, 1.0])[k];
        q.setFromAxisAngle(FINGER_BEND, -bend);
        const target = rest.clone().multiply(q);
        if (k === 0 && f > 0) target.multiply(new THREE.Quaternion().setFromAxisAngle(FINGER_SPREAD, (f - 2.5) * p.spread * 0.25));
        bone.quaternion.slerp(target, w);
      });
    });
  }

  private arm: { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D } | null = null;
  private fingers: { bone: THREE.Object3D; rest: THREE.Quaternion }[][] = [];
  private lids: { bone: THREE.Object3D; rest: THREE.Vector3 }[] = [];
  private nextBlink = 3;
  private blinkT = -1;
  private headScale: THREE.Vector3 | null = null;
  private headHidden = false;
  private signalling: { path: (t: number) => THREE.Vector3; ms: number; t: number; done: () => void; pose: HandPose } | null = null;

  /** Two-bone IK: shoulder and elbow turned so the palm lands on `target`. */
  private reach(target: THREE.Vector3, w: number) {
    const { upper, lower, hand } = this.arm!;
    this.root.updateMatrixWorld(true);
    const A = upper.getWorldPosition(new THREE.Vector3());
    const B = lower.getWorldPosition(new THREE.Vector3());
    const C = hand.getWorldPosition(new THREE.Vector3());
    const l1 = A.distanceTo(B);
    const l2 = B.distanceTo(C);
    const toT = target.clone().sub(A);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.995);
    const dir = toT.normalize();
    // The elbow drops and points out to the side, as a seated arm's does.
    const out = new THREE.Vector3(-1, 0, 0).transformDirection(this.root.matrixWorld);
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(out, 0.6);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const E = A.clone().addScaledVector(dir, a).addScaledVector(pole, h);
    turn(upper, B.clone().sub(A), E.clone().sub(A), w);
    upper.updateMatrixWorld(true);
    const B2 = lower.getWorldPosition(new THREE.Vector3());
    const C2 = hand.getWorldPosition(new THREE.Vector3());
    const T = A.clone().addScaledVector(dir, d);
    turn(lower, C2.sub(B2), T.sub(B2), w);
    lower.updateMatrixWorld(true);
  }
}

/** Local axes of a Biped finger joint: it bends about z and spreads about y. */
export const FINGER_BEND = new THREE.Vector3(0, 0, 1);
export const FINGER_SPREAD = new THREE.Vector3(0, 1, 0);

const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Rotate `bone` so the world vector `from` points along `to`, by weight `w`. */
function turn(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, w: number) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  const q = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
  const pq = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
  const local = pq.clone().invert().multiply(q).multiply(pq).multiply(bone.quaternion);
  bone.quaternion.slerp(local, w);
}
