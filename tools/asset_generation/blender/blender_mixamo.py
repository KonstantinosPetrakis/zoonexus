# -*- coding: utf-8 -*-
"""
Zoonexus - GLB <-> Mixamo FBX Roundtrip Converter for Blender 5.2.2+

Subcommands:
  to-fbx  Convert a GLB character (e.g. Kikicha T-pose) into a clean Mixamo-ready binary FBX.
  to-glb  Import one or more Mixamo-rigged/animated FBX files and export a game-ready GLB.

Examples:
  pnpm mixamo:to-fbx
  pnpm mixamo:to-fbx -- --input packages/client/public/models/champions/kikicha.glb
  pnpm mixamo:to-glb
  pnpm mixamo:to-glb -- --input tools/asset_generation/characters/kikicha/mixamo --output packages/client/public/models/champions/kikicha.glb
  pnpm mixamo:to-glb -- --input path/to/idle.fbx --output path/to/kikicha.glb
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import struct
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import bpy
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

DEFAULT_CHAMPION_GLB = Path("packages/client/public/models/champions/kikicha.glb")
DEFAULT_MIXAMO_DIR = Path("tools/asset_generation/characters/kikicha/mixamo")
DEFAULT_FBX_OUTPUT = DEFAULT_MIXAMO_DIR / "kikicha_for_mixamo.fbx"

# Common Mixamo bind-pose filenames that carry the rig/skin without a gameplay animation clip.
BIND_POSE_STEMS = {"tpose", "t_pose", "t-pose", "bind", "bindpose", "skin", "rig"}


@dataclass(frozen=True)
class ReferenceMaterial:
    name: str
    double_sided: bool
    alpha_mode: str
    roughness: Optional[float]
    metallic: Optional[float]
    emissive: Optional[Tuple[float, float, float]]
    emissive_strength: Optional[float]


def _clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _strip_blender_suffix(name: str) -> str:
    return re.sub(r"\.\d{3}$", "", name)


def _world_bounds(objects: Sequence[bpy.types.Object]) -> Tuple[Vector, Vector]:
    corners: List[Vector] = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            corners.append(obj.matrix_world @ Vector(corner))
    if not corners:
        return Vector((0.0, 0.0, 0.0)), Vector((0.0, 0.0, 0.0))
    mins = Vector(tuple(min(p[i] for p in corners) for i in range(3)))
    maxs = Vector(tuple(max(p[i] for p in corners) for i in range(3)))
    return mins, maxs


def _read_glb_materials(glb_path: Path) -> Dict[str, ReferenceMaterial]:
    """Read glTF material metadata directly from a GLB JSON chunk without altering the Blender scene."""
    if not glb_path.is_file():
        return {}
    data = glb_path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        return {}
    chunk_len, chunk_type = struct.unpack_from("<I4s", data, 12)
    if chunk_type != b"JSON" or 20 + chunk_len > len(data):
        return {}
    gltf = json.loads(data[20 : 20 + chunk_len].decode("utf-8"))
    materials: Dict[str, ReferenceMaterial] = {}
    for mat in gltf.get("materials", []):
        name = mat.get("name")
        if not isinstance(name, str) or not name:
            continue
        pbr = mat.get("pbrMetallicRoughness", {})
        roughness = pbr.get("roughnessFactor")
        metallic = pbr.get("metallicFactor")
        emissive_raw = mat.get("emissiveFactor")
        emissive = (
            (float(emissive_raw[0]), float(emissive_raw[1]), float(emissive_raw[2]))
            if isinstance(emissive_raw, list) and len(emissive_raw) == 3
            else None
        )
        ext_strength = mat.get("extensions", {}).get("KHR_materials_emissive_strength", {}).get("emissiveStrength")
        materials[name] = ReferenceMaterial(
            name=name,
            double_sided=bool(mat.get("doubleSided", False)),
            alpha_mode=str(mat.get("alphaMode", "OPAQUE")),
            roughness=float(roughness) if isinstance(roughness, (int, float)) else None,
            metallic=float(metallic) if isinstance(metallic, (int, float)) else None,
            emissive=emissive,
            emissive_strength=float(ext_strength) if isinstance(ext_strength, (int, float)) else None,
        )
    return materials


def _image_signature(img: bpy.types.Image) -> Optional[bytes]:
    if img.packed_file is not None and img.packed_file.data:
        return hashlib.sha256(bytes(img.packed_file.data)).digest()
    if img.size[0] > 0 and img.size[1] > 0:
        px = img.pixels[:]
        return hashlib.sha256(bytes(int(max(0.0, min(1.0, v)) * 255.0) for v in px)).digest()
    return None


def _deduplicate_images() -> int:
    """Collapse duplicate packed images created by Blender's FBX importer."""
    canonical_by_sig: Dict[Tuple[int, int, bytes], bpy.types.Image] = {}
    remap: Dict[bpy.types.Image, bpy.types.Image] = {}
    for img in list(bpy.data.images):
        sig = _image_signature(img)
        if sig is None:
            continue
        key = (img.size[0], img.size[1], sig)
        canonical = canonical_by_sig.get(key)
        if canonical is None:
            canonical_by_sig[key] = img
        elif canonical != img:
            remap[img] = canonical

    if not remap:
        return 0

    for mat in bpy.data.materials:
        tree = mat.node_tree
        if tree is None:
            continue
        for node in tree.nodes:
            if node.type == "TEX_IMAGE" and node.image in remap:
                node.image = remap[node.image]

    for dup in remap:
        bpy.data.images.remove(dup, do_unlink=True)
    return len(remap)


def _image_is_fully_opaque(img: Optional[bpy.types.Image]) -> bool:
    if img is None or img.size[0] == 0 or img.size[1] == 0:
        return True
    # Sample alpha channel (every 4th float) without allocating huge intermediate objects.
    alphas = img.pixels[3::4]
    return all(a >= 0.999 for a in alphas)


def _ensure_image_extensions() -> None:
    """Give extensionless glTF images (e.g. 'Image_0') a proper .png/.jpg name so Mixamo loads them."""
    ext_map = {"JPEG": ".jpg", "PNG": ".png", "TARGA": ".tga", "TIFF": ".tif"}
    for img in bpy.data.images:
        if img.size[0] == 0 and img.packed_file is None:
            continue
        ext = ext_map.get(img.file_format, ".png")
        if not img.name.lower().endswith((".png", ".jpg", ".jpeg", ".tga", ".tif")):
            img.name = f"{img.name.replace('.', '_')}{ext}"
        if not img.filepath or not Path(img.filepath).suffix:
            img.filepath = f"//{img.name}"


def _is_valid_image(img: Optional[bpy.types.Image]) -> bool:
    if img is None:
        return False
    if img.size[0] > 0 and img.size[1] > 0:
        return True
    return img.packed_file is not None and bool(img.packed_file.data)


def _rebind_broken_images() -> int:
    """Rebind Mixamo's dangling 0x0 unpacked image refs (e.g. 'base_color_texture') to valid packed images."""
    valid_by_basename: Dict[str, bpy.types.Image] = {}
    valid_images: List[bpy.types.Image] = []
    for img in bpy.data.images:
        if not _is_valid_image(img):
            continue
        valid_images.append(img)
        for candidate in (img.name, Path(img.filepath).name if img.filepath else ""):
            if candidate:
                valid_by_basename.setdefault(candidate.lower(), img)

    if not valid_images:
        return 0

    rebound = 0
    for mat in bpy.data.materials:
        if mat.users == 0 or mat.node_tree is None:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "TEX_IMAGE" or _is_valid_image(node.image):
                continue
            replacement: Optional[bpy.types.Image] = None
            if node.image is not None:
                for key in (
                    Path(node.image.filepath).name if node.image.filepath else "",
                    node.image.name,
                ):
                    if key:
                        replacement = valid_by_basename.get(key.lower())
                        if replacement is not None:
                            break
            if replacement is None and len(valid_images) == 1:
                replacement = valid_images[0]
            if replacement is not None:
                node.image = replacement
                rebound += 1
    return rebound


def _extract_vertex_colors(mesh_obj: bpy.types.Object) -> Tuple[List[Vector], List[Tuple[float, float, float, float]]]:
    """Read rest/world vertex positions and RGBA colors from a Blender mesh's color attributes."""
    mesh = mesh_obj.data
    attr = mesh.color_attributes.active_color or (mesh.color_attributes[0] if mesh.color_attributes else None)
    if attr is None or len(mesh.vertices) == 0:
        return [], []

    n_verts = len(mesh.vertices)
    if attr.domain == "POINT":
        colors = [tuple(float(c) for c in attr.data[i].color) for i in range(n_verts)]
    else:
        sums = [[0.0, 0.0, 0.0, 0.0] for _ in range(n_verts)]
        counts = [0] * n_verts
        for loop in mesh.loops:
            vi = loop.vertex_index
            col = attr.data[loop.index].color
            sums[vi][0] += float(col[0])
            sums[vi][1] += float(col[1])
            sums[vi][2] += float(col[2])
            sums[vi][3] += float(col[3])
            counts[vi] += 1
        colors = [
            (
                sums[i][0] / counts[i],
                sums[i][1] / counts[i],
                sums[i][2] / counts[i],
                sums[i][3] / counts[i],
            )
            if counts[i] > 0
            else (1.0, 1.0, 1.0, 1.0)
            for i in range(n_verts)
        ]

    mw = mesh_obj.matrix_world
    positions = [mw @ v.co for v in mesh.vertices]
    return positions, colors


def _mat_uses_vertex_colors(mat: bpy.types.Material) -> bool:
    if mat.node_tree is None:
        return False
    return any(n.type in ("VERTEX_COLOR", "ATTRIBUTE") for n in mat.node_tree.nodes)


def _find_base_color_image(mat: bpy.types.Material) -> Optional[bpy.types.Image]:
    if mat.node_tree is None:
        return None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is not None:
        base_in = bsdf.inputs.get("Base Color")
        if base_in is not None and base_in.is_linked:
            src = base_in.links[0].from_node
            if src.type == "TEX_IMAGE" and _is_valid_image(src.image):
                return src.image
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and _is_valid_image(node.image):
            return node.image
    return None


def _restore_missing_appearance_from_glb(
    ref_path: Path,
    target_meshes: Sequence[bpy.types.Object],
) -> None:
    """Restore Base Color textures and Sculpt vertex colors from the reference GLB if Mixamo dropped them."""
    needs_restore = []
    for mat in bpy.data.materials:
        if mat.users == 0 or mat.node_tree is None:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        base_in = bsdf.inputs.get("Base Color")
        if base_in is None:
            continue
        if not base_in.is_linked:
            needs_restore.append((mat, bsdf, base_in, None))
        else:
            src_node = base_in.links[0].from_node
            if src_node.type == "TEX_IMAGE" and not _is_valid_image(src_node.image):
                needs_restore.append((mat, bsdf, base_in, src_node))
    if not needs_restore:
        return

    prev_objs = set(bpy.data.objects)
    prev_mats = set(bpy.data.materials)
    prev_imgs = set(bpy.data.images)
    bpy.ops.import_scene.gltf(filepath=str(ref_path))
    bpy.context.view_layer.update()

    ref_objs = [o for o in bpy.data.objects if o not in prev_objs and o.type == "MESH"]
    ref_mats = [m for m in bpy.data.materials if m not in prev_mats]
    ref_by_name: Dict[str, bpy.types.Material] = {}
    for m in ref_mats:
        ref_by_name.setdefault(m.name, m)
        ref_by_name.setdefault(_strip_blender_suffix(m.name), m)

    kept_imgs = set()
    wants_vcolor_mats = set()

    for mat, _bsdf, base_in, broken_tex_node in needs_restore:
        ref_mat = ref_by_name.get(mat.name) or ref_by_name.get(_strip_blender_suffix(mat.name))
        if ref_mat is None and len(ref_mats) == 1:
            ref_mat = ref_mats[0]

        if ref_mat is not None and _mat_uses_vertex_colors(ref_mat):
            wants_vcolor_mats.add(mat)
            continue

        img = _find_base_color_image(ref_mat) if ref_mat is not None else None
        if img is None and len(ref_mats) == 1:
            img = _find_base_color_image(ref_mats[0])
        if img is None:
            continue

        if broken_tex_node is not None:
            broken_tex_node.image = img
        else:
            tex_node = mat.node_tree.nodes.new("ShaderNodeTexImage")
            tex_node.image = img
            mat.node_tree.links.new(tex_node.outputs["Color"], base_in)
        kept_imgs.add(img)

    # Transfer vertex colors via KDTree if the reference GLB uses Sculpt vertex colors.
    if wants_vcolor_mats:
        ref_positions: List[Vector] = []
        ref_colors: List[Tuple[float, float, float, float]] = []
        for r_obj in ref_objs:
            pos, cols = _extract_vertex_colors(r_obj)
            ref_positions.extend(pos)
            ref_colors.extend(cols)

        if ref_positions:
            kd = KDTree(len(ref_positions))
            for idx, pos in enumerate(ref_positions):
                kd.insert(pos, idx)
            kd.balance()

            for t_obj in target_meshes:
                if not any(m in wants_vcolor_mats for m in t_obj.data.materials if m is not None):
                    continue
                if not t_obj.data.color_attributes:
                    attr = t_obj.data.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
                    mw = t_obj.matrix_world
                    for i, v in enumerate(t_obj.data.vertices):
                        _co, index, _dist = kd.find(mw @ v.co)
                        attr.data[i].color = ref_colors[index]

        for mat in wants_vcolor_mats:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf is None:
                continue
            vcol_node = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            vcol_node.layer_name = "Color"
            mat.node_tree.links.new(vcol_node.outputs["Color"], bsdf.inputs["Base Color"])

    for obj in set(bpy.data.objects) - prev_objs:
        bpy.data.objects.remove(obj, do_unlink=True)
    for m in set(bpy.data.materials) - prev_mats:
        bpy.data.materials.remove(m, do_unlink=True)
    for img in set(bpy.data.images) - prev_imgs - kept_imgs:
        bpy.data.images.remove(img, do_unlink=True)


def _repair_materials(
    reference_materials: Dict[str, ReferenceMaterial],
    target_meshes: Sequence[bpy.types.Object],
    ref_path: Optional[Path] = None,
) -> None:
    """Fix Blender FBX importer material quirks (broken Mixamo refs, vertex colors, alpha, roughness)."""
    _rebind_broken_images()
    if ref_path is not None and ref_path.is_file():
        _restore_missing_appearance_from_glb(ref_path, target_meshes)
    for mat in bpy.data.materials:
        if mat.users == 0:
            continue
        base_name = _strip_blender_suffix(mat.name)
        ref = reference_materials.get(mat.name) or reference_materials.get(base_name)
        if ref is not None:
            mat.use_backface_culling = not ref.double_sided

        tree = mat.node_tree
        if tree is None:
            continue
        bsdf = next((n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue

        # Blender's FBX importer often connects the diffuse texture's alpha to Principled BSDF Alpha,
        # which causes glTF export to emit BLEND/MASK on opaque characters.
        alpha_input = bsdf.inputs.get("Alpha")
        if alpha_input is not None and alpha_input.is_linked:
            should_unlink = ref is not None and ref.alpha_mode == "OPAQUE"
            if not should_unlink:
                src_node = alpha_input.links[0].from_node
                if src_node.type == "TEX_IMAGE" and _image_is_fully_opaque(src_node.image):
                    should_unlink = True
            if should_unlink:
                for link in list(alpha_input.links):
                    tree.links.remove(link)
                alpha_input.default_value = 1.0
                if hasattr(mat, "blend_method"):
                    mat.blend_method = "OPAQUE"

        if ref is not None:
            if ref.roughness is not None and "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
                bsdf.inputs["Roughness"].default_value = ref.roughness
            if ref.metallic is not None and "Metallic" in bsdf.inputs and not bsdf.inputs["Metallic"].is_linked:
                bsdf.inputs["Metallic"].default_value = ref.metallic
            if ref.emissive is not None and "Emission Color" in bsdf.inputs and not bsdf.inputs["Emission Color"].is_linked:
                bsdf.inputs["Emission Color"].default_value = (*ref.emissive, 1.0)
            if ref.emissive_strength is not None and "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = ref.emissive_strength


def _action_frame_count(action: bpy.types.Action) -> float:
    start, end = action.frame_range
    return float(end - start)


def _push_action_to_nla(armature: bpy.types.Object, action: bpy.types.Action, clip_name: str) -> None:
    if armature.animation_data is None:
        armature.animation_data_create()
    action.name = clip_name
    track = armature.animation_data.nla_tracks.new()
    track.name = clip_name
    start_frame = int(round(action.frame_range[0]))
    strip = track.strips.new(clip_name, start_frame, action)
    # Blender 5.0+ uses slotted actions; ensure the strip binds a slot when present.
    if hasattr(strip, "action_slot") and strip.action_slot is None:
        slots = getattr(action, "slots", None)
        if slots:
            strip.action_slot = slots[0]


def _iter_action_fcurves(action: bpy.types.Action):
    """Yield FCurves across both legacy Actions and Blender 5.0+ layered Actions."""
    if hasattr(action, "fcurves"):
        for fc in action.fcurves:
            yield fc
    for layer in getattr(action, "layers", ()):
        for strip in getattr(layer, "strips", ()):
            if hasattr(strip, "channelbags"):
                for bag in strip.channelbags:
                    for fc in bag.fcurves:
                        yield fc


def _make_action_in_place(armature: bpy.types.Object, action: bpy.types.Action) -> None:
    """Lock horizontal world-space root-hip translation (X/Y in Blender) while keeping vertical Z bounce."""
    root_bone_name = next(
        (name for name in ("mixamorig:Hips", "Hips") if name in armature.data.bones),
        None,
    )
    if root_bone_name is None:
        return

    target_path = f'pose.bones["{root_bone_name}"].location'
    loc_fcs: Dict[int, bpy.types.FCurve] = {}
    for fc in _iter_action_fcurves(action):
        if fc.data_path == target_path and fc.array_index in (0, 1, 2):
            loc_fcs[fc.array_index] = fc
    if not loc_fcs:
        return

    bone = armature.data.bones[root_bone_name]
    local_to_world = (armature.matrix_world @ bone.matrix_local).to_3x3()
    world_to_local = local_to_world.inverted()

    frames = sorted({kp.co[0] for fc in loc_fcs.values() for kp in fc.keyframe_points})
    if not frames:
        return

    def sample_local(frame: float) -> Vector:
        return Vector(tuple(loc_fcs[i].evaluate(frame) if i in loc_fcs else 0.0 for i in range(3)))

    first_world = local_to_world @ sample_local(frames[0])
    locked_by_frame: Dict[float, Vector] = {}
    for frame in frames:
        w = local_to_world @ sample_local(frame)
        locked_world = Vector((first_world.x, first_world.y, w.z))
        locked_by_frame[frame] = world_to_local @ locked_world

    for axis, fc in loc_fcs.items():
        for kp in fc.keyframe_points:
            val = locked_by_frame[kp.co[0]][axis]
            delta = val - kp.co[1]
            kp.co[1] = val
            kp.handle_left[1] += delta
            kp.handle_right[1] += delta
        fc.update()


def _resolve_armature_bone(armature: bpy.types.Object, bone_name: str) -> str:
    bones = armature.data.bones
    candidates = [bone_name, f"mixamorig:{bone_name}"]
    if bone_name.startswith("mixamorig:"):
        candidates.append(bone_name[len("mixamorig:") :])
    for candidate in candidates:
        if candidate in bones:
            return candidate
    raise ValueError(f"Bone '{bone_name}' not found on armature {armature.name}")


def _reattach_meshes_from_glb(
    ref_path: Path,
    base_armature: bpy.types.Object,
    specs: Sequence[str],
) -> List[bpy.types.Object]:
    """Import omitted meshes (e.g. tails, accessories) from reference GLB and skin them to a bone."""
    parsed: List[Tuple[str, str]] = []
    for spec in specs:
        mesh_name, _, bone_raw = spec.partition(":")
        if not mesh_name:
            raise ValueError(f"Invalid --reattach spec '{spec}'; expected MESH or MESH:BONE")
        parsed.append((mesh_name, _resolve_armature_bone(base_armature, bone_raw or "Hips")))

    prev_objs = set(bpy.data.objects)
    prev_mats = set(bpy.data.materials)
    prev_imgs = set(bpy.data.images)
    existing_mats: Dict[str, bpy.types.Material] = {}
    for mat in prev_mats:
        existing_mats.setdefault(mat.name, mat)
        existing_mats.setdefault(_strip_blender_suffix(mat.name), mat)

    bpy.ops.import_scene.gltf(filepath=str(ref_path))
    bpy.context.view_layer.update()

    ref_meshes = [o for o in bpy.data.objects if o not in prev_objs and o.type == "MESH"]
    by_name: Dict[str, bpy.types.Object] = {}
    for obj in ref_meshes:
        by_name.setdefault(obj.name, obj)
        by_name.setdefault(_strip_blender_suffix(obj.name), obj)

    reattached: List[bpy.types.Object] = []
    kept_mats = set()
    kept_imgs = set()
    arm_inv = base_armature.matrix_world.inverted()

    for mesh_name, target_bone in parsed:
        obj = by_name.get(mesh_name)
        if obj is None:
            available = sorted(o.name for o in ref_meshes)
            raise ValueError(f"Reattach mesh '{mesh_name}' not found in {ref_path} (available: {available})")

        mw = obj.matrix_world.copy()
        obj.parent = None
        obj.data.transform(mw)
        obj.matrix_world = Matrix.Identity(4)

        obj.parent = base_armature
        obj.matrix_parent_inverse = arm_inv
        obj.modifiers.clear()
        obj.vertex_groups.clear()
        vg = obj.vertex_groups.new(name=target_bone)
        vg.add(range(len(obj.data.vertices)), 1.0, "REPLACE")
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = base_armature
        mod.use_vertex_groups = True

        for idx, mat in enumerate(list(obj.data.materials)):
            if mat is None:
                continue
            shared = existing_mats.get(mat.name) or existing_mats.get(_strip_blender_suffix(mat.name))
            if shared is not None:
                obj.data.materials[idx] = shared
            else:
                kept_mats.add(mat)
                if mat.node_tree is not None:
                    for node in mat.node_tree.nodes:
                        if node.type == "TEX_IMAGE" and node.image is not None:
                            kept_imgs.add(node.image)

        reattached.append(obj)

    kept_objs = set(reattached)
    for obj in set(bpy.data.objects) - prev_objs - kept_objs:
        bpy.data.objects.remove(obj, do_unlink=True)
    for mat in set(bpy.data.materials) - prev_mats - kept_mats:
        bpy.data.materials.remove(mat, do_unlink=True)
    for img in set(bpy.data.images) - prev_imgs - kept_imgs:
        bpy.data.images.remove(img, do_unlink=True)
    return reattached


def _strip_mixamo_bone_prefix(armature: bpy.types.Object, meshes: Sequence[bpy.types.Object]) -> None:
    prefix = "mixamorig:"
    for bone in armature.data.bones:
        if bone.name.startswith(prefix):
            bone.name = bone.name[len(prefix) :]
    for mesh in meshes:
        for vg in mesh.vertex_groups:
            if vg.name.startswith(prefix):
                vg.name = vg.name[len(prefix) :]
    if armature.animation_data:
        for track in armature.animation_data.nla_tracks:
            for strip in track.strips:
                if strip.action is None:
                    continue
                for fc in _iter_action_fcurves(strip.action):
                    if f'pose.bones["{prefix}' in fc.data_path:
                        fc.data_path = fc.data_path.replace(f'pose.bones["{prefix}', 'pose.bones["')


def _export_glb_atomic(output_path: Path, objects: Sequence[bpy.types.Object]) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)

    with tempfile.TemporaryDirectory(prefix="mixamo-glb-", dir=output_path.parent) as tmp_dir:
        staged = Path(tmp_dir) / output_path.name
        result = bpy.ops.export_scene.gltf(
            filepath=str(staged),
            use_selection=True,
            export_format="GLB",
            export_yup=True,
            export_skins=True,
            export_def_bones=False,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_nla_strips_merged_animation_name="",
            export_anim_slide_to_zero=True,
            export_tangents=False,
        )
        if "FINISHED" not in result:
            raise RuntimeError("Blender glTF export failed.")
        staged.replace(output_path)


def cmd_to_fbx(args: argparse.Namespace) -> None:
    input_path = Path(args.input).resolve()
    if not input_path.is_file():
        raise FileNotFoundError(f"Input GLB not found: {input_path}")

    if args.output:
        output_path = Path(args.output).resolve()
    elif input_path == DEFAULT_CHAMPION_GLB.resolve():
        output_path = DEFAULT_FBX_OUTPUT.resolve()
    else:
        output_path = input_path.with_name(f"{input_path.stem}_for_mixamo.fbx")

    output_path.parent.mkdir(parents=True, exist_ok=True)

    _clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(input_path))
    bpy.context.view_layer.update()
    _ensure_image_extensions()

    meshes = [obj for obj in bpy.data.objects if obj.type == "MESH"]
    if args.exclude:
        exclude_set = set(args.exclude)
        excluded = [o for o in meshes if o.name in exclude_set or _strip_blender_suffix(o.name) in exclude_set]
        matched = {o.name for o in excluded} | {_strip_blender_suffix(o.name) for o in excluded}
        missing = sorted(exclude_set - matched)
        if missing:
            raise ValueError(f"Excluded mesh(es) not found in {input_path}: {missing}")
        meshes = [o for o in meshes if o not in excluded]
        for obj in excluded:
            bpy.data.objects.remove(obj, do_unlink=True)
    if not meshes:
        raise RuntimeError(f"No mesh objects left to export in {input_path}")

    # Unparent glTF wrapper empties and bake transforms cleanly before FBX export.
    for obj in meshes:
        if obj.parent is not None:
            mw = obj.matrix_world.copy()
            obj.parent = None
            obj.matrix_world = mw

    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mins, maxs = _world_bounds(meshes)
    dims = maxs - mins
    tris = sum(len(m.data.loop_triangles) if m.data.loop_triangles else len(m.data.polygons) for m in meshes)

    result = bpy.ops.export_scene.fbx(
        filepath=str(output_path),
        use_selection=True,
        object_types={"MESH"},
        apply_scale_options="FBX_SCALE_ALL",
        axis_forward="-Z",
        axis_up="Y",
        path_mode="COPY",
        embed_textures=True,
        mesh_smooth_type="FACE",
        use_mesh_modifiers=True,
        add_leaf_bones=False,
    )
    if "FINISHED" not in result:
        raise RuntimeError("Blender FBX export failed.")

    print(f"[mixamo:to-fbx] Exported {output_path}")
    print(
        f"[mixamo:to-fbx] Meshes={len(meshes)}, Polys={tris}, "
        f"Size(m)=({dims.x:.3f}, {dims.y:.3f}, {dims.z:.3f}), "
        f"GroundZ={mins.z:.3f}"
    )
    print(
        "[mixamo:to-fbx] Next: upload this FBX to mixamo.com, place markers, and download "
        f"animations into {output_path.parent} (one 'With Skin', others 'Without Skin' or 'With Skin')."
    )


def _discover_fbx_inputs(input_path: Path, extra_anims: Sequence[str]) -> List[Path]:
    files: List[Path] = []
    if input_path.is_dir():
        files.extend(sorted(p for p in input_path.iterdir() if p.is_file() and p.suffix.lower() == ".fbx"))
    elif input_path.is_file():
        files.append(input_path)
    else:
        raise FileNotFoundError(f"Input FBX or directory not found: {input_path}")

    for anim in extra_anims:
        p = Path(anim).resolve()
        if not p.is_file():
            raise FileNotFoundError(f"Animation FBX not found: {p}")
        if p not in files:
            files.append(p)
    return files


def _import_fbx_and_classify(filepath: Path) -> Tuple[Optional[bpy.types.Object], List[bpy.types.Object], Optional[bpy.types.Action]]:
    prev_objs = set(bpy.data.objects)
    prev_acts = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=str(filepath), use_anim=True, automatic_bone_orientation=False)
    bpy.context.view_layer.update()

    new_objs = [o for o in bpy.data.objects if o not in prev_objs]
    new_acts = [a for a in bpy.data.actions if a not in prev_acts]
    armature = next((o for o in new_objs if o.type == "ARMATURE"), None)
    meshes = [o for o in new_objs if o.type == "MESH"]

    action: Optional[bpy.types.Action] = None
    if armature and armature.animation_data and armature.animation_data.action:
        action = armature.animation_data.action
    elif new_acts:
        action = new_acts[0]
    return armature, meshes, action


def cmd_to_glb(
    args: argparse.Namespace,
    prepare_asset: Optional[
        Callable[[bpy.types.Object, Sequence[bpy.types.Object]], Sequence[bpy.types.Object]]
    ] = None,
) -> None:
    input_path = Path(args.input).resolve()
    fbx_files = _discover_fbx_inputs(input_path, args.anims)
    if not fbx_files:
        raise RuntimeError(f"No .fbx files found in {input_path}")

    if args.output:
        output_path = Path(args.output).resolve()
    elif input_path == DEFAULT_MIXAMO_DIR.resolve():
        output_path = DEFAULT_CHAMPION_GLB.resolve()
    elif input_path.is_file():
        output_path = input_path.with_suffix(".glb")
    else:
        output_path = input_path / f"{input_path.name}.glb"

    ref_path: Optional[Path] = Path(args.reference_glb).resolve() if args.reference_glb else None
    if ref_path is None and output_path.is_file():
        ref_path = output_path
    if ref_path is None:
        draft_candidate = Path("tools/asset_generation/characters") / output_path.stem / f"{output_path.stem}.glb"
        if draft_candidate.is_file():
            ref_path = draft_candidate.resolve()
    reference_materials = _read_glb_materials(ref_path) if ref_path else {}

    # Choose which FBX provides the rigged base mesh + armature.
    skin_path: Optional[Path] = Path(args.skin).resolve() if args.skin else None
    if skin_path is not None and not skin_path.is_file():
        raise FileNotFoundError(f"Skin FBX not found: {skin_path}")

    candidates = [skin_path] if skin_path else list(fbx_files)
    # Prefer bind-pose filenames if present in directory discovery.
    if skin_path is None:
        candidates.sort(key=lambda p: (0 if p.stem.lower() in BIND_POSE_STEMS else 1, p.name.lower()))

    base_armature: Optional[bpy.types.Object] = None
    base_meshes: List[bpy.types.Object] = []
    chosen_skin: Optional[Path] = None
    base_action: Optional[bpy.types.Action] = None

    for candidate in candidates:
        _clear_scene()
        arm, meshes, action = _import_fbx_and_classify(candidate)
        if arm is not None and meshes:
            base_armature = arm
            base_meshes = meshes
            base_action = action
            chosen_skin = candidate
            break

    if base_armature is None or not base_meshes or chosen_skin is None:
        raise RuntimeError(
            "Could not find a rigged FBX containing both an Armature and Mesh geometry. "
            "Ensure at least one Mixamo FBX was downloaded 'With Skin'."
        )

    base_bones = {b.name for b in base_armature.data.bones}
    clips_added: List[str] = []

    if base_armature.animation_data is None:
        base_armature.animation_data_create()
    base_armature.animation_data.action = None

    def should_lock_in_place(name: str) -> bool:
        if args.in_place is None:
            return False
        return len(args.in_place) == 0 or name in args.in_place

    if base_action is not None:
        is_bind_pose = chosen_skin.stem.lower() in BIND_POSE_STEMS and _action_frame_count(base_action) <= 1.0
        if not is_bind_pose:
            clip_name = args.clip_name if (args.clip_name and len(fbx_files) == 1) else chosen_skin.stem
            if should_lock_in_place(clip_name):
                _make_action_in_place(base_armature, base_action)
            _push_action_to_nla(base_armature, base_action, clip_name)
            clips_added.append(clip_name)

    for fbx_file in fbx_files:
        if fbx_file == chosen_skin:
            continue
        prev_objs = set(bpy.data.objects)
        prev_acts = set(bpy.data.actions)
        arm, _meshes, action = _import_fbx_and_classify(fbx_file)

        if arm is None:
            print(f"[mixamo:to-glb] Skipping unrigged FBX: {fbx_file.name}")
        elif action is None:
            print(f"[mixamo:to-glb] Skipping FBX with no animation action: {fbx_file.name}")
        else:
            other_bones = {b.name for b in arm.data.bones}
            missing = base_bones - other_bones
            if missing and len(missing) == len(base_bones):
                print(f"[mixamo:to-glb] Skipping incompatible skeleton in {fbx_file.name}")
            else:
                clip_name = fbx_file.stem
                if clip_name.lower() in BIND_POSE_STEMS and _action_frame_count(action) <= 1.0:
                    print(f"[mixamo:to-glb] Skipping static bind pose: {fbx_file.name}")
                else:
                    if should_lock_in_place(clip_name):
                        _make_action_in_place(base_armature, action)
                    _push_action_to_nla(base_armature, action, clip_name)
                    clips_added.append(clip_name)

        # Clean up temporary objects and any extra actions not pushed to the base armature.
        kept_actions = {
            strip.action
            for track in base_armature.animation_data.nla_tracks
            for strip in track.strips
            if strip.action is not None
        }
        for obj in set(bpy.data.objects) - prev_objs:
            bpy.data.objects.remove(obj, do_unlink=True)
        for act in set(bpy.data.actions) - prev_acts - kept_actions:
            bpy.data.actions.remove(act, do_unlink=True)

    # Purge orphaned data before reattaching, repairing materials, and exporting.
    bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    if args.reattach:
        if ref_path is None or not ref_path.is_file():
            raise FileNotFoundError("--reattach requires --reference-glb pointing to an existing GLB file.")
        reattached = _reattach_meshes_from_glb(ref_path, base_armature, args.reattach)
        base_meshes.extend(reattached)
    dedup_count = _deduplicate_images()
    _repair_materials(reference_materials, base_meshes, ref_path)

    if args.strip_mixamo_prefix:
        _strip_mixamo_bone_prefix(base_armature, base_meshes)

    accessories = prepare_asset(base_armature, base_meshes) if prepare_asset else ()
    export_objects = [base_armature, *base_meshes, *accessories]
    _export_glb_atomic(output_path, export_objects)

    mins, maxs = _world_bounds(base_meshes)
    dims = maxs - mins
    print(f"[mixamo:to-glb] Exported {output_path}")
    print(
        f"[mixamo:to-glb] Skin={chosen_skin.name}, Bones={len(base_armature.data.bones)}, "
        f"Clips={clips_added or ['<none>']}, DedupedImages={dedup_count}, "
        f"Size(m)=({dims.x:.3f}, {dims.y:.3f}, {dims.z:.3f})"
    )


def _extract_script_argv() -> List[str]:
    if "--" in sys.argv:
        raw = sys.argv[sys.argv.index("--") + 1 :]
    else:
        raw = sys.argv[1:]
    # Strip stray '--' separators forwarded by pnpm script invocation.
    return [arg for arg in raw if arg != "--"]


def main() -> None:
    parser = argparse.ArgumentParser(description="Zoonexus GLB <-> Mixamo FBX converter")
    subparsers = parser.add_subparsers(dest="command", required=True)

    p_fbx = subparsers.add_parser("to-fbx", help="Convert GLB to Mixamo-ready binary FBX")
    p_fbx.add_argument("--input", default=str(DEFAULT_CHAMPION_GLB), help="Source .glb file")
    p_fbx.add_argument("--output", default=None, help="Destination .fbx file")
    p_fbx.add_argument("--exclude", nargs="*", default=[], help="Mesh names to omit from the Mixamo FBX")

    p_glb = subparsers.add_parser("to-glb", help="Convert Mixamo FBX(s) back into a game-ready GLB")
    p_glb.add_argument("--input", default=str(DEFAULT_MIXAMO_DIR), help="Rigged .fbx file or directory of .fbx clips")
    p_glb.add_argument("--skin", default=None, help="Explicit 'With Skin' .fbx file when --input is a directory")
    p_glb.add_argument("--anims", nargs="*", default=[], help="Additional animation .fbx files")
    p_glb.add_argument("--output", default=None, help="Destination .glb file")
    p_glb.add_argument("--reference-glb", default=None, help="Optional GLB to restore material flags/roughness from")
    p_glb.add_argument("--clip-name", default=None, help="Clip name override when converting a single .fbx file")
    p_glb.add_argument(
        "--in-place",
        nargs="*",
        default=None,
        help="Lock horizontal root-hip translation in place (omit names for all clips, or list clip names)",
    )
    p_glb.add_argument(
        "--reattach",
        nargs="*",
        default=[],
        help="Reattach omitted mesh(es) from --reference-glb onto a bone (MESH or MESH:BONE, default bone: Hips)",
    )
    p_glb.add_argument("--strip-mixamo-prefix", action="store_true", help="Strip 'mixamorig:' prefix from bones")

    args = parser.parse_args(_extract_script_argv())
    if args.command == "to-fbx":
        cmd_to_fbx(args)
    elif args.command == "to-glb":
        cmd_to_glb(args)


if __name__ == "__main__":
    main()
