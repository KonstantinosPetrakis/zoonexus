"""Decimate Zoonexus champion and minion GLBs while preserving rigs, animations, UVs, textures, and vertex colors.

Usage:
  blender --background --python tools/asset_generation/blender/decimate_units.py -- [--render-dir <dir>]
"""

from __future__ import annotations

import argparse
import json
import logging
import math
import shutil
import struct
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import bmesh
import bpy
from mathutils import Vector

logging.disable(logging.INFO)

ROOT = Path(__file__).resolve().parents[3]
MODELS_DIR = ROOT / "packages/client/public/models"


@dataclass(frozen=True)
class DecimateJob:
    rel_path: str
    target_tris: int
    min_mesh_tris: int
    preserve_patterns: Tuple[Tuple[str, float], ...] = ()
    aggressive_patterns: Tuple[Tuple[str, float], ...] = ()
    drop_patterns: Tuple[str, ...] = ()
    skip_collapse_patterns: Tuple[str, ...] = ()
    min_ratio_patterns: Tuple[Tuple[str, float], ...] = ()
    min_skinned_ratio: float = 0.22
    weld_unwelded: bool = False
    color_seam_threshold: float = 0.08


JOBS: Tuple[DecimateJob, ...] = (
    # Champions: drop from ~92k / ~101k to ~20k while keeping face & key silhouettes crisp
    DecimateJob(
        rel_path="champions/ignatius.glb",
        target_tris=20_000,
        min_mesh_tris=32,
        preserve_patterns=(
            ("face", 2.4),
            ("eye", 3.0),
            ("brow", 2.0),
            ("beard", 1.8),
            ("mustache", 1.8),
            ("hand", 1.5),
            ("claw", 1.5),
            ("upper_arm", 1.45),
            ("forearm", 1.3),
            ("continuous_muscular_torso", 1.4),
        ),
        aggressive_patterns=(
            ("pelt_mantle", 0.70),
            ("pelt_hood", 0.70),
            ("hood_shell", 0.72),
            ("ragged_ash_skirt", 0.72),
            ("ignatius_fire_gun", 0.85),
        ),
        weld_unwelded=False,
    ),
    DecimateJob(
        rel_path="champions/lily.glb",
        target_tris=20_000,
        min_mesh_tris=32,
        preserve_patterns=(
            ("face", 2.6),
            ("eye", 3.0),
            ("ear", 1.8),
            ("bowstring", 3.5),
            ("string", 3.5),
            ("copper_bob", 1.5),
            ("hand", 1.5),
        ),
        aggressive_patterns=(
            ("lily_hip_quiver", 0.48),
            ("carrot_leaf", 0.45),
            ("leaf_midrib", 0.42),
            ("root_scars", 0.45),
        ),
        weld_unwelded=False,
    ),
    # Minions: globally target ~4,000 tris each (preserve round rims, shields, cannon, goggles)
    DecimateJob(
        rel_path="minions/minion_melee.glb",
        target_tris=4_000,
        min_mesh_tris=18,
        preserve_patterns=(
            ("head", 1.5),
            ("eye", 2.5),
            ("face", 2.0),
            ("forged_ring", 2.8),
            ("rim", 2.4),
            ("shield", 2.0),
            ("plank", 1.8),
        ),
        weld_unwelded=True,
    ),
    DecimateJob(
        rel_path="minions/minion_melee_primal_harvest.glb",
        target_tris=4_100,
        min_mesh_tris=18,
        preserve_patterns=(
            ("head", 1.5),
            ("eye", 2.5),
            ("face", 2.0),
            ("forged_ring", 2.8),
            ("rim", 2.4),
            ("shield", 2.0),
            ("plank", 1.8),
        ),
        weld_unwelded=True,
    ),
    DecimateJob(
        rel_path="minions/minion_ranged.glb",
        target_tris=3_900,
        min_mesh_tris=18,
        preserve_patterns=(("head", 1.4), ("body", 1.3), ("elastic", 2.5), ("pouch", 1.5)),
        weld_unwelded=True,
    ),
    DecimateJob(
        rel_path="minions/minion_ranged_primal_harvest.glb",
        target_tris=4_000,
        min_mesh_tris=18,
        preserve_patterns=(("head", 1.4), ("body", 1.3), ("elastic", 2.5), ("pouch", 1.5)),
        weld_unwelded=True,
    ),
    DecimateJob(
        rel_path="minions/minion_siege.glb",
        target_tris=4_800,
        min_mesh_tris=12,
        preserve_patterns=(
            ("head", 1.8),
            ("goggle", 2.0),
            ("ear", 1.4),
            ("body", 1.3),
            ("barrel_hoop", 1.8),
            ("tub_hoop", 1.6),
            ("rim_cord", 1.6),
            ("edging", 1.6),
            ("indigo_band", 1.6),
            ("tire", 1.6),
            ("bore_interior", 1.5),
        ),
        aggressive_patterns=(
            ("stave", 0.45),
            ("rim_lashing", 0.45),
        ),
        drop_patterns=("hoop_rivet", "hub_bolt", "foot_rivet"),
        skip_collapse_patterns=("_lug",),
        min_ratio_patterns=(
            ("barrel_hoop", 0.45),
            ("tub_hoop", 0.42),
            ("rim_cord", 0.42),
            ("edging", 0.45),
            ("indigo_band", 0.45),
            ("tire", 0.45),
            ("bore_interior", 0.50),
            ("hub", 0.45),
            ("hopper", 0.50),
        ),
        min_skinned_ratio=0.26,
        weld_unwelded=True,
    ),
    DecimateJob(
        rel_path="minions/minion_siege_primal_harvest.glb",
        target_tris=5_000,
        min_mesh_tris=12,
        preserve_patterns=(
            ("head", 1.8),
            ("goggle", 2.0),
            ("ear", 1.4),
            ("body", 1.3),
            ("barrel_hoop", 1.8),
            ("tub_hoop", 1.6),
            ("rim_cord", 1.6),
            ("edging", 1.6),
            ("indigo_band", 1.6),
            ("tire", 1.6),
            ("bore_interior", 1.5),
        ),
        aggressive_patterns=(
            ("stave", 0.45),
            ("rim_lashing", 0.45),
        ),
        drop_patterns=("hoop_rivet", "hub_bolt", "foot_rivet"),
        skip_collapse_patterns=("_lug",),
        min_ratio_patterns=(
            ("barrel_hoop", 0.45),
            ("tub_hoop", 0.42),
            ("rim_cord", 0.42),
            ("edging", 0.45),
            ("indigo_band", 0.45),
            ("tire", 0.45),
            ("bore_interior", 0.50),
            ("hub", 0.45),
            ("hopper", 0.50),
        ),
        min_skinned_ratio=0.25,
        weld_unwelded=True,
    ),
)


def _read_glb_json(path: Path) -> dict:
    data = path.read_bytes()
    chunk_len = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20 : 20 + chunk_len].decode("utf-8"))


def _count_glb_tris(gltf: dict) -> int:
    total = 0
    accessors = gltf.get("accessors", [])
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "indices" in prim:
                total += accessors[prim["indices"]]["count"] // 3
            elif "POSITION" in prim.get("attributes", {}):
                total += accessors[prim["attributes"]["POSITION"]]["count"] // 3
    return total


def _glb_summary(path: Path) -> dict:
    gltf = _read_glb_json(path)
    return {
        "tris": _count_glb_tris(gltf),
        "meshes": len(gltf.get("meshes", [])),
        "materials": len(gltf.get("materials", [])),
        "images": len(gltf.get("images", [])),
        "skins": len(gltf.get("skins", [])),
        "animations": sorted(a.get("name", "") for a in gltf.get("animations", [])),
        "nodes": {n.get("name", "") for n in gltf.get("nodes", []) if n.get("name")},
        "size_kb": round(path.stat().st_size / 1024, 1),
    }


def _collect_bone_custom_shapes() -> set[bpy.types.Object]:
    shapes: set[bpy.types.Object] = set()
    for obj in bpy.data.objects:
        if obj.type == "ARMATURE" and obj.pose:
            for pb in obj.pose.bones:
                if pb.custom_shape is not None:
                    shapes.add(pb.custom_shape)
    return shapes


def _get_scene_export_objects() -> List[bpy.types.Object]:
    bone_shapes = _collect_bone_custom_shapes()
    scene_objs = set(bpy.context.scene.objects)
    # Exclude Blender glTF importer's synthetic bone display Icosphere not in scene
    return [obj for obj in bpy.context.scene.objects if obj not in bone_shapes and obj in scene_objs]


def _mesh_tri_count(mesh: bpy.types.Mesh) -> int:
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def _weld_and_mark_color_seams(obj: bpy.types.Object, color_threshold: float) -> None:
    """Weld unwelded triangle-soup vertices while marking color/material boundaries as seams."""
    mesh: bpy.types.Mesh = obj.data
    n_tris = _mesh_tri_count(mesh)
    if n_tris == 0:
        return
    # Only weld when vertices are heavily duplicated (e.g. non-indexed triangle soup: verts >= 2.2 * tris).
    if len(mesh.vertices) < n_tris * 2.1:
        return

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Merge coincident vertices; face-corner (loop) color attributes and UVs stay per-face-corner.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)

    # Mark edges where adjacent faces disagree in material, vertex color, or sharp dihedral angle
    # so Collapse Decimate preserves painted features and crisp hard-surface edges.
    color_layer = None
    if bm.loops.layers.color:
        color_layer = bm.loops.layers.color.active or next(iter(bm.loops.layers.color.values()))
    elif bm.loops.layers.float_color:
        color_layer = bm.loops.layers.float_color.active or next(iter(bm.loops.layers.float_color.values()))

    is_rigid = len(obj.vertex_groups) == 0
    sharp_angle = math.radians(52.0 if is_rigid else 72.0)

    for edge in bm.edges:
        if len(edge.link_faces) != 2:
            edge.seam = True
            continue
        f0, f1 = edge.link_faces[0], edge.link_faces[1]
        if f0.material_index != f1.material_index:
            edge.seam = True
            continue
        if edge.calc_face_angle(0.0) > sharp_angle:
            edge.smooth = False
            if is_rigid:
                edge.seam = True
        else:
            edge.smooth = True
        if color_layer is not None:
            v0, v1 = edge.verts[0], edge.verts[1]
            c_diff = 0.0
            for v in (v0, v1):
                l0 = next((lp for lp in f0.loops if lp.vert == v), None)
                l1 = next((lp for lp in f1.loops if lp.vert == v), None)
                if l0 is not None and l1 is not None:
                    col0 = l0[color_layer]
                    col1 = l1[color_layer]
                    d = max(abs(col0[0] - col1[0]), abs(col0[1] - col1[1]), abs(col0[2] - col1[2]))
                    if d > c_diff:
                        c_diff = d
            if c_diff > color_threshold:
                edge.seam = True

    for face in bm.faces:
        face.smooth = True

    bm.to_mesh(mesh)
    bm.free()
    mesh.validate(verbose=False, clean_customdata=False)
    mesh.update()


def _weight_for_mesh(name: str, job: DecimateJob) -> float:
    low = name.lower()
    w = 1.0
    for pat, mult in job.preserve_patterns:
        if pat in low:
            w = max(w, mult)
    for pat, mult in job.aggressive_patterns:
        if pat in low:
            w = min(w, mult)
    return w


def _compute_mesh_ratios(
    mesh_objs: Sequence[bpy.types.Object],
    job: DecimateJob,
) -> Dict[bpy.types.Object, float]:
    """Solve a per-mesh decimation ratio map so total triangles closely hit job.target_tris."""
    counts: Dict[bpy.types.Object, int] = {}
    weights: Dict[bpy.types.Object, float] = {}
    min_tris_map: Dict[bpy.types.Object, int] = {}
    min_ratio_map: Dict[bpy.types.Object, float] = {}
    skip_map: Dict[bpy.types.Object, bool] = {}
    total_before = 0
    for obj in mesh_objs:
        t = _mesh_tri_count(obj.data)
        low = obj.name.lower()
        is_skip = any(p in low for p in job.skip_collapse_patterns)
        is_skinned = len(obj.vertex_groups) > 0
        min_r = job.min_skinned_ratio if is_skinned else 0.0
        for pat, mr in job.min_ratio_patterns:
            if pat in low:
                min_r = max(min_r, mr)
        counts[obj] = t
        weights[obj] = _weight_for_mesh(obj.name, job)
        min_tris_map[obj] = job.min_mesh_tris
        min_ratio_map[obj] = min_r
        skip_map[obj] = is_skip
        total_before += t

    if total_before <= job.target_tris:
        return {obj: 1.0 for obj in mesh_objs}

    def ratio_for(obj: bpy.types.Object, scale: float) -> float:
        t = counts[obj]
        floor_tris = min_tris_map[obj]
        if skip_map[obj] or t <= floor_tris:
            return 1.0
        return max(floor_tris / t, min_ratio_map[obj], min(1.0, scale * weights[obj]))

    def predict(scale: float) -> float:
        return sum(counts[obj] * ratio_for(obj, scale) for obj in mesh_objs)

    lo, hi = 0.01, 2.0
    for _ in range(36):
        mid = 0.5 * (lo + hi)
        if predict(mid) > job.target_tris:
            hi = mid
        else:
            lo = mid

    scale = 0.5 * (lo + hi)
    return {obj: ratio_for(obj, scale) for obj in mesh_objs}


def _apply_planar_pass(obj: bpy.types.Object) -> None:
    """Dissolve coplanar flat triangles on rigid hard-surface parts with zero silhouette change."""
    if len(obj.vertex_groups) > 0:
        return
    mesh: bpy.types.Mesh = obj.data
    if _mesh_tri_count(mesh) <= 16:
        return

    mod = obj.modifiers.new(name="__Planar", type="DECIMATE")
    mod.decimate_type = "DISSOLVE"
    mod.angle_limit = math.radians(5.0)
    delimit = {"MATERIAL", "SHARP"}
    if len(mesh.uv_layers) > 0:
        delimit.add("UV")
    if len(mesh.color_attributes) > 0 or len(mesh.uv_layers) > 0:
        delimit.add("SEAM")
    mod.delimit = delimit

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    tri_mod = obj.modifiers.new(name="__Tri", type="TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=tri_mod.name)
    mesh.validate(verbose=False, clean_customdata=False)


def _apply_decimate(obj: bpy.types.Object, ratio: float) -> None:
    if ratio >= 0.995:
        return
    mesh: bpy.types.Mesh = obj.data
    if _mesh_tri_count(mesh) <= 4:
        return

    # Save and temporarily disable armature modifiers so decimate evaluates in bind pose!
    arm_states: List[Tuple[bpy.types.Modifier, bool]] = []
    for mod in obj.modifiers:
        if mod.type == "ARMATURE":
            arm_states.append((mod, mod.show_viewport))
            mod.show_viewport = False

    mod = obj.modifiers.new(name="__Decimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    delimit = {"MATERIAL"}
    if len(mesh.uv_layers) > 0:
        delimit.add("UV")
    if len(mesh.color_attributes) > 0 or len(mesh.uv_layers) > 0:
        delimit.add("SEAM")
    if len(obj.vertex_groups) == 0:
        delimit.add("SHARP")
    mod.delimit = delimit

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    while obj.modifiers[0] != mod:
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)

    for arm_mod, prev in arm_states:
        arm_mod.show_viewport = prev

    # Clean any degenerate loops/faces produced by collapse and normalize skin weights
    mesh.validate(verbose=False, clean_customdata=False)
    if len(obj.vertex_groups) > 0:
        # Ensure smooth shading on organic skinned parts
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
        bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    mesh.update()


def _prepare_nla_for_export(objects: Sequence[bpy.types.Object]) -> None:
    """Clear active action when matching NLA tracks already exist so glTF NLA_TRACKS export stays exact."""
    for obj in objects:
        ad = obj.animation_data
        if ad is None:
            continue
        if ad.nla_tracks and ad.action is not None:
            ad.action = None


def _export_glb_atomic(output_path: Path, objects: Sequence[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    with tempfile.TemporaryDirectory(prefix="decimate-glb-", dir=output_path.parent) as tmp_dir:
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
            export_all_vertex_colors=True,
            export_active_vertex_color_when_no_material=True,
        )
        if "FINISHED" not in result:
            raise RuntimeError(f"glTF export failed for {output_path}")
        staged.replace(output_path)


def _render_preview(glb_path: Path, png_path: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    # Force every animated object into the 'idle' pose at frame 1 so before/after match exactly
    idle_action = bpy.data.actions.get("idle")
    for obj in bpy.data.objects:
        ad = obj.animation_data
        if ad is None:
            continue
        if idle_action is not None:
            for track in ad.nla_tracks:
                track.mute = track.name != "idle"
            ad.action = None
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    bone_shapes = _collect_bone_custom_shapes()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in bone_shapes]

    # Compute world bounds
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for obj in meshes:
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)

    center = 0.5 * (mins + maxs)
    size = maxs - mins
    radius = max(size.x, size.y, size.z, 0.5) * 0.55

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.12, 0.14, 0.18, 1.0)
        bg.inputs[1].default_value = 0.9

    # Key + rim lights
    key_data = bpy.data.lights.new("Key", type="SUN")
    key_data.energy = 3.2
    key_obj = bpy.data.objects.new("Key", key_data)
    scene.collection.objects.link(key_obj)
    key_obj.rotation_euler = (math.radians(48), math.radians(15), math.radians(-35))

    fill_data = bpy.data.lights.new("Fill", type="SUN")
    fill_data.energy = 1.4
    fill_obj = bpy.data.objects.new("Fill", fill_data)
    scene.collection.objects.link(fill_obj)
    fill_obj.rotation_euler = (math.radians(60), math.radians(-20), math.radians(140))

    # Front-3/4 camera
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_pos = center + Vector((radius * 1.4, -radius * 3.0, radius * 0.85))
    cam_obj.location = cam_pos
    direction = (center - cam_pos).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(png_path)
    bpy.ops.render.render(write_still=True)


def process_job(job: DecimateJob, render_dir: Optional[Path]) -> None:
    target_path = MODELS_DIR / job.rel_path
    backup_path = target_path.with_name(f"{target_path.name}.old")

    if not backup_path.is_file():
        shutil.copy2(target_path, backup_path)

    before = _glb_summary(backup_path)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(backup_path))
    bpy.context.view_layer.update()

    export_objs = _get_scene_export_objects()
    if job.drop_patterns:
        kept: List[bpy.types.Object] = []
        for obj in export_objs:
            if (
                obj.type == "MESH"
                and len(obj.vertex_groups) == 0
                and len(obj.children) == 0
                and any(p in obj.name.lower() for p in job.drop_patterns)
            ):
                bpy.data.objects.remove(obj, do_unlink=True)
            else:
                kept.append(obj)
        export_objs = kept
    mesh_objs = [o for o in export_objs if o.type == "MESH"]

    # Ensure unique mesh datablocks before editing so shared datablocks aren't decimated twice
    seen_data = set()
    for obj in mesh_objs:
        if obj.data in seen_data:
            obj.data = obj.data.copy()
        seen_data.add(obj.data)

    if job.weld_unwelded:
        for obj in mesh_objs:
            _weld_and_mark_color_seams(obj, job.color_seam_threshold)

    for obj in mesh_objs:
        _apply_planar_pass(obj)

    ratios = _compute_mesh_ratios(mesh_objs, job)
    for obj in mesh_objs:
        _apply_decimate(obj, ratios[obj])

    # Second calibration pass if color/UV seams prevented reaching within 15% of target
    cur_tris = sum(_mesh_tri_count(o.data) for o in mesh_objs)
    if cur_tris > job.target_tris * 1.15:
        ratios2 = _compute_mesh_ratios(mesh_objs, job)
        for obj in mesh_objs:
            _apply_decimate(obj, ratios2[obj])

    for obj in mesh_objs:
        obj.data.validate(verbose=False, clean_customdata=False)

    _prepare_nla_for_export(export_objs)
    _export_glb_atomic(target_path, export_objs)

    after = _glb_summary(target_path)

    # Validate critical invariants
    if before["animations"] != after["animations"]:
        raise RuntimeError(
            f"{job.rel_path}: animation mismatch! before={before['animations']} after={after['animations']}"
        )
    if before["images"] != after["images"]:
        raise RuntimeError(
            f"{job.rel_path}: image count mismatch! before={before['images']} after={after['images']}"
        )
    if before["skins"] != after["skins"]:
        raise RuntimeError(
            f"{job.rel_path}: skin count mismatch! before={before['skins']} after={after['skins']}"
        )

    print(
        f"[decimate] {job.rel_path:42s} | "
        f"tris: {before['tris']:6d} -> {after['tris']:5d} ({after['tris']/before['tris']*100:4.1f}%) | "
        f"size: {before['size_kb']:6.1f}KB -> {after['size_kb']:6.1f}KB | "
        f"anims={len(after['animations'])} imgs={after['images']} skins={after['skins']}"
    )

    if render_dir is not None:
        render_dir.mkdir(parents=True, exist_ok=True)
        stem = target_path.stem
        _render_preview(backup_path, render_dir / f"{stem}_before.png")
        _render_preview(target_path, render_dir / f"{stem}_after.png")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render-dir", type=str, default=None)
    parser.add_argument("--only", nargs="*", default=None)
    args = parser.parse_args(argv)
    render_dir = Path(args.render_dir) if args.render_dir else None

    for job in JOBS:
        if args.only and not any(k in job.rel_path for k in args.only):
            continue
        process_job(job, render_dir)


if __name__ == "__main__":
    main()
