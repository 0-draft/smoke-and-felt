#!/usr/bin/env node
/**
 * Fetches the CC0 models from Poly Pizza, keeps only the animations the table
 * uses, and writes them meshopt-compressed to public/models/.
 *
 * Run by hand (`npm run assets`); the output is committed so the site builds
 * offline. Every source is listed in assets.json and credited in CREDITS.md.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, resample, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const manifest = JSON.parse(await fs.readFile(path.join(root, "assets.json"), "utf8"));
const out = path.join(root, "public/models");
await fs.mkdir(out, { recursive: true });

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });

async function glbUrl(id) {
  const page = await (await fetch(`https://poly.pizza/m/${id}`)).text();
  const licence = page.match(/"Licence":"([^"]*)"/)?.[1];
  if (licence !== "CC0 1.0") throw new Error(`${id}: licence is ${licence}, not CC0`);
  const url = page.match(/https:\/\/static\.poly\.pizza\/[0-9a-f-]+\.glb/)?.[0];
  if (!url) throw new Error(`${id}: no glb on the page`);
  return url;
}

for (const asset of manifest) {
  const url = await glbUrl(asset.polyPizza);
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const doc = await io.readBinary(bytes);

  const keep = new Set(asset.animations ?? []);
  for (const anim of doc.getRoot().listAnimations()) {
    const name = anim.getName().split("|").pop();
    if (keep.has(name)) anim.setName(name);
    else anim.dispose();
  }

  await doc.transform(weld(), dedup(), resample(), prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const file = path.join(out, `${asset.name}.glb`);
  await io.write(file, doc);
  const size = (await fs.stat(file)).size;
  console.log(`${asset.name}.glb  ${(bytes.length / 1024) | 0} KB -> ${(size / 1024) | 0} KB  (${url})`);
}
