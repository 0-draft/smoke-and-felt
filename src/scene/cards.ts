/**
 * Cards on the table. Each card is a thin box with six materials — edges,
 * the face on top, the back underneath — so face down is just a half turn
 * about its long axis. The dealing arc (a parabolic lift over a lerp, with a
 * little yaw overshoot) follows ronpicard/blackjack-royale's cardView (MIT).
 */

import * as THREE from "three";
import type { Card } from "../engine/game";
import { CARD_H, CARD_T, CARD_W, type P3 } from "./layout";
import { animate, ease } from "./tween";
import { cardBack, cardFace } from "./textures";
import type { Theme } from "./themes";

const geometry = new THREE.BoxGeometry(CARD_W, CARD_T, CARD_H);
// Rounded corners come from the textures' alpha; the box sides are too thin to matter.
const edgeMat = new THREE.MeshStandardMaterial({ color: "#f3efe4", roughness: 0.6 });

export class CardMesh {
  mesh: THREE.Mesh;
  faceDown: boolean;
  constructor(public card: Card, theme: Theme, faceDown: boolean) {
    const face = new THREE.MeshStandardMaterial({ map: cardFace(card), color: "#d9d4c8", roughness: 0.7, alphaTest: 0.5 });
    const back = new THREE.MeshStandardMaterial({ map: cardBack(theme), color: "#d9d4c8", roughness: 0.7, alphaTest: 0.5 });
    this.mesh = new THREE.Mesh(geometry, [edgeMat, edgeMat, face, back, edgeMat, edgeMat]);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.faceDown = faceDown;
    this.mesh.rotation.z = faceDown ? Math.PI : 0;
  }

  dispose() {
    const mats = this.mesh.material as THREE.Material[];
    mats[2].dispose();
    mats[3].dispose();
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const overshoot = (t: number) => ease.outCubic(t) + Math.sin(t * Math.PI) * 0.12 * (1 - t);

export class CardLayer {
  group = new THREE.Group();
  cards: CardMesh[] = [];
  constructor(private theme: Theme, private shoeMouth: THREE.Vector3) {}

  setTheme(theme: Theme) {
    this.theme = theme;
  }

  /** A card leaves the shoe and lands at `to`. */
  async deal(card: Card, to: P3, faceDown = false, yaw = 0, ms = 420): Promise<CardMesh> {
    const c = new CardMesh(card, this.theme, faceDown);
    const m = c.mesh;
    const from = this.shoeMouth;
    m.position.copy(from);
    m.rotation.y = 0.35;
    this.group.add(m);
    this.cards.push(c);
    const lift = 0.06;
    await animate(ms, (t) => {
      m.position.x = lerp(from.x, to.x, t);
      m.position.z = lerp(from.z, to.z, t);
      m.position.y = lerp(from.y, to.y, t) + lift * 4 * t * (1 - t);
      m.rotation.y = lerp(0.35, yaw, overshoot(t));
    }, ease.outCubic);
    return c;
  }

  async flip(c: CardMesh, ms = 380): Promise<void> {
    const m = c.mesh;
    const from = m.rotation.z;
    const to = from + Math.PI;
    const y0 = m.position.y;
    await animate(ms, (t) => {
      m.rotation.z = lerp(from, to, t);
      m.position.y = y0 + 0.035 * Math.sin(Math.PI * t);
    }, ease.inOutCubic);
    m.position.y = y0;
    c.faceDown = !c.faceDown;
  }

  async move(c: CardMesh, to: P3, ms = 300): Promise<void> {
    const m = c.mesh;
    const from = m.position.clone();
    await animate(ms, (t) => {
      m.position.set(lerp(from.x, to.x, t), lerp(from.y, to.y, t) + 0.02 * Math.sin(Math.PI * t), lerp(from.z, to.z, t));
    });
  }

  /** Sweep every card to the discard holder, the dealer's right. */
  async sweep(to: THREE.Vector3, ms = 520): Promise<void> {
    const all = [...this.cards];
    this.cards = [];
    await Promise.all(
      all.map((c, i) => {
        const m = c.mesh;
        const from = m.position.clone();
        const fromZ = m.rotation.z;
        const toZ = c.faceDown ? fromZ : fromZ + Math.PI; // land face down
        return animate(ms + i * 25, (t) => {
          m.position.set(lerp(from.x, to.x, t), lerp(from.y, to.y + 0.02, t) + 0.05 * Math.sin(Math.PI * t), lerp(from.z, to.z, t));
          m.rotation.z = lerp(fromZ, toZ, t);
          m.rotation.y = lerp(m.rotation.y, -0.35, t);
        }, ease.inOutCubic).then(() => {
          this.group.remove(m);
          c.dispose();
        });
      }),
    );
  }

  clear() {
    for (const c of this.cards) {
      this.group.remove(c.mesh);
      c.dispose();
    }
    this.cards = [];
  }
}
