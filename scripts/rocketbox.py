"""
Convert Microsoft Rocketbox avatars and animations (MIT, see CREDITS.md) from
FBX to glTF, in Blender:

  blender -b -P scripts/rocketbox.py -- avatar <in.fbx> <textures-dir> <out.glb> [texture-size]
  blender -b -P scripts/rocketbox.py -- anim <in.fbx> <clip-name> <out.glb>

Avatars keep their colour, normal and opacity maps, scaled down and written as
WebP; the specular maps are dropped (the table's lighting is a lamp and a
roughness, not a specular workflow). Animations are written as the skeleton
alone with one clip. Run by scripts/fetch-people.mjs, not by hand.
"""

import os
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1 :]
mode = args[0]

bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, ignore_leaf_bones=False)


def texture_material(mat, textures, size):
    """Rebuild a material from the Rocketbox maps next to its colour map."""
    nt = mat.node_tree
    color_node = next((n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image), None)
    if color_node is None:
        return
    base = os.path.basename(color_node.image.filepath).replace("\\", "/").split("/")[-1]
    stem = os.path.splitext(base)[0]
    find = lambda name: next((os.path.join(textures, f) for f in os.listdir(textures) if os.path.splitext(f)[0].lower() == name.lower()), None)

    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Roughness"].default_value = 0.62
    bsdf.inputs["Specular IOR Level"].default_value = 0.35

    def image(path, colorspace, px):
        img = bpy.data.images.load(path)
        img.colorspace_settings.name = colorspace
        if img.size[0] > px:
            img.scale(px, px)
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        return node

    color_path = find(stem)
    if color_path is None:
        return
    col = image(color_path, "sRGB", size)
    nt.links.new(col.outputs["Color"], bsdf.inputs["Base Color"])
    if "opacity" in stem.lower():
        # Hair cards and lashes: the map carries its own alpha.
        nt.links.new(col.outputs["Alpha"], bsdf.inputs["Alpha"])
        mat.blend_method = "CLIP" if hasattr(mat, "blend_method") else None
        mat.alpha_threshold = 0.5 if hasattr(mat, "alpha_threshold") else None
        return
    normal_path = find(stem.replace("_color", "_normal"))
    if normal_path:
        nrm = image(normal_path, "Non-Color", size)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(nrm.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])


if mode == "avatar":
    fbx, textures, out = args[1], args[2], args[3]
    size = int(args[4]) if len(args) > 4 else 1024
    import_fbx(fbx)
    for mat in bpy.data.materials:
        if mat.use_nodes:
            texture_material(mat, textures, size)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=82,
        export_animations=False,
        export_skins=True,
        export_morph=False,
        export_yup=True,
        export_apply=False,
    )
elif mode == "anim":
    fbx, name, out = args[1], args[2], args[3]
    import_fbx(fbx)
    # Keep the skeleton and its action; drop the motion-extraction helper and its actions.
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    keep = arm.animation_data.action
    for obj in list(bpy.data.objects):
        if obj is not arm:
            bpy.data.objects.remove(obj)
    for act in list(bpy.data.actions):
        if act is not keep:
            bpy.data.actions.remove(act)
    keep.name = name
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_skins=True,
        export_yup=True,
        export_force_sampling=True,
        export_frame_step=2,
    )
else:
    raise SystemExit(f"unknown mode {mode}")
