/**
 * The table itself: felt, padded rail, wooden apron and pedestal, the shoe and
 * the discard holder. Built from geometry, no downloads.
 */

import * as THREE from "three";
import { BET, BET_R, DISCARD, FELT_R, FLAT_Z, RAIL_W, SEATS, SHOE, TABLE_Y, CARD_W, CARD_H, betSpot } from "./layout";
import { feltTexture } from "./textures";
import type { Theme } from "./themes";

/** The half-moon outline as (x, world z) points, right to left along the arc. */
function halfMoon(r: number, flatZ: number, segments = 64): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI; // 0..π: right to left along the arc
    pts.push(new THREE.Vector2(Math.cos(a) * r, flatZ + Math.sin(a) * r));
  }
  return pts;
}

/**
 * A Shape for an outline given in (x, world z). Shapes are drawn in (x, y) and
 * face +z; rotating -90° about x sends +z up and y to -z, so the outline goes
 * in as y = -z and keeps its counter-clockwise winding seen from above.
 */
function floorShape(points: THREE.Vector2[]): THREE.Shape {
  return new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.y)));
}

function onFloor<T extends THREE.BufferGeometry>(geo: T): T {
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export interface TableView {
  group: THREE.Group;
  feltMaterial: THREE.MeshPhysicalMaterial;
  /** Where card meshes leave the shoe. */
  shoeMouth: THREE.Vector3;
  /** Where discarded cards stack. */
  discardBase: THREE.Vector3;
  discardPile: THREE.Mesh;
  setDiscardHeight(cards: number): void;
  betCircle: THREE.Mesh;
  setBetGlow(on: boolean): void;
}

export function buildTable(theme: Theme): TableView {
  const group = new THREE.Group();

  // ---- Felt -------------------------------------------------------------
  const feltShape = floorShape(halfMoon(FELT_R, FLAT_Z));
  const feltGeo = onFloor(new THREE.ShapeGeometry(feltShape, 64));
  // UVs over the bounding box, dealer edge at v = 1 (canvas top).
  const pos = feltGeo.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + FELT_R) / (2 * FELT_R);
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - FLAT_Z) / FELT_R;
  }
  feltGeo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const feltMaterial = new THREE.MeshPhysicalMaterial({
    map: feltTexture(theme, FELT_R, Array.from({ length: SEATS }, (_, i) => ({ ...betSpot(i, 0, 1), r: BET_R })), FLAT_Z),
    roughness: 0.95,
    sheen: 0.5,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(theme.felt).multiplyScalar(1.6),
  });
  const felt = new THREE.Mesh(feltGeo, feltMaterial);
  felt.position.y = TABLE_Y;
  felt.receiveShadow = true;
  felt.name = "felt";
  group.add(felt);

  // ---- Padded rail along the arc -----------------------------------------
  const railCurve = new THREE.CatmullRomCurve3(
    halfMoon(FELT_R + RAIL_W * 0.45, FLAT_Z, 48).map((p) => new THREE.Vector3(p.x, 0, p.y)),
  );
  const railGeo = new THREE.TubeGeometry(railCurve, 96, RAIL_W * 0.5, 16, false);
  railGeo.scale(1, 0.62, 1);
  railGeo.translate(0, TABLE_Y + 0.025, 0);
  const railMat = new THREE.MeshPhysicalMaterial({
    color: theme.rail,
    roughness: 0.42,
    clearcoat: 0.6,
    clearcoatRoughness: 0.35,
  });
  const rail = new THREE.Mesh(railGeo, railMat);
  rail.castShadow = true;
  rail.receiveShadow = true;
  group.add(rail);
  // End caps on the rail.
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(RAIL_W * 0.5, 16, 12), railMat);
    cap.scale.y = 0.62;
    cap.position.set(sx * (FELT_R + RAIL_W * 0.45), TABLE_Y + 0.025, FLAT_Z);
    group.add(cap);
  }

  // ---- Wooden body under the felt ----------------------------------------
  const woodMat = new THREE.MeshPhysicalMaterial({
    color: theme.wood,
    roughness: 0.5,
    clearcoat: 0.8,
    clearcoatRoughness: 0.25,
  });
  const bodyShape = floorShape(halfMoon(FELT_R + RAIL_W * 0.9, FLAT_Z));
  const body = new THREE.Mesh(
    onFloor(new THREE.ExtrudeGeometry(bodyShape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 3, curveSegments: 64 })),
    woodMat,
  );
  body.position.y = TABLE_Y - 0.002 - 0.08; // extruded upward by depth + bevel
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Dealer side: a straight wooden edge.
  const edge = new THREE.Mesh(new THREE.BoxGeometry(2 * (FELT_R + RAIL_W), 0.06, 0.05), woodMat);
  edge.position.set(0, TABLE_Y - 0.02, FLAT_Z - 0.025);
  edge.castShadow = true;
  group.add(edge);

  // Pedestal legs.
  const legMat = woodMat;
  for (const [x, z] of [[-0.55, FLAT_Z + 0.25], [0.55, FLAT_Z + 0.25], [0, FLAT_Z + 0.75]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, TABLE_Y - 0.08, 16), legMat);
    leg.position.set(x, (TABLE_Y - 0.08) / 2, z);
    leg.castShadow = true;
    group.add(leg);
  }

  // ---- The shoe -----------------------------------------------------------
  const shoeMat = new THREE.MeshPhysicalMaterial({ color: theme.id === "saloon" ? "#3a2414" : "#151515", roughness: 0.35, clearcoat: 1 });
  const shoe = new THREE.Group();
  const shoeBody = new THREE.Mesh(new THREE.BoxGeometry(CARD_W * 1.35, 0.09, CARD_H * 1.9), shoeMat);
  shoeBody.position.y = 0.045;
  shoe.add(shoeBody);
  // The stack of cards inside, visible through the slanted top.
  const inside = new THREE.Mesh(
    new THREE.BoxGeometry(CARD_W * 1.1, 0.07, CARD_H * 1.5),
    new THREE.MeshStandardMaterial({ color: theme.cardBack, roughness: 0.7 }),
  );
  inside.position.set(0, 0.06, -0.01);
  inside.rotation.x = -0.35;
  shoe.add(inside);
  shoe.position.set(SHOE.x, TABLE_Y, SHOE.z);
  shoe.rotation.y = 0.35;
  shoe.traverse((o) => (o.castShadow = true));
  group.add(shoe);
  const shoeMouth = new THREE.Vector3(SHOE.x - 0.05, TABLE_Y + 0.06, SHOE.z + 0.06);

  // ---- Discard holder -----------------------------------------------------
  const holder = new THREE.Mesh(
    new THREE.BoxGeometry(CARD_W * 1.25, 0.08, CARD_H * 1.2),
    new THREE.MeshPhysicalMaterial({ color: "#d8e6f0", transparent: true, opacity: 0.28, roughness: 0.05, transmission: 0.6 }),
  );
  holder.position.set(DISCARD.x, TABLE_Y + 0.04, DISCARD.z);
  holder.rotation.y = -0.35;
  group.add(holder);
  const pile = new THREE.Mesh(
    new THREE.BoxGeometry(CARD_W, 1, CARD_H),
    new THREE.MeshStandardMaterial({ color: theme.cardBack, roughness: 0.7 }),
  );
  pile.rotation.y = -0.35;
  pile.visible = false;
  group.add(pile);
  const discardBase = new THREE.Vector3(DISCARD.x, TABLE_Y + 0.002, DISCARD.z);
  const setDiscardHeight = (cards: number) => {
    const h = Math.max(cards * 0.00025, 0.0001);
    pile.visible = cards > 0;
    pile.scale.y = h;
    pile.position.set(DISCARD.x, TABLE_Y + h / 2, DISCARD.z);
  };

  // ---- A glow ring for the betting circle when it wants chips ------------
  const betCircle = new THREE.Mesh(
    new THREE.RingGeometry(BET.r * 0.98, BET.r * 1.08, 64),
    new THREE.MeshBasicMaterial({ color: theme.feltPrint, transparent: true, opacity: 0, depthWrite: false }),
  );
  betCircle.rotation.x = -Math.PI / 2;
  betCircle.position.set(BET.x, TABLE_Y + 0.0006, BET.z);
  betCircle.name = "bet-circle";
  group.add(betCircle);
  let glow = false;
  const setBetGlow = (on: boolean) => {
    glow = on;
  };
  betCircle.onBeforeRender = () => {
    const m = betCircle.material as THREE.MeshBasicMaterial;
    m.opacity = glow ? 0.35 + 0.25 * Math.sin(performance.now() / 300) : 0;
  };

  return { group, feltMaterial, shoeMouth, discardBase, discardPile: pile, setDiscardHeight, betCircle, setBetGlow };
}
