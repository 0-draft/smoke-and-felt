#!/usr/bin/env node
/**
 * The people at the table: Microsoft Rocketbox avatars and animations (MIT,
 * see CREDITS.md), converted from FBX in Blender (scripts/rocketbox.py) and
 * compressed here.
 *
 *   npm run people            # everything in people.json
 *   npm run people -- Male_Adult_09 m_sit_table_breathe_01
 *
 * Needs Blender on PATH (or BLENDER=/path/to/blender). Downloads are cached in
 * .cache/rocketbox; the output in public/people is committed.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, EXTTextureWebP, KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, quantize, resample, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

const REPO = "microsoft/Microsoft-Rocketbox";
const REF = "master";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const cache = path.join(root, ".cache/rocketbox");
const out = path.join(root, "public/people");
const blender = process.env.BLENDER ?? "blender";
const people = JSON.parse(await fs.readFile(path.join(root, "people.json"), "utf8"));
const only = new Set(process.argv.slice(2));
await fs.mkdir(cache, { recursive: true });
await fs.mkdir(out, { recursive: true });

await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });

// One listing of the whole repository, to find each avatar's texture names.
const treeFile = path.join(cache, "tree.json");
let tree;
try {
  tree = JSON.parse(await fs.readFile(treeFile, "utf8"));
} catch {
  const res = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${REF}?recursive=1`);
  tree = (await res.json()).tree.map((t) => t.path);
  await fs.writeFile(treeFile, JSON.stringify(tree));
}

async function download(repoPath, file) {
  try {
    await fs.access(file);
    return file;
  } catch {}
  const url = `https://raw.githubusercontent.com/${REPO}/${REF}/${repoPath.split("/").map(encodeURIComponent).join("/")}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, new Uint8Array(await res.arrayBuffer()));
  return file;
}

const run = (...args) => execFileSync(blender, ["-b", "--factory-startup", "-P", path.join(root, "scripts/rocketbox.py"), "--", ...args], { stdio: "pipe" });

async function compress(src, dst, isAnim) {
  const doc = await io.read(src);
  if (isAnim) {
    // Only the hips travel; every other bone keeps the avatar's own lengths.
    for (const anim of doc.getRoot().listAnimations()) {
      for (const ch of anim.listChannels()) {
        const name = ch.getTargetNode()?.getName() ?? "";
        const keepMove = name === "Bip01" || name === "Bip01 Pelvis";
        if (ch.getTargetPath() === "scale" || (ch.getTargetPath() === "translation" && !keepMove) || name.endsWith("Nub")) {
          ch.getSampler()?.dispose();
          ch.dispose();
        }
      }
    }
    for (const m of doc.getRoot().listMeshes()) m.dispose();
  }
  await doc.transform(weld(), dedup(), resample({ tolerance: 1e-4 }), prune(), quantize(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(dst, doc);
  return (await fs.stat(dst)).size;
}

for (const a of people.avatars) {
  if (only.size && !only.has(a.name)) continue;
  const dir = tree.find((p) => p.endsWith(`/${a.name}/Export/${a.name}.fbx`))?.replace(`/Export/${a.name}.fbx`, "");
  if (!dir) throw new Error(`${a.name}: not in ${REPO}`);
  const local = path.join(cache, a.name);
  const fbx = await download(`${dir}/Export/${a.name}.fbx`, path.join(local, `${a.name}.fbx`));
  const textures = tree.filter((p) => p.startsWith(`${dir}/Textures/`) && !/specular/i.test(p));
  await Promise.all(textures.map((p) => download(p, path.join(local, "Textures", path.basename(p)))));
  const tmp = path.join(cache, `${a.name}.raw.glb`);
  run("avatar", fbx, path.join(local, "Textures"), tmp, String(a.textureSize ?? 1024));
  const size = await compress(tmp, path.join(out, `${a.name}.glb`), false);
  console.log(`${a.name}.glb  ${(size / 1024) | 0} KB`);
}

for (const a of people.animations) {
  if (only.size && !only.has(a.file)) continue;
  const fbx = await download(`Assets/Animations/all_animations_max_motextr_static/${a.file}.max.fbx`, path.join(cache, "anim", `${a.file}.fbx`));
  const tmp = path.join(cache, `${a.file}.raw.glb`);
  run("anim", fbx, a.clip, tmp);
  const size = await compress(tmp, path.join(out, `${a.clip}.glb`), true);
  console.log(`${a.clip}.glb (${a.file})  ${(size / 1024) | 0} KB`);
}
