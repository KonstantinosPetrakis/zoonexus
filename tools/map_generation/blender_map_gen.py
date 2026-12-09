# -*- coding: utf-8 -*-
"""
Zoonexus - Harvest Valley 3D Map Generator & Exporter for Blender 5.2.2
Builds the three-level arena in the 'HarvestValley' collection from VIA regions,
terrain textures, and reusable props, then exports:
  - Visual 3D scene: packages/client/public/models/harvest_valley.glb
  - Authoritative server data: packages/shared/src/map/data/harvest_valley.json
"""

bl_info = {
    "name": "Zoonexus Map Generator (Harvest Valley)",
    "author": "Zoonexus Pipeline",
    "version": (1, 0, 0),
    "blender": (5, 2, 0),
    "location": "View3D > Sidebar (N) > Zoonexus",
    "description": "Generate the dressed Harvest Valley arena and export its GLB and gameplay map",
    "category": "Import-Export",
}

import argparse
import json
import math
import os
import random
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import bpy
import bmesh
from bpy.props import StringProperty
from bpy.types import Operator, Panel, PropertyGroup
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

# =============================================================================
# 1. CONSTANTS & COORDINATE SYSTEM
# =============================================================================

COLLECTION_NAME = "HarvestValley"
MAP_DIRECTORY = Path(__file__).resolve().parent
TEXTURE_DIRECTORY = MAP_DIRECTORY / "textures" / "harvest_valley"
PROP_DIRECTORY = MAP_DIRECTORY / "harvest_valley"

if str(MAP_DIRECTORY) not in sys.path:
    sys.path.insert(0, str(MAP_DIRECTORY))
from arena_dressing import (
    APIARY_VIGNETTE, CAMP_VIGNETTES, FARM_VIGNETTE, MARKET_VIGNETTE, MILL_VIGNETTE,
    PLAZA_VIGNETTE, SUPPLY_VIGNETTE, VignetteAnchor, dress_jungle_paths, place_vignette,
)
from terrain_texture_bake import TERRAIN_BLENDS, bake_terrain_maps

CANVAS_WIDTH = 1920.0
CANVAS_HEIGHT = 1080.0
ORIGIN_X = 960.0
ORIGIN_Y = 540.0
SCALE = 0.20663404  # 380m / 1839px

# Elevation Heights (Blender Z = Game Visual Elevation Y)
FLOOR_1_HEIGHT = 0.0
FLOOR_2_HEIGHT = 3.0
FLOOR_3_HEIGHT = 6.0

# Extrusion Specifications
FOUNDATION_SIZE_X = 380.0
FOUNDATION_SIZE_Y = 220.0
FOUNDATION_THICKNESS = 2.0
FOUNDATION_Z_CENTER = -1.0  # Top surface sits flush at Z = 0.0m

CLIFF_HEIGHT = 4.5  # Jungle & lane rock monoliths (0.0m -> 4.5m)
BASE_WALL_TOP_Z = 6.5  # Base walls rise 3.5m above Layer 2 (3.0m)
SPAWN_WALL_TOP_Z = 9.0  # Spawn walls rise 3.0m above Layer 3 (6.0m)
BORDER_WALL_THICKNESS = 3.8  # Perimeter boundary ribbon thickness (3.5m - 4.0m)
BORDER_RETAINING_HEIGHT = 1.1

DEFAULT_GLB_REL_PATH = "packages/client/public/models/harvest_valley.glb"
DEFAULT_JSON_REL_PATH = "packages/shared/src/map/data/harvest_valley.json"


# =============================================================================
# 2. VIA JSON FILE CONFIGURATION
# =============================================================================

DEFAULT_VIA_JSON_NAME = "harvest_valley_labels.json"
DEFAULT_VIA_DATA: Dict[str, Any] = {}


# =============================================================================
# 3. COORDINATE MATH & GEOMETRY HELPERS
# =============================================================================


def pixel_to_world_2d(px: float, py: float) -> Tuple[float, float]:
    """
    Transforms 1920x1080 pixel coordinates into Blender/Game planar coordinates:
      world_x = (pixel_x - 960.0) * SCALE   -> Game X (West < 0, East > 0)
      world_y = -(pixel_y - 540.0) * SCALE  -> Blender Y = Game 2.5D planar Z (North > 0, South < 0)
    """
    wx = (float(px) - ORIGIN_X) * SCALE
    wy = -(float(py) - ORIGIN_Y) * SCALE
    return wx, wy


def r2(val: float) -> float:
    return round(float(val), 2)


def extract_world_points_2d(shape_attr: Dict[str, Any]) -> List[Vector]:
    """
    Extracts 2D world-space vertices (Vector(x, y)) from a VIA shape_attributes dict.
    Supports 'polygon', 'polyline', 'rect', and 'circle'.
    Removes duplicate consecutive points and closing duplicate vertex.
    """
    shape_name = shape_attr.get("name", "polygon")
    raw_pts: List[Tuple[float, float]] = []

    if shape_name in ("polygon", "polyline"):
        xs = shape_attr.get("all_points_x", [])
        ys = shape_attr.get("all_points_y", [])
        for px, py in zip(xs, ys):
            raw_pts.append(pixel_to_world_2d(px, py))
    elif shape_name == "rect":
        x = float(shape_attr.get("x", 0.0))
        y = float(shape_attr.get("y", 0.0))
        w = float(shape_attr.get("width", 10.0))
        h = float(shape_attr.get("height", 10.0))
        for px, py in [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]:
            raw_pts.append(pixel_to_world_2d(px, py))
    elif shape_name == "circle":
        cx = float(shape_attr.get("cx", 0.0))
        cy = float(shape_attr.get("cy", 0.0))
        r = float(shape_attr.get("r", 10.0))
        segments = 16
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            raw_pts.append(
                pixel_to_world_2d(cx + r * math.cos(ang), cy + r * math.sin(ang))
            )

    # Deduplicate consecutive points
    cleaned: List[Vector] = []
    for wx, wy in raw_pts:
        v = Vector((wx, wy))
        if not cleaned or (v - cleaned[-1]).length > 1e-3:
            cleaned.append(v)

    # Remove closing duplicate point if polygon loops back to start
    if len(cleaned) > 2 and (cleaned[0] - cleaned[-1]).length <= 1e-3:
        cleaned.pop()

    return cleaned


def compute_centroid_and_radius(pts: List[Vector]) -> Tuple[Vector, float]:
    if not pts:
        return Vector((0.0, 0.0)), 1.0
    cx = sum(p.x for p in pts) / len(pts)
    cy = sum(p.y for p in pts) / len(pts)
    center = Vector((cx, cy))
    radius = max((p - center).length for p in pts) if len(pts) > 1 else 1.5
    return center, max(radius, 0.5)


def compute_box_2d(pts: List[Vector], pad: float = 0.0) -> Dict[str, Dict[str, float]]:
    if not pts:
        return {"min": {"x": 0.0, "z": 0.0}, "max": {"x": 0.0, "z": 0.0}}
    min_x = min(p.x for p in pts) - pad
    max_x = max(p.x for p in pts) + pad
    min_z = min(p.y for p in pts) - pad
    max_z = max(p.y for p in pts) + pad
    return {
        "min": {"x": r2(min_x), "z": r2(min_z)},
        "max": {"x": r2(max_x), "z": r2(max_z)},
    }


def point_to_polygon_min_dist(pt: Vector, poly: List[Vector]) -> float:
    if not poly:
        return float("inf")
    best = float("inf")
    n = len(poly)
    for i in range(n):
        a = poly[i]
        b = poly[(i + 1) % n]
        ab = b - a
        ab_len_sq = ab.length_squared
        if ab_len_sq < 1e-8:
            d = (pt - a).length
        else:
            t = max(0.0, min(1.0, (pt - a).dot(ab) / ab_len_sq))
            proj = a + t * ab
            d = (pt - proj).length
        if d < best:
            best = d
    return best


def is_point_inside_polygon_2d(pt: Vector, poly: List[Vector]) -> bool:
    """Ray-casting point-in-polygon test in 2D."""
    n = len(poly)
    if n < 3:
        return False
    inside = False
    j = n - 1
    for i in range(n):
        pi = poly[i]
        pj = poly[j]
        if ((pi.y > pt.y) != (pj.y > pt.y)) and (
            pt.x < (pj.x - pi.x) * (pt.y - pi.y) / (pj.y - pi.y + 1e-12) + pi.x
        ):
            inside = not inside
        j = i
    return inside


# =============================================================================
# 4. BLENDER 5.2.2 MATERIAL & COLLECTION MANAGEMENT
# =============================================================================

MATERIAL_PALETTE: Dict[
    str, Tuple[Tuple[float, float, float, float], float, float, float]
] = {
    "Mat_CreekWater": ((0.038, 0.105, 0.098, 1.0), 0.28, 0.0, 0.15),
}

TERRAIN_MATERIALS = {
    # Texture directory, repeat in meters, albedo tint, normal strength
    "Mat_Foundation": ("hv_jungle_loam", 6.0, (0.66, 0.75, 0.74), 0.35),
    "Mat_JungleGround": ("hv_jungle_loam", 6.0, (0.92, 1.0, 0.94), 0.45),
    "Mat_TopLane": ("hv_lane_dirt", 6.0, (1.0, 0.97, 0.92), 0.42),
    "Mat_BottomLane": ("hv_lane_cobble", 5.0, (0.97, 0.95, 0.90), 0.55),
    "Mat_BlueBaseL2": ("hv_base_flagstone", 6.0, (0.73, 0.88, 1.0), 0.58),
    "Mat_RedBaseL2": ("hv_base_flagstone", 6.0, (1.0, 0.83, 0.80), 0.58),
    "Mat_BlueSpawnL3": ("hv_spawn_dressed_stone", 6.0, (0.74, 0.90, 1.0), 0.55),
    "Mat_RedSpawnL3": ("hv_spawn_dressed_stone", 6.0, (1.0, 0.84, 0.81), 0.55),
    "Mat_RampMasonry": ("hv_retaining_masonry", 4.0, (0.70, 0.74, 0.76), 0.58),
    "Mat_BlueRampPaving": ("hv_spawn_dressed_stone", 6.0, (0.76, 0.84, 0.91), 0.55),
    "Mat_RedRampPaving": ("hv_spawn_dressed_stone", 6.0, (0.94, 0.80, 0.72), 0.55),
    "Mat_RampCoping": ("hv_spawn_dressed_stone", 5.0, (0.98, 0.93, 0.82), 0.50),
    "Mat_CliffRock": ("hv_cliff_strata", 5.0, (0.76, 0.85, 0.80), 0.63),
    "Mat_BorderWall": ("hv_retaining_masonry", 5.0, (0.71, 0.76, 0.73), 0.58),
    "Mat_CropSoil": ("hv_crop_soil", 6.0, (0.96, 0.97, 0.91), 0.36),
    "Mat_CampStraw": ("hv_camp_straw", 5.0, (1.0, 0.96, 0.86), 0.41),
    "Mat_CampClay": ("hv_camp_clay", 5.0, (0.98, 0.94, 0.89), 0.45),
    "Mat_CampLitter": ("hv_camp_litter", 5.0, (0.95, 1.0, 0.92), 0.43),
    "Mat_CreekSilt": ("hv_creek_silt", 4.0, (0.72, 0.93, 0.91), 0.42),
    "Mat_WetStone": ("hv_wet_flagstone", 4.0, (0.80, 0.95, 0.94), 0.57),
    "Mat_Vilemaw": ("hv_boss_trampled_wheat", 6.0, (0.96, 0.98, 0.85), 0.45),
}

WALL_FACE_MATERIALS = {"Mat_CliffRock", "Mat_BorderWall", "Mat_RampMasonry"}


def terrain_uv(material: str, u: float, v: float) -> tuple[float, float]:
    if material == "Mat_CreekWater":
        return (u / 4.0, v / 4.0)
    texture_id, repeat, _, _ = TERRAIN_MATERIALS[material]
    blend = TERRAIN_BLENDS.get(texture_id)
    columns = blend.columns if blend else 1
    return (u / (repeat * columns), v / repeat)


def image_node(nodes, path: Path, *, color_data: bool = False):
    if not path.is_file():
        raise RuntimeError(f"Missing terrain texture: {path}")
    texture = nodes.new("ShaderNodeTexImage")
    texture.image = bpy.data.images.load(str(path), check_existing=True)
    texture.image.colorspace_settings.name = "sRGB" if color_data else "Non-Color"
    return texture


def color_multiply(nodes, links, source, multiplier):
    multiply = nodes.new("ShaderNodeMix")
    multiply.data_type = "RGBA"
    multiply.blend_type = "MULTIPLY"
    multiply.inputs[0].default_value = 1.0
    color_inputs = [socket for socket in multiply.inputs if socket.type == "RGBA"]
    links.new(source, color_inputs[0])
    if isinstance(multiplier, tuple):
        color_inputs[1].default_value = multiplier
    else:
        links.new(multiplier, color_inputs[1])
    return next(socket for socket in multiply.outputs if socket.type == "RGBA")


def build_terrain_image(name: str, path: Path, *, color_data: bool) -> bpy.types.Image:
    """Load a terrain texture at its original authored resolution."""
    existing = bpy.data.images.get(name)
    if existing is not None:
        return existing

    src = bpy.data.images.load(str(path), check_existing=False)
    src.name = name
    src.colorspace_settings.name = "sRGB" if color_data else "Non-Color"
    src.pack()
    return src


def build_packed_orm_image(texture_id: str, folder: Path) -> bpy.types.Image:
    """Combine ao.png (R) and roughness.png (G) into a single full-resolution glTF ORM image."""
    import numpy as np

    orm_name = f"{texture_id}_orm"
    existing = bpy.data.images.get(orm_name)
    if existing is not None:
        return existing

    ao_path = folder / "ao.png"
    rough_path = folder / "roughness.png"
    if not ao_path.is_file() or not rough_path.is_file():
        raise RuntimeError(f"Missing terrain texture in {folder}")

    ao_img = bpy.data.images.load(str(ao_path), check_existing=False)
    rough_img = bpy.data.images.load(str(rough_path), check_existing=False)
    ao_img.colorspace_settings.name = "Non-Color"
    rough_img.colorspace_settings.name = "Non-Color"
    try:
        w, h = rough_img.size
        rough_px = np.empty((h, w, 4), dtype=np.float32)
        rough_img.pixels.foreach_get(rough_px.ravel())

        aw, ah = ao_img.size
        ao_px = np.empty((ah, aw, 4), dtype=np.float32)
        ao_img.pixels.foreach_get(ao_px.ravel())
        ao_channel = ao_px[:, :, 0] if (aw, ah) == (w, h) else np.ones((h, w), dtype=np.float32)

        orm_px = np.zeros((h, w, 4), dtype=np.float32)
        orm_px[:, :, 0] = ao_channel
        orm_px[:, :, 1] = rough_px[:, :, 0]
        orm_px[:, :, 3] = 1.0

        orm_img = bpy.data.images.new(orm_name, width=w, height=h, alpha=False)
        orm_img.colorspace_settings.name = "Non-Color"
        orm_img.pixels.foreach_set(orm_px.ravel())
        orm_img.update()
        orm_img.pack()
        return orm_img
    finally:
        if ao_img.users == 0:
            bpy.data.images.remove(ao_img)
        if rough_img.users == 0:
            bpy.data.images.remove(rough_img)


def terrain_source_images(texture_id: str) -> tuple[bpy.types.Image, ...]:
    folder = TEXTURE_DIRECTORY / texture_id
    return (
        build_terrain_image(f"{texture_id}_albedo", folder / "albedo.png", color_data=True),
        build_terrain_image(f"{texture_id}_normal", folder / "normal.png", color_data=False),
        build_packed_orm_image(texture_id, folder),
    )


def get_or_create_material(mat_key: str) -> bpy.types.Material:
    mat = bpy.data.materials.get(mat_key)
    if mat is not None:
        return mat

    mat = bpy.data.materials.new(name=mat_key)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if mat_key in TERRAIN_MATERIALS:
        texture_id, _, tint, normal_strength = TERRAIN_MATERIALS[mat_key]
        recipe = TERRAIN_BLENDS.get(texture_id)
        images = terrain_source_images(texture_id)
        if recipe is not None:
            accent = terrain_source_images(recipe.accent) if recipe.accent else ()
            images = bake_terrain_maps(texture_id, images, terrain_source_images(recipe.detail), recipe, accent=accent)
        albedo_image, normal_image, orm_image = images
        albedo = nodes.new("ShaderNodeTexImage")
        albedo.image = albedo_image
        tinted = color_multiply(nodes, links, albedo.outputs["Color"], (*tint, 1.0))
        links.new(tinted, bsdf.inputs["Base Color"])

        orm_tex = nodes.new("ShaderNodeTexImage")
        orm_tex.image = orm_image
        sep = nodes.new("ShaderNodeSeparateColor")
        links.new(orm_tex.outputs["Color"], sep.inputs["Color"])
        links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])

        normal = nodes.new("ShaderNodeNormalMap")
        normal.inputs["Strength"].default_value = normal_strength
        norm_tex = nodes.new("ShaderNodeTexImage")
        norm_tex.image = normal_image
        links.new(norm_tex.outputs["Color"], normal.inputs["Color"])
        links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
        settings = nodes.new("ShaderNodeGroup")
        settings.node_tree = bpy.data.node_groups.get("glTF Material Output")
        if not settings.node_tree:
            settings.node_tree = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
            settings.node_tree.interface.new_socket("Occlusion", socket_type="NodeSocketFloat")
        links.new(sep.outputs["Red"], settings.inputs["Occlusion"])
        return mat

    rgba, roughness, metallic, emission = MATERIAL_PALETTE[mat_key]
    mat.diffuse_color = rgba
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Emission Color"].default_value = rgba
    bsdf.inputs["Emission Strength"].default_value = emission
    if mat_key == "Mat_CreekWater":
        normal = nodes.new("ShaderNodeNormalMap")
        normal.inputs["Strength"].default_value = 0.20
        silt = image_node(nodes, TEXTURE_DIRECTORY / "hv_creek_silt" / "normal.png")
        links.new(silt.outputs["Color"], normal.inputs["Color"])
        links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def reset_harvest_valley_collection(
    context: bpy.types.Context,
) -> bpy.types.Collection:
    """
    Clears existing objects inside 'HarvestValley' collection (or creates it)
    and purges orphaned meshes from previous runs.
    """
    col = bpy.data.collections.get(COLLECTION_NAME)
    if col is None:
        col = bpy.data.collections.new(COLLECTION_NAME)
        context.scene.collection.children.link(col)
    else:
        if col.name not in context.scene.collection.children:
            context.scene.collection.children.link(col)

    # Remove previous objects in collection
    meshes = {obj.data for obj in col.objects if obj.type == "MESH"}
    lights = {obj.data for obj in col.objects if obj.type == "LIGHT"}
    for obj in list(col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in meshes:
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for light in lights:
        if light.users == 0:
            bpy.data.lights.remove(light)

    return col


def finalize_bmesh_object(
    bm: bmesh.types.BMesh,
    name: str,
    collection: bpy.types.Collection,
    mat_key: str,
    location: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    cap_material: str = "",
    extra_materials: tuple[str, ...] = (),
) -> bpy.types.Object:
    """
    Converts a BMesh into a Blender Object without any bpy.ops calls and links
    it directly to the 'HarvestValley' collection.
    """
    materials = (mat_key, *extra_materials)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    origin = Vector(location)
    if mat_key in TERRAIN_MATERIALS or mat_key == "Mat_CreekWater":
        uv_layer = bm.loops.layers.uv.verify()
        wall_random = random.Random(name)
        wall_scale = wall_random.uniform(0.88, 1.10)
        wall_phase = wall_random.uniform(0.0, 5.0)
        for face in bm.faces:
            material = cap_material if cap_material and face.normal.z > 0.9 else materials[face.material_index]
            wall_axis = None
            if material in WALL_FACE_MATERIALS and abs(face.normal.z) < 0.45:
                wall_axis = Vector((-face.normal.y, face.normal.x, 0.0)).normalized()
            for loop in face.loops:
                position = loop.vert.co + origin
                x, y, z = position
                if abs(face.normal.z) >= 0.45:
                    uv = (x, y)
                elif wall_axis is not None:
                    uv = (position.dot(wall_axis) * wall_scale + wall_phase, z)
                elif abs(face.normal.x) > abs(face.normal.y):
                    uv = (y, z)
                else:
                    uv = (x, z)
                loop[uv_layer].uv = terrain_uv(material, *uv)
    if mat_key in TERRAIN_MATERIALS or mat_key == "Mat_CreekWater":
        bmesh.ops.triangulate(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = origin
    for material in materials:
        mesh.materials.append(get_or_create_material(material))
    collection.objects.link(obj)
    return obj


# =============================================================================
# 5. PURE BMESH PROCEDURAL GEOMETRY BUILDERS
# =============================================================================


def create_foundation_slab(
    name: str,
    collection: bpy.types.Collection,
    size_x: float,
    size_y: float,
    thickness: float,
    z_center: float,
    mat_key: str,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(
        bm,
        vec=Vector((size_x, size_y, thickness)),
        verts=bm.verts,
    )
    return finalize_bmesh_object(
        bm, name, collection, mat_key, location=(0.0, 0.0, z_center)
    )


def create_polygon_prism(
    name: str,
    pts_2d: List[Vector],
    z_bottom: float,
    z_top: float,
    collection: bpy.types.Collection,
    mat_key: str,
    *, cap_material: str = "", bevel: float = 0.0,
) -> Optional[bpy.types.Object]:
    """
    Tessellates a closed 2D polygon (concave or convex) and builds a solid
    watertight 3D prism between z_bottom and z_top using pure bmesh.
    """
    if len(pts_2d) < 3:
        return None

    loop_3d = [Vector((p.x, p.y, 0.0)) for p in pts_2d]
    tris = tessellate_polygon([loop_3d])
    if not tris:
        return None

    bm = bmesh.new()
    n = len(pts_2d)
    bot_verts = [bm.verts.new((p.x, p.y, z_bottom)) for p in pts_2d]
    top_verts = [bm.verts.new((p.x, p.y, z_top)) for p in pts_2d]
    bm.verts.ensure_lookup_table()

    # Top and bottom triangulated caps
    for i0, i1, i2 in tris:
        if len({i0, i1, i2}) < 3:
            continue
        try:
            bm.faces.new((top_verts[i0], top_verts[i1], top_verts[i2]))
        except ValueError:
            pass
        try:
            bm.faces.new((bot_verts[i2], bot_verts[i1], bot_verts[i0]))
        except ValueError:
            pass

    # Perimeter side quads
    for i in range(n):
        nxt = (i + 1) % n
        try:
            bm.faces.new((bot_verts[i], bot_verts[nxt], top_verts[nxt], top_verts[i]))
        except ValueError:
            pass

    if bevel:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        edges = [edge for edge in bm.edges if edge.is_manifold and edge.calc_face_angle() > 0.35]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)

    obj = finalize_bmesh_object(bm, name, collection, mat_key, cap_material=cap_material)
    if cap_material:
        obj.data.materials.append(get_or_create_material(cap_material))
        for face in obj.data.polygons:
            if face.normal.z > 0.9:
                face.material_index = 1
    return obj


def describe_ramp(
    name: str,
    pts_2d: List[Vector],
    upper_platform_pts: List[Vector],
    fallback_high_target: Vector,
    floor_start: int,
    floor_end: int,
    height_start: float,
    height_end: float,
) -> Dict[str, Any]:
    """Find the lower and upper entries for a ramp footprint."""

    # Rank vertices by proximity to the upper platform polygon (or fallback target)
    scored: List[Tuple[float, int]] = []
    for idx, pt in enumerate(pts_2d):
        if upper_platform_pts:
            dist = point_to_polygon_min_dist(pt, upper_platform_pts)
        else:
            dist = (pt - fallback_high_target).length
        scored.append((dist, idx))
    scored.sort(key=lambda item: item[0])

    # Closest 2 vertices form the high edge (entryPointB), remaining form low edge (entryPointA)
    high_indices = {scored[0][1], scored[1][1]}
    high_pts = [pts_2d[i] for i in range(len(pts_2d)) if i in high_indices]
    low_pts = [pts_2d[i] for i in range(len(pts_2d)) if i not in high_indices]
    entry_b = sum(high_pts, Vector((0.0, 0.0))) / len(high_pts)
    entry_a = sum(low_pts, Vector((0.0, 0.0))) / len(low_pts)

    return {
        "id": name,
        "floorStart": floor_start,
        "floorEnd": floor_end,
        "heightStart": r2(height_start),
        "heightEnd": r2(height_end),
        "entryPointA": {"x": r2(entry_a.x), "z": r2(entry_a.y)},
        "entryPointB": {"x": r2(entry_b.x), "z": r2(entry_b.y)},
        "polygon": [{"x": r2(p.x), "z": r2(p.y)} for p in pts_2d],
    }


def split_ramp_courses(mesh: bmesh.types.BMesh, entry: Vector, along: Vector, offsets: list[float]) -> None:
    if not along.length_squared:
        return
    for offset in offsets:
        bmesh.ops.bisect_plane(
            mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces], dist=1e-5,
            plane_co=(entry + along * offset).to_3d(), plane_no=along.to_3d(),
        )


def add_ramp_stone(
    mesh: bmesh.types.BMesh, polygon: list[Vector], elevation: Callable[[Vector], float],
    profile: tuple[tuple[float, float], ...], material_index: int,
    *, nosing_material: int | None = None,
) -> None:
    center = sum(polygon, Vector((0.0, 0.0))) / len(polygon)
    rings = []
    for level, (inset, height) in enumerate(profile):
        ring = []
        for corner, point in enumerate(polygon):
            xy = point.lerp(center, inset)
            if nosing_material is not None and level == len(profile) - 1 and corner < 2:
                # The leading chamfer remains visible looking down either stair orientation.
                xy = xy.lerp(polygon[3 - corner], 0.16)
            ring.append(mesh.verts.new((*xy, elevation(xy) + height)))
        rings.append(ring)
    mesh.faces.new(rings[0][::-1]).material_index = material_index
    mesh.faces.new(rings[-1]).material_index = material_index
    for level, (lower, upper) in enumerate(zip(rings, rings[1:])):
        for i in range(len(lower)):
            previous = i - 1
            face = mesh.faces.new((lower[previous], lower[i], upper[i], upper[previous]))
            edge_material = nosing_material if i == 1 and level == len(rings) - 2 else None
            face.material_index = material_index if edge_material is None else edge_material


def add_ramp_sidewalls(
    mesh: bmesh.types.BMesh, polygon: list[Vector], entry: Vector, crest: Vector,
    elevation: Callable[[Vector], float], *, ceremonial: bool,
) -> None:
    edges = list(zip(polygon, polygon[1:] + polygon[:1]))
    # Decorate the two sides of a four-corner ramp while keeping both landings open.
    if len(edges) != 4:
        return
    lower_end, upper_end = (
        min(range(len(edges)), key=lambda i: ((edges[i][0] + edges[i][1]) * 0.5 - point).length_squared)
        for point in (entry, crest)
    )
    winding = math.copysign(1, sum(a.cross(b) for a, b in edges))
    for i, (a, b) in enumerate(edges):
        side = b - a
        length = side.length
        if i in (lower_end, upper_end) or length <= 2.4:
            continue
        along = side / length
        outward = Vector((along.y, -along.x)) * winding
        # Set the first block back from each mouth. The wall sits outside the walkable footprint.
        start = a + along * 1.05 + outward * 0.04
        span = length - 2.1
        block_count = math.ceil(span / (1.90 if ceremonial else 2.40))
        stride = span / block_count
        for block in range(block_count):
            front = start + along * (block * stride)
            back = front + along * (stride - 0.055)
            outer_edge = outward * (1.02 if ceremonial else 0.87)
            footprint = [front, back, back + outer_edge, front + outer_edge]
            midpoint_height = elevation(front.lerp(back, 0.5))

            def level(_point: Vector) -> float:
                return midpoint_height

            shoulder = 0.60 if ceremonial else 0.46
            add_ramp_stone(mesh, footprint, level,
                           ((-0.30, -0.66), (0.0, -0.15), (0.0, shoulder - 0.10), (0.13, shoulder)), 0)
            add_ramp_stone(mesh, footprint, level,
                           ((-0.08, shoulder - 0.04), (-0.08, shoulder + 0.13), (0.07, shoulder + 0.19)), 2)


def order_ramp_quad(
    polygon: list[Vector], entry: Vector
) -> Optional[Tuple[Vector, Vector, Vector, Vector]]:
    """Order a 4-vertex ramp polygon as (low_a0, low_a1, high_b0, high_b1) with non-crossing sides."""
    if len(polygon) != 4:
        return None
    low_edge_idx = min(
        range(4),
        key=lambda i: (((polygon[i] + polygon[(i + 1) % 4]) * 0.5) - entry).length_squared,
    )
    a0 = polygon[low_edge_idx]
    a1 = polygon[(low_edge_idx + 1) % 4]
    b1 = polygon[(low_edge_idx + 2) % 4]
    b0 = polygon[(low_edge_idx + 3) % 4]
    return a0, a1, b0, b1


def add_stair_treads(
    model: bmesh.types.BMesh, quad: tuple[Vector, Vector, Vector, Vector],
    ramp: dict, *, ceremonial: bool,
) -> None:
    """Place level treads around the smooth gameplay grade, with flush first and last thresholds."""
    a0, a1, b0, b1 = quad
    rise = ramp["heightEnd"] - ramp["heightStart"]
    risers = max(1, round(rise / (0.15 if ceremonial else 0.18)))
    step = rise / risers
    rng = random.Random(ramp["id"])
    for i in range(risers + 1):
        lower = max(0.0, (i - 0.5) / risers)
        upper = min(1.0, (i + 0.5) / risers)
        p00, p01 = a0.lerp(b0, lower), a1.lerp(b1, lower)
        p10, p11 = a0.lerp(b0, upper), a1.lerp(b1, upper)
        height = ramp["heightStart"] + i * step + 0.016
        threshold = i in (0, risers)
        if ceremonial:
            seams = (0.0, rng.uniform(0.15, 0.24), 0.40, 0.60, rng.uniform(0.76, 0.85), 1.0)
        else:
            seams = (0.0, rng.uniform(0.18, 0.28), rng.uniform(0.43, 0.58), rng.uniform(0.72, 0.86), 1.0)

        def level(_point: Vector) -> float:
            return height

        for column, (left, right) in enumerate(zip(seams, seams[1:])):
            footprint = [p00.lerp(p01, left), p00.lerp(p01, right),
                         p10.lerp(p11, right), p10.lerp(p11, left)]
            runner = ceremonial and column == 2
            material = 2 if threshold or runner else 1
            bevel = 0.06 if ceremonial else rng.uniform(0.04, 0.11)
            add_ramp_stone(model, footprint, level,
                           ((0.0, -step - 0.050), (0.006, -0.038), (bevel, 0.0)), material,
                           nosing_material=0 if not threshold else 2)


def create_base_ramp_model(ramp: dict, collection: bpy.types.Collection) -> bpy.types.Object:
    """Build visible carved stairs on the footprint of the smooth gameplay incline."""
    polygon = [world_point(point) for point in ramp["polygon"]]
    entry = world_point(ramp["entryPointA"])
    crest = world_point(ramp["entryPointB"])
    axis = crest - entry
    length = axis.length
    along = axis.normalized()
    rise = ramp["heightEnd"] - ramp["heightStart"]
    quad = order_ramp_quad(polygon, entry)

    if quad is not None:
        a0, a1, b0, b1 = quad
        edge_a = a1 - a0
        n_a = Vector((-edge_a.y, edge_a.x)).normalized() if edge_a.length_squared > 1e-8 else along
        if n_a.dot(axis) < 0:
            n_a = -n_a
        span_a = (crest - a0).dot(n_a)

        edge_b = b1 - b0
        n_b = Vector((-edge_b.y, edge_b.x)).normalized() if edge_b.length_squared > 1e-8 else -along
        if n_b.dot(-axis) < 0:
            n_b = -n_b
        span_b = (entry - b0).dot(n_b)
    else:
        span_a = 0.0
        span_b = 0.0

    def elevation(point: Vector) -> float:
        # The cap is just above gameplay grade to avoid coplanar faces at the landings.
        if quad is not None and span_a > 1e-4 and span_b > 1e-4:
            u_a = max(0.0, (point - a0).dot(n_a) / span_a)
            u_b = max(0.0, (point - b0).dot(n_b) / span_b)
            denom = u_a + u_b
            progress = u_a / denom if denom > 1e-6 else 0.0
        else:
            progress = (point - entry).dot(along) / length if length else 0.0
        return ramp["heightStart"] + rise * max(0.0, min(1.0, progress)) + 0.015

    model = bmesh.new()
    course_count = max(1, math.ceil(length / 2.6))
    ceremonial = ramp["floorEnd"] == 3

    if quad is not None:
        a0, a1, b0, b1 = quad
        # Subdivided watertight foundation slab matching the exact ramp slope at every slice.
        slices_bot: list[tuple[bmesh.types.BMVert, bmesh.types.BMVert]] = []
        slices_top: list[tuple[bmesh.types.BMVert, bmesh.types.BMVert]] = []
        for i in range(course_count + 1):
            t = i / course_count
            p_l = a0.lerp(b0, t)
            p_r = a1.lerp(b1, t)
            slices_bot.append((model.verts.new((p_l.x, p_l.y, -0.14)), model.verts.new((p_r.x, p_r.y, -0.14))))
            slices_top.append((
                model.verts.new((p_l.x, p_l.y, elevation(p_l) - 0.20)),
                model.verts.new((p_r.x, p_r.y, elevation(p_r) - 0.20)),
            ))

        for i in range(course_count):
            bl0, br0 = slices_bot[i]
            bl1, br1 = slices_bot[i + 1]
            tl0, tr0 = slices_top[i]
            tl1, tr1 = slices_top[i + 1]
            model.faces.new((tl0, tr0, tr1, tl1))
            model.faces.new((bl0, bl1, br1, br0))
            model.faces.new((bl0, tl0, tl1, bl1))
            model.faces.new((br0, br1, tr1, tr0))
        model.faces.new((slices_bot[0][0], slices_bot[0][1], slices_top[0][1], slices_top[0][0]))
        model.faces.new((slices_bot[-1][1], slices_bot[-1][0], slices_top[-1][0], slices_top[-1][1]))

        add_stair_treads(model, quad, ramp, ceremonial=ceremonial)
    else:
        layout = bmesh.new()
        deck = layout.faces.new([layout.verts.new(point.to_3d()) for point in polygon])
        deck.normal_update()
        model.free()
        model = layout.copy()
        split_ramp_courses(model, entry, along, [0.0, length])
        foundation = bmesh.ops.extrude_face_region(
            model, geom=[*model.verts, *model.edges, *model.faces], use_keep_orig=True,
        )
        for vertex in model.verts:
            vertex.co.z = -0.14
        for element in foundation["geom"]:
            if isinstance(element, bmesh.types.BMVert):
                element.co.z = elevation(element.co.to_2d()) - 0.085
        border = bmesh.ops.inset_region(layout, faces=[deck], thickness=0.70, use_boundary=True)
        for face in border["faces"]:
            face.material_index = 2
        deck.material_index = 1
        split_ramp_courses(layout, entry, along, [length * i / course_count for i in range(course_count + 1)])
        for course in layout.faces:
            if course.calc_area() < 0.01:
                continue
            footprint = [vertex.co.to_2d() for vertex in course.verts]
            add_ramp_stone(model, footprint, elevation, ((0.012, -0.13), (0.012, -0.045), (0.036, 0.0)),
                           course.material_index)
        layout.free()

    add_ramp_sidewalls(model, polygon, entry, crest, elevation, ceremonial=ceremonial)

    team = ramp["id"].split("_")[1].capitalize()
    return finalize_bmesh_object(
        model, f"Decor_Stair_{ramp['id']}", collection, "Mat_RampMasonry",
        extra_materials=(f"Mat_{team}RampPaving", "Mat_RampCoping"),
    )


def create_thick_ribbon_wall(
    name: str,
    pts_2d: List[Vector],
    thickness: float,
    z_bottom: float,
    z_top: float,
    closed: bool,
    collection: bpy.types.Collection,
    mat_key: str,
) -> Tuple[Optional[bpy.types.Object], List[Dict[str, Dict[str, float]]]]:
    """
    Extrudes a polyline or perimeter loop as a solid thick 3D ribbon wall
    (thickness 3.5m - 4.0m, height 4.5m - 5.5m) and returns segment AABBs.
    """
    n = len(pts_2d)
    if n < 2:
        return None, []

    half_t = thickness * 0.5
    left_pts: List[Vector] = []
    right_pts: List[Vector] = []

    for i in range(n):
        if closed:
            prev_p = pts_2d[(i - 1) % n]
            curr_p = pts_2d[i]
            next_p = pts_2d[(i + 1) % n]
            d1 = (
                (curr_p - prev_p).normalized()
                if (curr_p - prev_p).length > 1e-5
                else Vector((1.0, 0.0))
            )
            d2 = (
                (next_p - curr_p).normalized()
                if (next_p - curr_p).length > 1e-5
                else d1
            )
            n1 = Vector((-d1.y, d1.x))
            n2 = Vector((-d2.y, d2.x))
            miter = n1 + n2
            if miter.length < 1e-4:
                normal = n1
            else:
                miter.normalize()
                dot = max(0.35, miter.dot(n1))
                normal = miter * (1.0 / dot)
        else:
            if i == 0:
                d = (pts_2d[1] - pts_2d[0]).normalized()
                normal = Vector((-d.y, d.x))
            elif i == n - 1:
                d = (pts_2d[-1] - pts_2d[-2]).normalized()
                normal = Vector((-d.y, d.x))
            else:
                d1 = (pts_2d[i] - pts_2d[i - 1]).normalized()
                d2 = (pts_2d[i + 1] - pts_2d[i]).normalized()
                n1 = Vector((-d1.y, d1.x))
                n2 = Vector((-d2.y, d2.x))
                miter = n1 + n2
                normal = miter.normalized() if miter.length > 1e-4 else n1

        left_pts.append(pts_2d[i] + normal * half_t)
        right_pts.append(pts_2d[i] - normal * half_t)

    bm = bmesh.new()
    l_bot = [bm.verts.new((p.x, p.y, z_bottom)) for p in left_pts]
    r_bot = [bm.verts.new((p.x, p.y, z_bottom)) for p in right_pts]
    l_top = [bm.verts.new((p.x, p.y, z_top)) for p in left_pts]
    r_top = [bm.verts.new((p.x, p.y, z_top)) for p in right_pts]
    bm.verts.ensure_lookup_table()

    seg_count = n if closed else (n - 1)
    obstacle_polys: List[List[Dict[str, float]]] = []

    for i in range(seg_count):
        j = (i + 1) % n
        try:
            bm.faces.new((r_top[i], r_top[j], l_top[j], l_top[i]))  # Top
            bm.faces.new((l_bot[i], l_bot[j], r_bot[j], r_bot[i]))  # Bottom
            bm.faces.new((l_bot[j], l_bot[i], l_top[i], l_top[j]))  # Left wall
            bm.faces.new((r_bot[i], r_bot[j], r_top[j], r_top[i]))  # Right wall
        except ValueError:
            pass

        # Each ribbon segment is a clean 4-vertex polygon
        obstacle_polys.append(
            [
                {"x": r2(left_pts[i].x), "z": r2(left_pts[i].y)},
                {"x": r2(left_pts[j].x), "z": r2(left_pts[j].y)},
                {"x": r2(right_pts[j].x), "z": r2(right_pts[j].y)},
                {"x": r2(right_pts[i].x), "z": r2(right_pts[i].y)},
            ]
        )

    if not closed and n >= 2:
        try:
            bm.faces.new((l_bot[0], r_bot[0], r_top[0], l_top[0]))
            bm.faces.new((r_bot[-1], l_bot[-1], l_top[-1], r_top[-1]))
        except ValueError:
            pass

    obj = finalize_bmesh_object(bm, name, collection, mat_key)
    return obj, obstacle_polys


# =============================================================================
# 6. VIA JSON PARSER & FULL SCENE GENERATOR
# =============================================================================


def load_via_json_data(custom_json_path: str = "") -> Dict[str, Any]:
    """
    Loads VIA JSON from:
      1. Custom path set in the Blender N-panel (if valid)
      2. Embedded DEFAULT_VIA_DATA dictionary (if populated)
      3. Harvest Valley labels or a VIA annotation file next to the script
    """
    if custom_json_path:
        resolved = Path(bpy.path.abspath(custom_json_path))
        if resolved.is_file():
            with open(resolved, "r", encoding="utf-8") as f:
                return json.load(f)

    # Candidate check next to script or blend file
    candidates = []
    if bpy.data.filepath:
        p_blend = Path(bpy.data.filepath).parent
        candidates.extend([p_blend / DEFAULT_VIA_JSON_NAME, p_blend / "via_annotations.json"])
    try:
        p_script = Path(__file__).resolve().parent
        candidates.extend([p_script / DEFAULT_VIA_JSON_NAME, p_script / "via_annotations.json"])
    except NameError:
        pass

    for c in candidates:
        if c.is_file():
            with open(c, "r", encoding="utf-8") as f:
                return json.load(f)

    # Search workspace tools/map_generation
    ws_candidate = Path.cwd() / "tools" / "map_generation" / DEFAULT_VIA_JSON_NAME
    if ws_candidate.is_file():
        with open(ws_candidate, "r", encoding="utf-8") as f:
            return json.load(f)

    if DEFAULT_VIA_DATA:
        return DEFAULT_VIA_DATA

    raise RuntimeError(
        "No VIA JSON data found! Expected 'harvest_valley_labels.json' in 'tools/map_generation/' "
        "or select the JSON file in the Zoonexus N-Panel."
    )


def extract_regions_list(
    via_root: Dict[str, Any],
) -> List[Tuple[str, str, Dict[str, Any]]]:
    """
    Normalizes VIA JSON structure into a list of (region_key, clean_label, shape_attributes).
    Accepts standalone regions and VIA exports grouped by image.
    """
    regions_dict: Dict[str, Any] = {}
    if "regions" in via_root and isinstance(via_root["regions"], dict):
        regions_dict = via_root["regions"]
    else:
        for _, file_entry in via_root.items():
            if isinstance(file_entry, dict) and "regions" in file_entry:
                regions_dict = file_entry["regions"]
                break

    parsed: List[Tuple[str, str, Dict[str, Any]]] = []
    for reg_id, reg_data in regions_dict.items():
        if not isinstance(reg_data, dict):
            continue
        shape_attr = reg_data.get("shape_attributes", {})
        reg_attr = reg_data.get("region_attributes", {})
        raw_label = str(reg_attr.get("label", f"region_{reg_id}")).strip().lower()
        # Normalize known typo in region 32 ("red bot inhibitor turrret")
        clean_label = raw_label.replace("turrret", "turret")
        parsed.append((str(reg_id), clean_label, shape_attr))

    return parsed


def slugify_id(text: str) -> str:
    out = []
    for ch in text.lower().strip():
        if ch.isalnum():
            out.append(ch)
        elif out and out[-1] != "_":
            out.append("_")
    return "".join(out).strip("_")


def generate_harvest_valley_map(
    context: bpy.types.Context, custom_via_path: str = ""
) -> Dict[str, Any]:
    """
    Main pipeline entry point:
      1. Parses VIA regions
      2. Rebuilds all 3D geometry inside 'HarvestValley' collection
      3. Returns the complete MapDefinition dictionary adhering to the TypeScript contract
    """
    via_data = load_via_json_data(custom_via_path)
    regions = extract_regions_list(via_data)
    col = reset_harvest_valley_collection(context)

    # 1. Layer 1 Foundation Slab (380m x 220m x 2m @ Z = -1.0m, top at 0.0m)
    create_foundation_slab(
        name="Floor1_Arena_Foundation",
        collection=col,
        size_x=FOUNDATION_SIZE_X,
        size_y=FOUNDATION_SIZE_Y,
        thickness=FOUNDATION_THICKNESS,
        z_center=FOUNDATION_Z_CENTER,
        mat_key="Mat_Foundation",
    )

    # Pre-index reference platform polygons for accurate ramp orientation
    platform_polys: Dict[str, List[Vector]] = {}
    for _, label, shape_attr in regions:
        pts = extract_world_points_2d(shape_attr)
        if not pts:
            continue
        if label == "blue team spawn (level 3)":
            platform_polys["blue_l3"] = pts
        elif label == "red team spawn (level 3)":
            platform_polys["red_l3"] = pts
        elif label == "blue team base ground (level 2)":
            platform_polys["blue_l2"] = pts
        elif label == "red team base ground (level 2)":
            platform_polys["red_l2"] = pts

    # Containers for exported MapDefinition JSON
    platforms: List[Dict[str, Any]] = [
        {
            "id": "floor_1_ground",
            "floor": 1,
            "height": FLOOR_1_HEIGHT,
            "polygon": [
                {"x": -180.0, "z": -100.0},
                {"x": 180.0, "z": -100.0},
                {"x": 180.0, "z": 100.0},
                {"x": -180.0, "z": 100.0},
            ],
        }
    ]
    ramps: List[Dict[str, Any]] = []
    static_obstacles: List[List[Dict[str, float]]] = []
    spawns: List[Dict[str, Any]] = []
    landmarks: List[Dict[str, Any]] = []
    all_arena_pts: List[Vector] = []

    # Process each VIA region
    for reg_id, label, shape_attr in regions:
        pts = extract_world_points_2d(shape_attr)
        if not pts:
            continue
        all_arena_pts.extend(pts)
        center, radius = compute_centroid_and_radius(pts)
        slug = slugify_id(label)

        # ---------------------------------------------------------------------
        # A. ELEVATION PLATFORMS (LAYER 3 @ 6.0m & LAYER 2 @ 3.0m)
        # ---------------------------------------------------------------------
        if "spawn (level 3)" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            plat_id = f"{team}_spawn_l3"
            mat_key = "Mat_BlueSpawnL3" if is_blue else "Mat_RedSpawnL3"

            create_polygon_prism(
                name=f"Platform_{plat_id}",
                pts_2d=pts,
                z_bottom=0.0,
                z_top=FLOOR_3_HEIGHT,
                collection=col,
                mat_key=mat_key,
            )
            platforms.append(
                {
                    "id": plat_id,
                    "floor": 3,
                    "height": FLOOR_3_HEIGHT,
                    "polygon": [{"x": r2(p.x), "z": r2(p.y)} for p in pts],
                }
            )
            spawns.append(
                {
                    "id": f"spawn_{team}",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "floor": 3,
                    "height": FLOOR_3_HEIGHT,
                }
            )
            landmarks.append(
                {
                    "id": f"fountain_{team}",
                    "name": f"{team.capitalize()} Fountain",
                    "type": "fountain",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_3_HEIGHT,
                    "radius": r2(radius),
                    "colorHex": "#1a73e8" if is_blue else "#d93025",
                }
            )

        elif "base ground (level 2)" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            plat_id = f"{team}_base_l2"
            mat_key = "Mat_BlueBaseL2" if is_blue else "Mat_RedBaseL2"

            create_polygon_prism(
                name=f"Platform_{plat_id}",
                pts_2d=pts,
                z_bottom=0.0,
                z_top=FLOOR_2_HEIGHT,
                collection=col,
                mat_key=mat_key,
            )
            platforms.append(
                {
                    "id": plat_id,
                    "floor": 2,
                    "height": FLOOR_2_HEIGHT,
                    "polygon": [{"x": r2(p.x), "z": r2(p.y)} for p in pts],
                }
            )

        # ---------------------------------------------------------------------
        # B. LAYER 1 GROUND REGIONS (JUNGLE / TOP LANE / BOTTOM LANE)
        # ---------------------------------------------------------------------
        elif label in ("jungle ground", "top lane ground", "bottom lane ground"):
            mat_key = {
                "jungle ground": "Mat_JungleGround",
                "top lane ground": "Mat_TopLane",
                "bottom lane ground": "Mat_BottomLane",
            }[label]
            create_polygon_prism(
                name=f"Ground_{slug}",
                pts_2d=pts,
                z_bottom=-0.05,
                z_top=0.04 if "lane" in label else 0.02,
                collection=col,
                mat_key=mat_key,
            )

        # ---------------------------------------------------------------------
        # C. BUILT BASE RAMPS (2_3 AND 1_2)
        # ---------------------------------------------------------------------
        elif "ramp" in label:
            if len(pts) < 3:
                continue
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            lane_tag = "top" if "top" in label else "bot"

            if "2_3" in label or "3_2" in label:
                floor_start, floor_end = 2, 3
                h_start, h_end = FLOOR_2_HEIGHT, FLOOR_3_HEIGHT
                upper_poly = platform_polys.get(f"{team}_l3", [])
                ramp_id = f"ramp_{team}_{lane_tag}_3_2"
            else:
                floor_start, floor_end = 1, 2
                h_start, h_end = FLOOR_1_HEIGHT, FLOOR_2_HEIGHT
                upper_poly = platform_polys.get(f"{team}_l2", [])
                ramp_id = f"ramp_{team}_{lane_tag}_2_1"

            fallback_target = Vector((-162.0 if is_blue else 162.0, 0.0))
            ramp_def = describe_ramp(
                name=ramp_id,
                pts_2d=pts,
                upper_platform_pts=upper_poly,
                fallback_high_target=fallback_target,
                floor_start=floor_start,
                floor_end=floor_end,
                height_start=h_start,
                height_end=h_end,
            )
            create_base_ramp_model(ramp_def, col)
            ramps.append(ramp_def)

        # ---------------------------------------------------------------------
        # D. PERIMETER BOUNDARY WALLS (MAP BORDERS / POLYLINES)
        # ---------------------------------------------------------------------
        elif label == "map borders" or shape_attr.get("name") == "polyline":
            is_closed = shape_attr.get("name", "polygon") == "polygon"
            _, border_polys = create_thick_ribbon_wall(
                name=f"BorderWall_{reg_id}_{slug}",
                pts_2d=pts,
                thickness=BORDER_WALL_THICKNESS,
                z_bottom=0.0,
                z_top=BORDER_RETAINING_HEIGHT,
                closed=is_closed,
                collection=col,
                mat_key="Mat_BorderWall",
            )
            static_obstacles.extend(border_polys)

        # ---------------------------------------------------------------------
        # E. ROCK ISLANDS, CLIFF MONOLITHS & BASE/SPAWN WALLS
        # ---------------------------------------------------------------------
        elif "wall" in label:
            if "spawn wall" in label:
                z_top = SPAWN_WALL_TOP_Z
            elif "base wall" in label:
                z_top = BASE_WALL_TOP_Z
            else:
                z_top = CLIFF_HEIGHT

            cliff = "team" not in label
            create_polygon_prism(
                name=f"Wall_{reg_id}_{slug}",
                pts_2d=pts,
                z_bottom=0.0,
                z_top=z_top,
                collection=col,
                mat_key="Mat_CliffRock",
                cap_material="Mat_JungleGround" if cliff else "",
                bevel=0.42 if cliff else 0.16,
            )
            static_obstacles.append([{"x": r2(p.x), "z": r2(p.y)} for p in pts])

        # ---------------------------------------------------------------------
        # F. CORRIDOR BUSHES
        # ---------------------------------------------------------------------
        elif "bush" in label:
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "bush",
                    "team": "neutral",
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "polygon": [{"x": r2(p.x), "z": r2(p.y)} for p in pts],
                    "height": FLOOR_1_HEIGHT,
                    "radius": r2(radius),
                    "colorHex": "#1e8e3e",
                }
            )

        # ---------------------------------------------------------------------
        # G. TURRETS, INHIBITORS & NEXUSES
        # ---------------------------------------------------------------------
        elif "turret" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            is_fountain = "fountain" in label
            if is_fountain:
                elev = FLOOR_3_HEIGHT
            elif ("inhibitor" in label) or ("nexus" in label):
                elev = FLOOR_2_HEIGHT
            else:
                elev = FLOOR_1_HEIGHT
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "turret",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": elev,
                    "radius": r2(max(radius, 2.5)),
                    "colorHex": "#4285f4" if is_blue else "#ea4335",
                }
            )

        elif "inhibitor" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "inhibitor",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_2_HEIGHT,
                    "radius": r2(max(radius, 3.5)),
                    "colorHex": "#1a73e8" if is_blue else "#d93025",
                }
            )

        elif "nexus" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "nexus",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_2_HEIGHT,
                    "radius": r2(max(radius, 5.5)),
                    "colorHex": "#174ea6" if is_blue else "#a50e0e",
                }
            )

        # ---------------------------------------------------------------------
        # H. ALTARS, CENTER RELIC, VILEMAW, MONSTER CAMPS & SHOPS
        # ---------------------------------------------------------------------
        elif "altar" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            altar_id = "altar_west" if is_blue else "altar_east"
            altar_name = "West Altar" if is_blue else "East Altar"
            landmarks.append(
                {
                    "id": altar_id,
                    "name": altar_name,
                    "type": "altar",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_1_HEIGHT,
                    "radius": r2(max(radius, 10.0)),
                    "colorHex": "#1a73e8" if is_blue else "#d93025",
                }
            )

        elif "heal" in label or "relic" in label:
            landmarks.append(
                {
                    "id": "relic_center",
                    "name": "Center Health Relic",
                    "type": "relic",
                    "team": "neutral",
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_1_HEIGHT,
                    "radius": r2(max(radius, 6.0)),
                    "colorHex": "#34a853",
                }
            )

        elif "vilemaw" in label:
            create_polygon_prism(
                name="Vilemaw_Pit_Floor",
                pts_2d=pts,
                z_bottom=0.0,
                z_top=0.12,
                collection=col,
                mat_key="Mat_Vilemaw",
            )
            landmarks.append(
                {
                    "id": "boss_vilemaw",
                    "name": "Vilemaw",
                    "type": "vilemaw",
                    "team": "neutral",
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_1_HEIGHT,
                    "radius": r2(max(radius, 14.0)),
                    "colorHex": "#9334e6",
                }
            )

        elif "camp" in label:
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "monster_camp",
                    "team": "neutral",
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_1_HEIGHT,
                    "radius": r2(max(radius, 4.5)),
                    "colorHex": "#fbbc04",
                }
            )

        elif "shop" in label:
            is_blue = "blue" in label
            team = "blue" if is_blue else "red"
            landmarks.append(
                {
                    "id": slug,
                    "name": label.title(),
                    "type": "fountain",
                    "team": team,
                    "position": {"x": r2(center.x), "z": r2(center.y)},
                    "height": FLOOR_3_HEIGHT,
                    "radius": r2(max(radius, 4.0)),
                    "colorHex": "#f9ab00",
                }
            )

    # Ensure fallback spawns if not present in VIA JSON
    if not any(s["team"] == "blue" for s in spawns):
        spawns.append(
            {
                "id": "spawn_blue",
                "team": "blue",
                "position": {"x": -162.0, "z": 0.0},
                "floor": 3,
                "height": FLOOR_3_HEIGHT,
            }
        )
    if not any(s["team"] == "red" for s in spawns):
        spawns.append(
            {
                "id": "spawn_red",
                "team": "red",
                "position": {"x": 162.0, "z": 0.0},
                "floor": 3,
                "height": FLOOR_3_HEIGHT,
            }
        )

    arena_bounds = (
        compute_box_2d(all_arena_pts)
        if all_arena_pts
        else {"min": {"x": -172.0, "z": -92.0}, "max": {"x": 172.0, "z": 82.0}}
    )

    map_definition: Dict[str, Any] = {
        "id": "harvest_valley",
        "name": "Harvest Valley",
        "bounds": arena_bounds,
        "platforms": platforms,
        "ramps": ramps,
        "staticObstacles": static_obstacles,
        "spawns": spawns,
        "landmarks": landmarks,
    }

    dress_arena(context, col, regions, map_definition)
    return map_definition


# =============================================================================
# 7. HARVEST VALLEY ART DIRECTION
# =============================================================================
@dataclass(frozen=True)
class PropPart:
    transform: Matrix
    mesh: bpy.types.Mesh


# Clear the walkable junctions where the lane shoulders turn into jungle entrances.
# Coordinates are Blender X/Y, corresponding to game X/Z.
ENTRANCE_CORRIDORS = (
    (4.4, ((-44, 34), (-37, 40), (-31, 47), (-25, 53))),
    (4.2, ((-104, 53), (-100, 45), (-91, 36), (-82, 28), (-81, 13), (-80, -8), (-77, -26))),
    (4.0, ((-105, -71), (-99, -63), (-97, -52), (-94, -39))),
    (4.2, ((48, 31), (40, 24), (33, 17), (31, 10), (37, 0), (41, -14))),
    (4.0, ((-21, -69), (-19, -56), (-18, -43), (-17, -31), (-12, -22))),
    (4.0, ((21, -69), (19, -56), (17, -43), (16, -31), (12, -22))),
)


def entrance_distance(point: Vector, start: tuple, end: tuple) -> float:
    origin = Vector(start)
    direction = Vector(end) - origin
    progress = min(1.0, max(0.0, (point - origin).dot(direction) / direction.length_squared))
    return (point - (origin + progress * direction)).length


class PropLibrary:
    def __init__(self, context: bpy.types.Context, collection: bpy.types.Collection):
        self.context = context
        self.collection = collection
        self.templates: dict[str, list[PropPart]] = {}
        self.animated_templates: dict[str, list[bpy.types.Object]] = {}
        self.dimensions: dict[str, Vector] = {}
        self.bounds_min: dict[str, Vector] = {}
        self.placed_assets: set[str] = set()

    def load(self, asset: str) -> list[PropPart]:
        if asset in self.templates:
            return self.templates[asset]
        path = PROP_DIRECTORY / f"{asset}.glb"
        if not path.is_file():
            raise RuntimeError(f"Missing prop {path}. Run pnpm modelgen before pnpm mapgen.")

        previous_objects = set(bpy.data.objects)
        previous_actions = set(bpy.data.actions)
        bpy.ops.import_scene.gltf(filepath=str(path))
        self.context.view_layer.update()
        newly_created = [obj for obj in bpy.data.objects if obj not in previous_objects]
        bone_shapes = {
            pb.custom_shape
            for arm in newly_created
            if arm.type == "ARMATURE" and arm.pose
            for pb in arm.pose.bones
            if pb.custom_shape is not None
        }
        imported = [
            obj for obj in newly_created
            if not obj.hide_render
            and obj not in bone_shapes
            and not any(c.name.startswith("glTF_not_exported") for c in obj.users_collection)
        ]
        parts = [
            PropPart(obj.matrix_world.copy(), obj.data)
            for obj in imported
            if obj.type == "MESH"
        ]
        corners = [obj.matrix_world @ Vector(corner) for obj in imported if obj.type == "MESH"
                   for corner in obj.bound_box]
        if corners:
            minimum = Vector(tuple(min(p[i] for p in corners) for i in range(3)))
            maximum = Vector(tuple(max(p[i] for p in corners) for i in range(3)))
            self.bounds_min[asset] = minimum
            self.dimensions[asset] = maximum - minimum
        loop_names = {"idle", "sway", "pulse", "flicker", "flow"}
        animated = any(
            obj.animation_data and any(track.name.lower().split(".")[0] in loop_names
                                      for track in obj.animation_data.nla_tracks)
            for obj in imported
        )
        if animated:
            self.animated_templates[asset] = imported
            for obj in imported:
                for collection in list(obj.users_collection):
                    collection.objects.unlink(obj)
        else:
            for action in set(bpy.data.actions) - previous_actions:
                bpy.data.actions.remove(action, do_unlink=True)
        for obj in set(bpy.data.objects) - previous_objects - set(self.animated_templates.get(asset, [])):
            bpy.data.objects.remove(obj, do_unlink=True)
        if not parts:
            raise RuntimeError(f"Prop contains no mesh geometry: {path}")
        self.templates[asset] = parts
        return parts

    def place_animated(self, asset: str, name: str, transform: Matrix) -> None:
        root = bpy.data.objects.new(name, None)
        self.collection.objects.link(root)
        root.matrix_world = transform
        originals = self.animated_templates[asset]
        copies = {original: original.copy() for original in originals}
        for i, (original, copy) in enumerate(copies.items()):
            copy.name = f"{name}_{i}_{original.name}"
            self.collection.objects.link(copy)
            copy.parent = copies.get(original.parent, root)
            copy.matrix_basis = original.matrix_basis.copy()
            for modifier in copy.modifiers:
                if modifier.type == "ARMATURE" and modifier.object in copies:
                    modifier.object = copies[modifier.object]
            if not copy.animation_data:
                continue
            copy.animation_data.action = None
            for track in list(copy.animation_data.nla_tracks):
                clip = track.name.lower().split(".")[0]
                if clip in {"idle", "sway", "pulse", "flicker", "flow"}:
                    track.name = f"HV_Idle_{name}"
                    track.mute = False
                else:
                    copy.animation_data.nla_tracks.remove(track)

    def release_templates(self) -> None:
        for originals in self.animated_templates.values():
            for obj in originals:
                bpy.data.objects.remove(obj, do_unlink=True)

    def scale_for(self, asset: str, scale: tuple[float, float, float]) -> tuple[float, float, float]:
        # Compare fixture silhouettes to the 2.16 m gameplay champion capsule.
        for family, minimum in (
            ("light_pumpkin_single", 1.35), ("light_pumpkin_cluster", 2.16),
            ("light_firefly_jar_post", 2.25), ("light_pedestal_brazier", 2.15),
            ("light_scarecrow_torch", 2.85), ("light_rune_stone_marker", 1.65),
        ):
            if asset.startswith(family):
                multiplier = max(1.0, minimum / (self.dimensions[asset].z * scale[2]))
                return (scale[0] * multiplier, scale[1] * multiplier, scale[2] * multiplier)
        return scale

    def allows_placement(self, asset: str, point: Vector, height: float, radius: float) -> bool:
        walkable = {"ground_dressing_woodland", "ground_dressing_verge", "ground_dressing_paving",
                    "ground_dressing_wall_foot", "ground_dressing_leaf_litter", "ground_dressing_straw_drift",
                    "ground_dressing_orchard_fruit", "ground_dressing_stone_drain", "bridge_wooden_footbridge"}
        if height >= 0.4 or asset in walkable:
            return True
        return not any(entrance_distance(point, start, end) < radius + width
                       for width, route in ENTRANCE_CORRIDORS for start, end in zip(route, route[1:]))

    def place(
        self, asset: str, name: str, point: Vector, height: float,
        yaw: float = 0.0, scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
        *, suffix: str = "",
    ) -> bool:
        parts = self.load(asset)
        scale = self.scale_for(asset, scale)
        if name.startswith(("Decor_", "WallDressing_")):
            size = self.dimensions[asset]
            radius = math.hypot(size.x * scale[0], size.y * scale[1]) * 0.5
            if not self.allows_placement(asset, point, height, radius):
                return False
        self.placed_assets.add(asset)
        transform = (
            Matrix.Translation((point.x, point.y, height))
            @ Matrix.Rotation(yaw, 4, "Z")
            @ Matrix.Diagonal((*scale, 1.0))
        )
        if asset in self.animated_templates:
            self.place_animated(asset, name, transform)
            return True
        for index, part in enumerate(parts):
            obj = bpy.data.objects.new(f"{name}_{index}{suffix}", part.mesh)
            self.collection.objects.link(obj)
            obj.matrix_world = transform @ part.transform
        return True

def world_point(position: dict) -> Vector:
    return Vector((position["x"], position["z"]))


def facing(direction: Vector) -> float:
    # Three.js prop fronts face +Z, which imports into Blender as -Y.
    return math.atan2(direction.x, -direction.y)


def oval(center: Vector, radius_x: float, radius_y: float, phase: float = 0.0) -> list[Vector]:
    points = []
    for i in range(20):
        angle = i * math.tau / 20
        irregularity = 1.0 + 0.08 * math.sin(3 * angle + phase)
        offset = Vector((math.cos(angle) * radius_x, math.sin(angle) * radius_y))
        points.append(center + irregularity * offset)
    return points


def surface(col, name, points, height, material):
    """Shallow overlay for visual ground detail. Gameplay picking uses the ground below."""
    return create_polygon_prism(name, points, height - 0.02, height, col, material)


def ground_patch(col, name, points, center, height, material):
    """Feather a local terrain tile into its surroundings using glTF vertex alpha."""
    fade_name = f"{material}_EdgeBlend"
    mat = bpy.data.materials.get(fade_name)
    if mat is None:
        mat = get_or_create_material(material).copy()
        mat.name = fade_name
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        color = nodes.new("ShaderNodeVertexColor")
        color.layer_name = "EdgeFade"
        bsdf = nodes.get("Principled BSDF")
        base = bsdf.inputs["Base Color"]
        # glTF's COLOR_0 uses a shared attribute for RGB and alpha.
        with_vertex_color = color_multiply(nodes, links, base.links[0].from_socket, color.outputs["Color"])
        links.new(with_vertex_color, base)
        links.new(color.outputs["Alpha"], bsdf.inputs["Alpha"])

    count = len(points)
    rings = (points, [center.lerp(point, 0.74) for point in points])
    vertices = [(p.x, p.y, height) for ring in rings for p in ring] + [(*center, height)]
    faces = []
    for i in range(count):
        j = (i + 1) % count
        faces.extend((
            (i, j, count + j),
            (i, count + j, count + i),
            (count + i, count + j, 2 * count),
        ))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    uv = mesh.uv_layers.new().uv
    color = mesh.color_attributes.new(name="EdgeFade", type="BYTE_COLOR", domain="POINT")
    for index, datum in enumerate(color.data):
        datum.color = (1.0, 1.0, 1.0, 0.0 if index < count else 1.0)
    for mesh_loop in mesh.loops:
        x, y, _ = vertices[mesh_loop.vertex_index]
        uv[mesh_loop.index].vector = terrain_uv(material, x, y)
    mesh.materials.append(mat)
    col.objects.link(bpy.data.objects.new(name, mesh))


def dress_brush(library: PropLibrary, landmarks: list[dict]) -> None:
    for bush in (lm for lm in landmarks if lm["type"] == "bush"):
        bush_id = bush["id"]
        points = [world_point(p) for p in bush["polygon"]]
        surface(library.collection, f"Decor_CropBed_{bush_id}", points, 0.07, "Mat_CropSoil")
        assets = (
            ("bush_orchard_shrub", "bush_orchard_shrub_blossom", "bush_wheat_clump_moonlit")
            if bush_id.startswith("mid")
            else ("bush_wheat_clump", "bush_wheat_clump", "bush_corn_stalks")
        )
        left, right = min(p.x for p in points), max(p.x for p in points)
        bottom, top = min(p.y for p in points), max(p.y for p in points)
        columns = max(2, math.ceil((right - left) / 4.2))
        rows = 2 if top - bottom > 7.5 else 1
        pieces = []
        for row in range(rows):
            for column in range(columns):
                asset = assets[(column + row * 2) % len(assets)]
                parts = library.load(asset)
                library.placed_assets.add(asset)
                minimum, size = library.bounds_min[asset], library.dimensions[asset]
                for part in parts:
                    mesh = part.mesh.copy()
                    for vertex in mesh.vertices:
                        local = part.transform @ vertex.co - minimum
                        u = (column + 0.5 + (local.x / size.x - 0.5) * 1.13) / columns
                        v = (row + 0.5 + (local.y / size.y - 0.5) * 1.12) / rows
                        x = left + (right - left) * max(0.003, min(0.997, u))
                        section = lane_cross_section(points, x) or (bottom, top)
                        y = section[0] + (section[1] - section[0]) * max(0.003, min(0.997, v))
                        vertex.co = (x, y, 0.065 + 2.65 * local.z / size.z)
                    mesh.update()
                    piece = bpy.data.objects.new(f"Brush piece {len(pieces)}", mesh)
                    library.collection.objects.link(piece)
                    pieces.append(piece)
        # One fitted mesh and one gameplay fade group for each stealth polygon.
        bpy.ops.object.select_all(action="DESELECT")
        for piece in pieces:
            piece.select_set(True)
        library.context.view_layer.objects.active = pieces[0]
        bpy.ops.object.join()
        brush = pieces[0]
        brush.name = f"Bush_Fitted_{bush_id}"


def dress_barriers(library: PropLibrary, regions, map_definition: dict) -> None:
    platforms = [(p["height"], [world_point(vertex) for vertex in p["polygon"]])
                 for p in map_definition["platforms"] if p["floor"] > 1]
    for region_id, label, shape in regions:
        border = label == "map borders" or shape.get("name") == "polyline"
        if not border and "wall" not in label:
            continue
        points = extract_world_points_2d(shape)
        if len(points) < 2:
            continue
        closed = shape.get("name") != "polyline"
        edges = list(zip(points, points[1:] + points[:1])) if closed else list(zip(points, points[1:]))
        area = sum(a.x * b.y - b.x * a.y for a, b in edges)
        top = (
            BORDER_RETAINING_HEIGHT if border else SPAWN_WALL_TOP_Z if "spawn wall" in label
            else BASE_WALL_TOP_Z if "base wall" in label else CLIFF_HEIGHT
        )
        rng = random.Random(f"barrier_{region_id}")
        cover_rng = random.Random(f"barrier cover {region_id}")
        team = "blue" if "blue" in label else "red" if "red" in label else ""
        for edge, (a, b) in enumerate(edges):
            direction = b - a
            length = direction.length
            if length < 3.2:
                continue
            tangent = direction / length
            inward = Vector((-tangent.y, tangent.x)) * (1 if area > 0 else -1)
            cover_count = max(1, round(length / (5.8 if border else 3.8)))
            for slot in range(cover_count):
                rim = a + direction * ((slot + cover_rng.uniform(0.37, 0.63)) / cover_count)
                offset = BORDER_WALL_THICKNESS * 0.42 if border else cover_rng.uniform(0.24, 0.54)
                foot = rim - inward * offset
                floor = max((h for h, poly in platforms if is_point_inside_polygon_2d(foot, poly)), default=0.0)
                span = min(1.40, length / (3.85 * cover_count))
                library.place("ground_dressing_wall_foot", f"WallDressing_Foot_{region_id}_{edge}_{slot}",
                              foot, floor + 0.024, facing(-inward) + cover_rng.uniform(-0.15, 0.15),
                              (span * cover_rng.uniform(0.86, 1.18), 0.86, cover_rng.uniform(0.62, 1.12)))
                if not border and not team and (edge + slot) % 2 == 0:
                    library.place("ground_dressing_cliff_rim", f"WallDressing_Rim_{region_id}_{edge}_{slot}",
                                  rim + inward * cover_rng.uniform(0.01, 0.34), top - 0.06,
                                  facing(-inward) + cover_rng.uniform(-0.21, 0.21),
                                  (span * cover_rng.uniform(0.91, 1.57), 1.0, cover_rng.uniform(0.83, 1.23)))
            count = max(1, round(length / (5.7 if border else 8.6)))
            for slot in range(count):
                point = a + direction * ((slot + rng.uniform(0.38, 0.62)) / count)
                asset = rng.choice(
                    ("wall_split_rail_fence", "wall_split_rail_fence_weathered", "wall_stone_segment")
                    if border else ("prop_mossy_boulders", "wall_briar_hedge", "wall_tree_roots", "wall_stone_segment")
                )
                if team and asset == "wall_stone_segment" and "team" in label:
                    asset = f"{asset}_{team}"
                if border:
                    scale = (min(1.55, length / (4.0 * count)), 0.9, 0.46)
                else:
                    point += inward * 1.15
                    if not is_point_inside_polygon_2d(point, points):
                        continue
                    scale = (min(1.28, length / (4.0 * count)), 0.70, 0.45)
                name = f"WallDressing_{region_id}_{edge}_{slot}"
                height = top - 0.32
                if asset == "wall_tree_roots" and "team" not in label:
                    point -= inward * 1.08
                    height = 0.04
                    scale = (scale[0], 1.18, 0.97)
                library.place(asset, name, point, height, math.atan2(tangent.y, tangent.x), scale)

                if not border or (edge + slot) % 5 != 0:
                    continue
                tree = rng.choice(("prop_orchard_tree_blue", "prop_orchard_tree_red", "prop_orchard_tree_autumn_gold"))
                outside = point - inward * rng.uniform(5.0, 10.0)
                size = rng.uniform(0.9, 1.35)
                library.place(tree, f"Decor_OrchardEdge_{edge}_{slot}", outside, -0.11,
                              rng.uniform(-math.pi, math.pi), (size, size, size))
                accent = rng.choice(("prop_haybale_stack", "prop_mossy_boulders", "prop_pumpkin_vine_patch"))
                library.place(accent, f"Decor_OrchardEdgeAccent_{edge}_{slot}",
                              outside + tangent * 2.8 - inward * 1.7, -0.11, facing(inward))

        if border or "team" in label or "vilemaw" in label:
            continue
        left, right = min(p.x for p in points), max(p.x for p in points)
        bottom, upper = min(p.y for p in points), max(p.y for p in points)
        canopies: list[Vector] = []
        orchard = rng.choice(("prop_orchard_tree_blue", "prop_orchard_tree_red", "prop_orchard_tree_autumn_gold"))
        for _ in range(36):
            point = Vector((rng.uniform(left, right), rng.uniform(bottom, upper)))
            if not is_point_inside_polygon_2d(point, points) or point_to_polygon_min_dist(point, points) < 2.6:
                continue
            if any((tree - point).length < 6.0 for tree in canopies):
                continue
            index = len(canopies)
            size = rng.uniform(0.72, 0.97)
            library.place(orchard, f"WallDressing_Canopy_{region_id}_{index}", point, top - 0.07,
                          rng.uniform(-math.pi, math.pi), (size, size, size))
            library.place("bush_orchard_shrub", f"WallDressing_Understory_{region_id}_{index}",
                          point + Vector((1.7, -1.85)), top - 0.07, rng.uniform(-math.pi, math.pi))
            if index % 2 == 0:
                crop = point + Vector((-2.0, -2.4))
                if point_to_polygon_min_dist(crop, points) > 2.1 and is_point_inside_polygon_2d(crop, points):
                    ground_patch(library.collection, f"WallDressing_Crop_{region_id}_{index}",
                                 oval(crop, 2.4, 1.5, index), crop, top + 0.012, "Mat_CropSoil")
                    library.place("prop_cabbage_carrot_patch", f"WallDressing_Garden_{region_id}_{index}",
                                  crop, top - 0.025, rng.uniform(-0.6, 0.6))
            canopies.append(point)
            if len(canopies) == 7:
                break


STRUCTURES = {
    "turret": "struct_crystal_totem",
    "inhibitor": "struct_inhibitor_shrine",
    "nexus": "struct_nexus_core",
}

STRUCTURE_COLLISION_RADII = {
    "struct_crystal_totem": 2.2,
    "struct_fountain_obelisk": 2.3,
    "struct_inhibitor_shrine": 1.9,
    "struct_nexus_core": 6.2,
}

CAMP_DRESSING = {
    "wolf": ("Mat_CampStraw", "camp_scarecrow_post", "prop_haybale_single", "light_scarecrow_torch",
             (1.0, 0.53, 0.24)),
    "golem": ("Mat_CampClay", "camp_badger_burrow", "prop_mossy_boulders", "light_pumpkin_cluster",
              (1.0, 0.62, 0.30)),
    "wraith": ("Mat_CampLitter", "camp_crow_perch", "prop_barrels_crates", "light_firefly_jar_post",
               (0.77, 1.0, 0.48)),
}


def dress_landmarks(library: PropLibrary, landmarks: dict, obstacles: list[list[Vector]],
                    routes: list[list[Vector]]) -> None:
    col = library.collection
    for landmark_id, lm in landmarks.items():
        point = world_point(lm["position"])
        team = lm["team"]
        kind = lm["type"]
        if kind in STRUCTURES:
            asset = "struct_fountain_obelisk" if "fountain" in landmark_id else STRUCTURES[kind]
            scale = (2.0, 2.0, 2.0) if kind == "nexus" else (1.0, 1.0, 1.0)
            library.place(f"{asset}_{team}", f"{kind}_{landmark_id}", point, lm["height"], scale=scale)
            lm["collisionRadius"] = STRUCTURE_COLLISION_RADII[asset]
        elif landmark_id.endswith("_shop"):
            yaw = 0.28 if team == "blue" else -0.28
            side = -1 if team == "blue" else 1
            point += Vector((side * 8.1, -2.3))
            library.place(f"struct_shop_stall_{team}", f"Shop_{landmark_id}", point, lm["height"], yaw)
            library.place(f"prop_flower_trough_{'blue_blossom' if side < 0 else 'red_blossom'}",
                          f"Decor_Planter_{team}", point + Vector((side * 4.4, 1.5)), lm["height"], yaw)
        elif kind == "altar":
            ground_patch(col, f"Decor_WellApron_{team}", oval(point, 6.3, 5.8), point, 0.062, "Mat_WetStone")
            library.place(f"obj_harvest_well_{team}", f"Decor_HarvestWell_{team}", point, 0.066)
            side = -1 if team == "blue" else 1
            for i, (asset, x, y) in enumerate((
                (f"sluice_stone_channel_{team}", 7.4, 0.1),
                ("prop_mossy_boulders", 8.2, 2.3),
                ("prop_wildflower_tuft", 7.9, 3.2),
                ("prop_cabbage_carrot_patch", 9.3, 5.0),
                ("prop_wildflower_tuft", -6.8, -4.2),
            )):
                position = point + Vector((side * x, y))
                if not any(is_point_inside_polygon_2d(position, polygon) for polygon in obstacles):
                    library.place(asset, f"Decor_WellSide_{team}_{i}", position, 0.04, 0.23 + 0.2 * i)
        elif kind == "monster_camp":
            camp_type = landmark_id.split("_")[1]
            if camp_type not in CAMP_DRESSING:
                continue
            material, landmark, detail, fixture, color = CAMP_DRESSING[camp_type]
            ground_patch(col, f"Decor_CampApron_{landmark_id}", oval(point, 5.9, 5.3), point, 0.062, material)
            directions = [Vector((math.sin(i * math.tau / 12), math.cos(i * math.tau / 12))) for i in range(12)]
            # Favor the far side of the camp, with the model base outside the existing walls.
            candidates = [point + 4.6 * direction for direction in directions]
            rim = next(
                (candidate for candidate in candidates
                 if not any(is_point_inside_polygon_2d(candidate, polygon)
                            or point_to_polygon_min_dist(candidate, polygon) < 0.95 for polygon in obstacles)),
                None,
            )
            if rim is None:
                continue
            yaw = facing(point - rim)
            library.place(landmark, f"Decor_Camp_{landmark_id}", rim, 0.04, yaw)
            tangent = Vector((-(rim - point).y, (rim - point).x)).normalized()
            detail_point = rim - tangent * 2.3
            light_point = rim + tangent * 2.3
            if not any(is_point_inside_polygon_2d(detail_point, polygon) for polygon in obstacles):
                library.place(detail, f"Decor_Camp_{detail}_{landmark_id}", detail_point, 0.04, yaw)
            for candidate in (light_point, light_point.lerp(point, 0.22), rim + tangent * 1.65,
                              point + tangent * 4.5, point - tangent * 4.5):
                if any(is_point_inside_polygon_2d(candidate, polygon) for polygon in obstacles):
                    continue
                if place_local_lantern(library, f"Camp_{landmark_id}", fixture, candidate, point, 0.04, yaw, color):
                    light_point = candidate
                    break

            def fits_perimeter(candidate: Vector, radius: float) -> bool:
                return ((candidate - point).length > radius + 6.0
                        and all((candidate - other).length > radius + 1.5 for other in (rim, detail_point, light_point))
                        and all(not is_point_inside_polygon_2d(candidate, poly)
                                and point_to_polygon_min_dist(candidate, poly) > radius + 0.25 for poly in routes)
                        and all((candidate - world_point(other["position"])).length > radius + min(7.0, other["radius"])
                                for other in landmarks.values() if other is not lm and other["type"] != "bush"))

            ordered = sorted(directions, key=lambda direction: -(rim - point).dot(direction))
            for direction in ordered:
                group = VignetteAnchor(f"Camp_{landmark_id}", point + direction * 8.5, 0.044, facing(-direction))
                if place_vignette(library, group, CAMP_VIGNETTES[camp_type], fits_perimeter):
                    break


def dress_creek(library: PropLibrary, center: Vector) -> None:
    col = library.collection
    controls = [center + Vector(offset) for offset in (
        (-29, -7), (-17, -0.6), (-9, 0), (0, 0), (9, 1), (17, -0.4), (27, -8),
    )]
    # Retain the crossing anchors while rounding the banks between them.
    points = [controls[0]]
    for i, (start, end) in enumerate(zip(controls, controls[1:])):
        outgoing = (end - controls[max(i - 1, 0)]) / 2
        incoming = (controls[min(i + 2, len(controls) - 1)] - start) / 2
        for step in range(1, 7):
            t = step / 6
            points.append(start.lerp(end, t * t * (3 - 2 * t)) + t * (1 - t) * (
                (1 - t) * outgoing - t * incoming
            ))
    sides = []
    for i in range(len(points)):
        tangent = (points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)]).normalized()
        sides.append(Vector((-tangent.y, tangent.x)))
    for name, width, height, material in (
        ("Banks", 2.55, 0.055, "Mat_CreekSilt"),
        ("Water", 1.66, 0.063, "Mat_CreekWater"),
    ):
        widths = [width * (0.66 + 0.34 * math.sin(math.pi * i / (len(points) - 1))) for i in range(len(points))]
        left = [point + side * w * (1 + 0.11 * math.sin(i / 3)) for i, (point, side, w) in enumerate(zip(points, sides, widths))]
        right = [point - side * w * (1 + 0.13 * math.sin(i / 3 + 2)) for i, (point, side, w) in enumerate(zip(points, sides, widths))]
        surface(col, f"Decor_Creek_{name}", left + right[::-1], height, material)

    for crossing in (2, 4):
        point, normal = controls[crossing], sides[crossing * 6]
        for bank in (-1, 1):
            landing = point + normal * (2.7 * bank)
            ground_patch(col, f"Decor_BridgeLanding_{crossing}_{bank}", oval(landing, 2.8, 1.65),
                         landing, 0.072, "Mat_WetStone")
        library.place("bridge_wooden_footbridge", f"Decor_Bridge_{crossing}", point, -0.10,
                      math.atan2(normal.y, normal.x), (1.0, 1.0, 0.57))
    for i in range(2, len(points) - 2, 3):
        point, normal = points[i], sides[i]
        if any((point - controls[crossing]).length < 3.0 for crossing in (2, 3, 4)):
            continue
        for bank in (-1, 1):
            side = normal * bank
            width = 2.55 * (0.66 + 0.34 * math.sin(math.pi * i / (len(points) - 1)))
            library.place("ground_dressing_creek", f"Decor_BankRelief_{i}_{bank}", point + side * (width + 0.37),
                          0.045, facing(side), (1.18, 1.08, 1.03))
    library.place("obj_watering_hole", "Decor_WateringHole", center, 0.05, scale=(1.38, 1.38, 0.78))
    for i, x, y, asset in (
        (0, -16, 1.9, "prop_mossy_boulders"), (1, -13, -3.0, "prop_wildflower_tuft_blue"),
        (2, -5.5, -2.5, "light_mushroom_glow_cluster"), (4, 14, 2.0, "prop_wildflower_tuft_blue"),
        (5, 18, -2.4, "light_mushroom_glow_cluster"),
    ):
        library.place(asset, f"Decor_CreekBank_{i}", center + Vector((x, y)), 0.038, 1.13 * i)

    meteor = center + Vector((5.6, 3.5))
    if library.place("prop_cosmic_meteor", "Decor_CosmicMeteor", meteor, 0.038, -0.42):
        emitter = bpy.data.objects.new("Decor_CosmicMeteorRadiation", None)
        emitter.location = (meteor.x, meteor.y, 0.085)
        col.objects.link(emitter)


def add_crop_circle(col, center: Vector, points: list[Vector]) -> None:
    import numpy as np

    mat = bpy.data.materials.get("Mat_CropCircle")
    if mat is None:
        mask = bpy.data.images.load(str(TEXTURE_DIRECTORY / "hv_boss_crop_circle_mask.png"), check_existing=True)
        mask.colorspace_settings.name = "Non-Color"
        width, height = mask.size
        pixels = np.empty((height, width, 4), dtype=np.float32)
        mask.pixels.foreach_get(pixels.ravel())
        pixels[:, :, 3] = pixels[:, :, 0] * 0.76
        pixels[:, :, :3] = (0.45, 0.49, 0.23)
        glyph = bpy.data.images.new("Crop circle straw and rune", width=width, height=height, alpha=True)
        glyph.pixels.foreach_set(pixels.ravel())
        glyph.update()
        glyph.pack()

        mat = bpy.data.materials.new("Mat_CropCircle")
        mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        bsdf = nodes.get("Principled BSDF")
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = glyph
        texture.extension = "EXTEND"
        links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(texture.outputs["Color"], bsdf.inputs["Emission Color"])
        links.new(texture.outputs["Alpha"], bsdf.inputs["Alpha"])
        bsdf.inputs["Emission Strength"].default_value = 0.19
        bsdf.inputs["Roughness"].default_value = 0.92

    loop = [Vector((p.x, p.y, 0.134)) for p in points]
    mesh = bpy.data.meshes.new("Bramblehorn crop circle")
    mesh.from_pydata(loop, [], tessellate_polygon([loop]))
    uv = mesh.uv_layers.new().uv
    diameter = min(24.0, max(1.0, 2.0 * point_to_polygon_min_dist(center, points)))
    for mesh_loop in mesh.loops:
        x, y, _ = mesh.vertices[mesh_loop.vertex_index].co
        uv[mesh_loop.index].vector = ((x - center.x) / diameter + 0.5, (y - center.y) / diameter + 0.5)
    mesh.materials.append(mat)
    col.objects.link(bpy.data.objects.new("Decor_BramblehornCropCircle", mesh))


def dress_plaza_groups(library: PropLibrary, map_definition: dict) -> None:
    ramps = [[world_point(vertex) for vertex in ramp["polygon"]] for ramp in map_definition["ramps"]]
    landmarks = map_definition["landmarks"]
    clear_inhibitors = {"red_top_inhibitor", "blue_top_inhibitor", "blue_bot_inhibitor"}
    extra_clearance = {lm_id: 4.0 for lm_id in clear_inhibitors}
    extra_clearance.update({f"{lm_id}_turret": 7.0 for lm_id in clear_inhibitors})
    for platform in map_definition["platforms"]:
        if platform["floor"] not in (2, 3):
            continue
        height = platform["height"]
        polygon = [world_point(vertex) for vertex in platform["polygon"]]
        edges = list(zip(polygon, polygon[1:] + polygon[:1]))
        edges.sort(key=lambda edge: -(edge[1] - edge[0]).length_squared)
        winding = math.copysign(1, sum(a.cross(b) for a, b in edges))
        protected = [
            (world_point(lm["position"]), min(7.0, lm["radius"]) + extra_clearance.get(lm["id"], 0.0))
            for lm in landmarks if lm["height"] == height and lm["type"] != "bush"
        ]

        def fits(point: Vector, radius: float) -> bool:
            return (is_point_inside_polygon_2d(point, polygon)
                    and point_to_polygon_min_dist(point, polygon) > radius + 0.12
                    and all(not is_point_inside_polygon_2d(point, ramp)
                            and point_to_polygon_min_dist(point, ramp) > radius + 1.8 for ramp in ramps)
                    and all((center - point).length > clearance + radius + 0.5 for center, clearance in protected))

        placed = 0
        for i, (a, b) in enumerate(edges):
            span = (b - a).length
            if span < 8.0:
                break
            tangent = (b - a) / span
            inward = Vector((-tangent.y, tangent.x)) * winding
            yaw = facing(inward)
            for fraction, inset in ((0.25, 2.8), (0.68, 4.5), (0.5, 3.75), (0.78, 2.4), (0.37, 5.2)):
                point = a.lerp(b, fraction) + inward * inset
                group = VignetteAnchor(f"Plaza_{platform['id']}_{i}", point, height + 0.018, yaw)
                props = place_vignette(library, group, PLAZA_VIGNETTE, fits)
                if props:
                    protected.extend(props)
                    placed += 1
                    break
            if placed == 2:
                break

        for i, (a, b) in enumerate(edges):
            span = (b - a).length
            if span < 4.0:
                break
            tangent = (b - a) / span
            inward = Vector((-tangent.y, tangent.x)) * winding
            for slot in range(max(1, int(span / 5.3))):
                point = a + tangent * min(span - 1.0, 2.3 + slot * 5.3) + inward * 0.65
                angle = math.atan2(tangent.y, tangent.x)
                key = f"{platform['id']}_{i}_{slot}"
                if fits(point, 0.46):
                    library.place("ground_dressing_paving", f"Decor_PlazaTrim_{key}",
                                  point, height + 0.015, angle, (1.0, 0.8, 0.68))
                wear = point + inward * (1.8 + (slot * 3 + i) % 5 * 0.58) + tangent * (0.86 * (-1) ** slot)
                if fits(wear, 1.0):
                    variant = ("verge", "leaf_litter", "stone_drain", "paving", "straw_drift")[(slot + i) % 5]
                    library.place(f"ground_dressing_{variant}", f"Decor_PlazaWear_{key}",
                                  wear, height + 0.020, angle + (0.04 if variant == "stone_drain" else 0.39),
                                  (1.01, 0.92, 0.70))
                if (slot + i) % 4 == 2:
                    drain = point + inward * 1.22 - tangent * 0.96
                    if fits(drain, 0.85):
                        library.place("ground_dressing_stone_drain", f"Decor_PlazaDrain_{key}",
                                      drain, height + 0.015, angle, (1.0, 0.8, 0.68))
                if (slot + i) % 3 != 1:
                    inner = wear + inward * (3.15 + (i + slot) % 3 * 0.75) - tangent * 1.13
                    if fits(inner, 1.35):
                        variant = "paving" if (slot + i) % 2 == 0 else "leaf_litter"
                        library.place(f"ground_dressing_{variant}", f"Decor_PlazaInnerWear_{key}",
                                      inner, height + 0.020, angle + (slot % 3 - 1) * 0.65, (1.39, 1.20, 0.70))

        additions = 0
        for i, (a, b) in enumerate(edges):
            span = (b - a).length
            if span < 8.0 or additions == 2:
                break
            tangent = (b - a) / span
            inward = Vector((-tangent.y, tangent.x)) * winding
            options = (MARKET_VIGNETTE, MILL_VIGNETTE) if platform["floor"] == 2 else (APIARY_VIGNETTE, MILL_VIGNETTE)
            pieces = options[additions]
            for fraction, inset in ((0.79, 3.3), (0.22, 3.4), (0.62, 4.7), (0.42, 3.5), (0.53, 5.2)):
                point = a.lerp(b, fraction) + inward * inset
                group = VignetteAnchor(f"Courtyard_{platform['id']}_{i}", point, height + 0.018, facing(inward))
                props = place_vignette(library, group, pieces, fits)
                if props:
                    protected.extend(props)
                    additions += 1
                    break

    for i, lm in enumerate(landmarks):
        if lm["id"] in extra_clearance or lm["type"] not in ("turret", "inhibitor", "nexus"):
            continue
        center = world_point(lm["position"])
        for slot, direction in enumerate((Vector((0.82, 0.57)), Vector((-0.73, 0.68)), Vector((0.12, -0.99)))):
            point = center + direction * (max(0.65, lm["radius"]) + 0.55)
            if any(is_point_inside_polygon_2d(point, ramp) or point_to_polygon_min_dist(point, ramp) < 0.9
                   for ramp in ramps):
                continue
            library.place("ground_dressing_paving", f"Decor_PlinthRelief_{i}_{slot}", point, lm["height"] + 0.03,
                          facing(direction), (0.74, 0.64, 0.62))


def dress_terraces(library: PropLibrary, map_definition: dict) -> None:
    spawns = {spawn["team"]: spawn for spawn in map_definition["spawns"]}
    platforms = {platform["id"]: [world_point(p) for p in platform["polygon"]]
                 for platform in map_definition["platforms"]}
    landmarks = [world_point(lm["position"]) for lm in map_definition["landmarks"] if lm["type"] != "bush"]
    for team, side, backdrop, trees in (
        ("blue", -1, "bg_blue_barn_waterwheel", "prop_orchard_tree_blue"),
        ("red", 1, "bg_red_dusk_windmill", "prop_orchard_tree_red"),
    ):
        spawn = world_point(spawns[team]["position"])
        outside = max(platforms.get(f"{team}_spawn_l3", [spawn]), key=lambda p: side * p.x).x
        hillside = Vector((outside + side * (2.5 if side > 0 else 5.0), spawn.y + 7))
        create_polygon_prism(f"Border_BackdropBank_{team}", oval(hillside, 10.8, 12.6),
                             -0.2, 2.6, library.collection, "Mat_Foundation", cap_material="Mat_JungleGround")
        library.place(backdrop, f"Decor_Backdrop_{team}", hillside, 2.56, -side * 0.50)
        for i, offset in enumerate(((-3.5, -10), (1.5, 13), (7.0, -5.5))):
            point = Vector((outside + side * (12.0 + offset[0]), spawn.y + offset[1]))
            library.place(trees, f"Decor_BackdropTree_{team}_{i}", point, -0.11, 0.91 * i - side)
    for ramp in map_definition["ramps"]:
        if len(ramp["polygon"]) != 4:
            continue
        team = ramp["id"].split("_")[1]
        entry = world_point(ramp["entryPointA"])
        crest = world_point(ramp["entryPointB"])
        along = (crest - entry).normalized()
        polygon = [world_point(p) for p in ramp["polygon"]]
        quad = order_ramp_quad(polygon, entry)
        if quad is None:
            continue
        for landing, center, corners, height in (
            ("lower", entry, quad[:2], ramp["heightStart"]),
            ("upper", crest, quad[2:], ramp["heightEnd"]),
        ):
            for i, corner in enumerate(corners):
                outward = (corner - center).normalized()
                point = corner + outward * 1.37
                if any((p - point).length < 4.5 for p in landmarks):
                    continue
                scale = (0.96, 0.96, 0.92) if landing == "upper" else (0.84, 0.84, 0.74)
                library.place(f"gate_ramp_pillar_{team}", f"Decor_RampPier_{ramp['id']}_{landing}_{i}",
                              point, height - 0.36, facing(-along), scale)
                library.place("ground_dressing_wall_foot", f"Decor_RampGreen_{ramp['id']}_{landing}_{i}",
                              point - outward * 0.20, height + 0.018, facing(-outward), (0.49, 0.73, 0.62))

    dress_plaza_groups(library, map_definition)


def lane_cross_section(polygon: list[Vector], x: float) -> tuple[float, float] | None:
    edges = zip(polygon, polygon[1:] + polygon[:1])
    crossings = sorted(a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x)) for a, b in edges
                       if (a.x > x) != (b.x > x))
    spans = list(zip(crossings[::2], crossings[1::2]))
    return max(spans, key=lambda span: span[1] - span[0], default=None)


def dress_lane_surfaces(col: bpy.types.Collection, zones: dict) -> None:
    # Keep the existing twelve patches and their geometry budget. Loam follows the
    # shoulder toward the jungle; dirt or worn cobble breaks up the outside edge.
    shoulders = (
        ("top", (
            (-76, 11, 4.1, True), (79, 10, 5.2, True), (-49, 8, 4.1, False),
            (49, 9, 4.0, False), (0.5, 7.8, 4.0, True), (-16, 6, 3.1, True),
        ), "Mat_BottomLane"),
        ("bottom", (
            (-83, 8, 4.8, True), (82, 9, 4.6, True), (-40, 8, 3.8, False),
            (38, 10.2, 3.9, False), (4, 7.8, 4.2, True), (-13, 6.4, 3.4, True),
        ), "Mat_TopLane"),
    )
    index = 0
    for lane, anchors, road_material in shoulders:
        polygon = zones.get(f"{lane} lane ground", [])
        for x, length, width, jungle_edge in anchors:
            section = lane_cross_section(polygon, x)
            if section is None:
                continue
            edge = int(jungle_edge == (lane == "bottom"))
            before = lane_cross_section(polygon, x - 2) or section
            after = lane_cross_section(polygon, x + 2) or section
            slope = (after[edge] - before[edge]) / 4
            tangent = Matrix.Rotation(math.atan(slope), 2)
            inset = 0.0 if jungle_edge else (1.0 if edge == 0 else -1.0) * width * 0.45
            center = Vector((x, section[edge] + inset))
            outline = [center + tangent @ p for p in oval(Vector((0, 0)), length, width, index * 1.7)]
            material = "Mat_JungleGround" if jungle_edge else road_material
            ground_patch(col, f"Decor_LaneSurface_{index}", outline, center,
                         0.047 + (index % 2) * 0.002, material)
            index += 1


def dress_lanes(library: PropLibrary, zones: dict, map_definition: dict,
                obstacles: list[list[Vector]]) -> list[tuple]:
    protected = obstacles + [
        [world_point(p) for p in region["polygon"]]
        for region in [*map_definition["ramps"], *map_definition["landmarks"]]
        if region.get("polygon") and (region.get("type") == "bush" or "floorStart" in region)
    ]
    landmarks = [(world_point(lm["position"]), min(10.0, max(4.0, lm["radius"])))
                 for lm in map_definition["landmarks"] if lm["type"] in ("turret", "inhibitor", "nexus")]
    occupied: list[tuple[Vector, float]] = []
    fixtures = []
    def clear(point: Vector, radius: float) -> bool:
        return (all(not is_point_inside_polygon_2d(point, poly)
                    and point_to_polygon_min_dist(point, poly) >= radius for poly in protected)
                and all((other - point).length >= clearance + radius for other, clearance in landmarks + occupied))

    def shoulder(polygon, x, side, asset, scale=1.0):
        section = lane_cross_section(polygon, x)
        if section is None or section[1] - section[0] < 13.5:
            return None
        low, high = section
        boundary = high if side > 0 else low
        library.load(asset)
        size = library.dimensions[asset]
        sx, sy, _ = library.scale_for(asset, (scale, scale, scale))
        radius = math.hypot(size.x * sx, size.y * sy) * 0.56
        for extra in (0.0, 0.7, 1.4, 2.1):
            offset = radius + 0.75 + extra
            if offset + radius > min(5.7, (high - low) * 0.30):
                break
            point = Vector((x, boundary - side * offset))
            if point_to_polygon_min_dist(point, polygon) < radius:
                continue
            if not clear(point, radius):
                continue
            occupied.append((point, radius + 0.35))
            return point
        return None

    for lane in ("top", "bottom"):
        polygon = zones.get(f"{lane} lane ground", [])
        if not polygon:
            continue
        rng = random.Random(f"{lane} lane dressing")
        outer = 1 if lane == "top" else -1
        for i, anchor in enumerate(range(-105, 106, 30)):
            asset = ("light_hanging_lantern", "light_pumpkin_vine_arch", "light_dual_crossroad_lantern")[i % 3]
            for x in (anchor, anchor + 3.5, anchor - 3.5):
                point = shoulder(polygon, x, outer, asset, 1.15)
                if point is not None:
                    aim = point + Vector((2.0 if i % 2 else -2.0, -outer * 5.5))
                    fixtures.append((f"{lane.capitalize()}Lane{i}", point, aim, 0.04,
                                     (1.0, 0.58, 0.25), asset))
                    break
        for side in (-1, 1):
            edge_index = 1 if side > 0 else 0

            def fits_perimeter(point: Vector, radius: float) -> bool:
                section = lane_cross_section(polygon, point.x)
                if section is None or not clear(point, radius + 0.35):
                    return False
                inward = side * (section[edge_index] - point.y)
                return inward + radius < (section[1] - section[0]) * 0.35 and inward - radius > -5.0

            for i, x in enumerate(range(-102, 103, 23)):
                pieces = SUPPLY_VIGNETTE if (i + edge_index) % 3 == 0 else FARM_VIGNETTE
                placed = []
                for shift in (0.0, -4.1, 4.1, -7.5, 7.5):
                    section = lane_cross_section(polygon, x + shift)
                    if section is None:
                        continue
                    for inset in (1.3, 0.0, -1.5, -3.1):
                        point = Vector((x + shift, section[edge_index] - side * inset))
                        yaw = (0.0 if side > 0 else math.pi) + rng.uniform(-0.28, 0.28)
                        group = VignetteAnchor(f"Lane_{lane}_{side}_{i}", point, 0.042, yaw)
                        placed = place_vignette(library, group, pieces, fits_perimeter)
                        if not placed and pieces is SUPPLY_VIGNETTE:
                            placed = place_vignette(library, group, FARM_VIGNETTE, fits_perimeter)
                        if placed:
                            occupied.extend(placed)
                            break
                    if placed:
                        break

            for i, x in enumerate(range(-111, 112, 6)):
                section = lane_cross_section(polygon, x)
                if section is None:
                    continue
                point = Vector((x, section[edge_index] - side * rng.uniform(0.65, 1.75)))
                if clear(point, 0.85):
                    variant = "paving" if (i + edge_index) % 4 == 0 else "verge"
                    asset = f"ground_dressing_{variant}"
                    library.place(asset, f"Decor_RoadVerge_{lane}_{side}_{i}", point, 0.045,
                                  rng.uniform(-0.36, 0.36), (1.15, 1.0, 0.78))

        for i, x in enumerate(range(-91, 92, 12)):
            section = lane_cross_section(polygon, x)
            if section is None:
                continue
            width = section[1] - section[0]
            point = Vector((x, section[0] + width * rng.uniform(0.31, 0.69)))
            if clear(point, 0.55):
                asset = "ground_dressing_paving" if lane == "bottom" or i % 4 == 0 else "ground_dressing_verge"
                library.place(asset, f"Decor_RoadWear_{lane}_{i}", point, 0.042,
                              rng.uniform(-math.pi, math.pi), (0.68, 0.64, 0.46))

        # Give each lane's home-side approach a supply story beyond the outer road edge.
        # This leaves room for the wagon's full footprint next to the perimeter.
        edge_index = 1 if outer > 0 else 0

        def fits_farm_edge(point: Vector, radius: float) -> bool:
            section = lane_cross_section(polygon, point.x)
            if section is None or abs(point.y) + radius >= FOUNDATION_SIZE_Y * 0.5:
                return False
            distance = outer * (point.y - section[edge_index])
            return radius < distance < 18.0 and clear(point, radius + 0.28)

        for side in (-1, 1):
            for x, depth in ((side * 87.0, 7.2), (side * 80.0, 13.2), (side * 98.0, 9.5), (side * 70.0, 12.0)):
                section = lane_cross_section(polygon, x)
                if section is None:
                    continue
                point = Vector((x, section[edge_index] + outer * depth))
                group = VignetteAnchor(f"FarmEdge_{lane}_{side}", point, 0.025, -outer * 0.52)
                placed = place_vignette(library, group, SUPPLY_VIGNETTE, fits_farm_edge)
                if placed:
                    occupied.extend(placed)
                    break

        scatter = random.Random(f"{lane} lane relief and stories")
        for side in (-1, 1):
            edge_index = 1 if side > 0 else 0
            for i, x in enumerate((-88, -48, -9, 33, 75)):
                pieces = (APIARY_VIGNETTE, MARKET_VIGNETTE, MILL_VIGNETTE)[(i + edge_index + (lane == "top")) % 3]
                for shift, inset in ((0, -2.5), (-4, -1.0), (4, -3.1), (6.7, 0.6), (-6.7, -3.9)):
                    section = lane_cross_section(polygon, x + shift)
                    if section is None:
                        continue
                    point = Vector((x + shift, section[edge_index] - side * inset))
                    yaw = (0.0 if side > 0 else math.pi) + scatter.uniform(-0.28, 0.28)
                    group = VignetteAnchor(f"Roadside_{lane}_{side}_{i}", point, 0.043, yaw)
                    props = place_vignette(library, group, pieces, fits_perimeter)
                    if props:
                        occupied.extend(props)
                        break

            for i, anchor in enumerate(range(-110, 111, 3)):
                x = anchor + scatter.uniform(-1.2, 1.2)
                section = lane_cross_section(polygon, x)
                if section is None:
                    continue
                band = (section[1] - section[0]) * scatter.uniform(0.10, 0.29)
                point = Vector((x, section[edge_index] - side * band))
                if not clear(point, 0.95):
                    continue
                if lane == "top":
                    variants = ("straw_drift", "leaf_litter", "verge", "orchard_fruit", "paving")
                else:
                    variants = ("paving", "leaf_litter", "stone_drain", "verge", "straw_drift")
                asset = f"ground_dressing_{variants[(i + edge_index) % len(variants)]}"
                size = scatter.uniform(1.03, 1.52)
                library.place(asset, f"Decor_LaneRelief_{lane}_{side}_{i}", point, 0.045,
                              scatter.uniform(-0.83, 0.83), (size, size * 0.9, 0.64))

            if side != outer:
                continue
            for lm in map_definition["landmarks"]:
                if lm["type"] != "turret" or f"_{'top' if lane == 'top' else 'bot'}_" not in lm["id"]:
                    continue
                center = world_point(lm["position"])
                for shift in (-6.5, 6.5, -9.0, 9.0, -11.5, 11.5):
                    section = lane_cross_section(polygon, center.x + shift)
                    if section is None:
                        continue
                    for inset in (1.3, 2.6, 3.9):
                        point = Vector((center.x + shift, section[edge_index] - side * inset))
                        group = VignetteAnchor(f"TowerShoulder_{lm['id']}", point, 0.044, 0.0 if side > 0 else math.pi)
                        props = place_vignette(library, group, APIARY_VIGNETTE, fits_perimeter)
                        if props:
                            occupied.extend(props)
                            break
                    else:
                        continue
                    break

    dress_lane_surfaces(library.collection, zones)
    return fixtures


def create_light(col, name, kind, position, color, power, *, target=None, reach=None):
    data = bpy.data.lights.new(name, type=kind)
    data.color = color
    data.energy = power
    data.use_shadow = True
    obj = bpy.data.objects.new(name, data)
    col.objects.link(obj)
    obj.location = position
    if target is not None:
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    if reach is not None:
        data.use_custom_distance = True
        data.cutoff_distance = reach
        data.shadow_soft_size = 0.20
    if kind == "SPOT":
        data.spot_size = math.radians(108)
        data.spot_blend = 0.64
    if kind == "SUN":
        data.angle = math.radians(5)
    return obj


def place_local_lantern(library: PropLibrary, name: str, asset: str, point: Vector,
                        aim: Vector, height: float, yaw: float, color: tuple[float, float, float]) -> bool:
    if not library.place(asset, f"Decor_KeyLantern_{name}", point, height, yaw):
        return False
    fixture_height = library.dimensions[asset].z * library.scale_for(asset, (1.0, 1.0, 1.0))[2]
    source = point + (aim - point).normalized() * 0.50
    create_light(library.collection, f"HV_Shadow_{name}", "SPOT", (*source, height + fixture_height * 0.87),
                 color, 420, target=(*aim, height + 0.06), reach=10)
    return True


def create_arena_lights(library: PropLibrary, scene: bpy.types.Scene, landmarks: dict, fixtures: list[tuple]) -> None:
    col = library.collection
    create_light(col, "HV_Moon", "SUN", (-140, -105, 85), (0.53, 0.70, 1.0), 1.35, target=(0, 0, 0))
    world = bpy.data.worlds.get("Harvest Valley Twilight") or bpy.data.worlds.new("Harvest Valley Twilight")
    world.use_nodes = True
    background = world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.21, 0.29, 0.45, 1.0)
    background.inputs["Strength"].default_value = 0.24
    scene.world = world

    # Each of these wide spotlights is anchored to a lantern and aimed over nearby scenery.
    for team, side in (("blue", -1), ("red", 1)):
        shop = landmarks.get(f"{team}_shop")
        if shop:
            point = world_point(shop["position"]) + Vector((side * 9.5, -6.9))
            fixtures.append((f"{team.capitalize()}Terrace", point, point + Vector((-side * 2.0, -5.0)),
                             shop["height"], (1.0, 0.66, 0.36), "light_dual_crossroad_lantern"))
    for landmark, name, offset, aim in (
        ("relic_center", "Creek", (-6.2, 3.3), (0.5, -0.2)),
        ("boss_vilemaw", "Bramblehorn", (10.0, 5.8), (6.0, 0.0)),
    ):
        if landmark in landmarks:
            center = world_point(landmarks[landmark]["position"])
            fixtures.append((name, center + Vector(offset), center + Vector(aim), 0.12,
                             (1.0, 0.69, 0.33), "light_hanging_lantern"))

    for name, point, aim, height, color, asset in fixtures:
        direction = (aim - point).normalized()
        yaw = facing(direction) - math.pi / 2
        if not library.place(asset, f"Decor_KeyLantern_{name}", point, height, yaw, (1.15, 1.15, 1.15)):
            continue
        source = point + direction * 0.95
        elevation = library.dimensions[asset].z * 0.94
        create_light(col, f"HV_Shadow_{name}", "SPOT", (*source, height + elevation), color, 1250,
                     target=(*aim, height + 0.10), reach=19)

    for landmark, side, color in (
        ("altar_west", -1, (1.0, 0.61, 0.28)),
        ("altar_east", 1, (1.0, 0.55, 0.25)),
        ("blue_nexus", -1, (0.29, 0.76, 1.0)),
        ("red_nexus", 1, (1.0, 0.36, 0.59)),
    ):
        if landmark not in landmarks:
            continue
        lm = landmarks[landmark]
        center = world_point(lm["position"])
        point = center + Vector((side * 5.0, 3.0 if lm["type"] == "altar" else -4.2))
        asset = "light_firefly_jar_post" if lm["type"] == "altar" else f"light_pedestal_brazier_{lm['team']}"
        if not library.place(asset, f"Decor_KeyLantern_{landmark}", point, lm["height"] + 0.03, facing(center - point)):
            continue
        source = point + (center - point).normalized() * 0.84
        create_light(col, f"HV_Shadow_{landmark}", "SPOT", (*source, lm["height"] + 2.25), color, 590,
                     target=(*center, lm["height"] + 0.10), reach=13)


def merge_static_terrain_quadrants(context: bpy.types.Context, col: bpy.types.Collection) -> None:
    """Merge repeated static walls, crop beds, and edge-blend aprons by West/East arena half."""
    groups: dict[str, list[bpy.types.Object]] = {}
    for obj in list(col.objects):
        if obj.type != "MESH" or not obj.data.polygons:
            continue
        corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        cx = sum(p.x for p in corners) / len(corners)
        half = "East" if cx >= 0 else "West"
        name = obj.name
        if name.startswith("Wall_") and not name.startswith("WallDressing_"):
            groups.setdefault(f"Wall_Half_{half}", []).append(obj)
        elif name.startswith("Decor_CropBed_"):
            groups.setdefault(f"Decor_CropBed_Half_{half}", []).append(obj)
        elif name.startswith(("WallDressing_Crop_", "Decor_CampApron_", "Decor_WellApron_", "Decor_BridgeLanding_")):
            mat_name = obj.data.materials[0].name if obj.data.materials else "default"
            groups.setdefault(f"Decor_Patch_{mat_name}_{half}", []).append(obj)

    for target_name, objs in groups.items():
        if len(objs) < 2:
            if objs:
                objs[0].name = target_name
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objs:
            obj.select_set(True)
        context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        objs[0].name = target_name
        objs[0].data.name = target_name


def dress_arena(context, col, regions, map_definition) -> None:
    library = PropLibrary(context, col)
    landmarks = {lm["id"]: lm for lm in map_definition["landmarks"]}
    obstacles = [[world_point(p) for p in polygon] for polygon in map_definition["staticObstacles"]]
    zones = {label: extract_world_points_2d(shape) for _, label, shape in regions}
    lanes = [zones[label] for label in ("top lane ground", "bottom lane ground") if label in zones]
    routes = [*obstacles, *lanes]
    routes.extend([world_point(point) for point in area["polygon"]]
                  for area in [*map_definition["ramps"], *landmarks.values()]
                  if area.get("polygon") and (area.get("type") == "bush" or "floorStart" in area))
    create_foundation_slab("Border_OrchardBackdrop", col, 455, 270, 1.0, -0.61, "Mat_Foundation")

    dress_barriers(library, regions, map_definition)
    dress_brush(library, map_definition["landmarks"])
    dress_landmarks(library, landmarks, obstacles, routes)
    if "relic_center" in landmarks:
        dress_creek(library, world_point(landmarks["relic_center"]["position"]))

    jungle = zones.get("jungle ground", [])

    def jungle_relief_fits(point: Vector, radius: float) -> bool:
        return (is_point_inside_polygon_2d(point, jungle)
                and all(not is_point_inside_polygon_2d(point, poly)
                        and point_to_polygon_min_dist(point, poly) > radius for poly in [*obstacles, *lanes])
                and all((world_point(lm["position"]) - point).length > min(5.5, lm["radius"]) + radius
                        for lm in landmarks.values() if lm["type"] != "bush"))

    dress_jungle_paths(library, jungle, jungle_relief_fits)
    if len(zones.get("vilemaw camp", ())) >= 3 and "boss_vilemaw" in landmarks:
        center = world_point(landmarks["boss_vilemaw"]["position"])
        add_crop_circle(col, center, zones["vilemaw camp"])
        library.place("obj_crop_circle_pit", "Decor_BramblehornGate", center + Vector((0, 9.0)), 0.11)
        for side in (-1, 1):
            library.place("prop_ancient_standing_stone_glowing_rune", f"Decor_PitMenhir_{side}",
                          center + Vector((side * 17.5, 5.0)), 0.11, -side * 0.35)
            place_local_lantern(library, f"PitPumpkins_{'West' if side < 0 else 'East'}",
                                "light_pumpkin_cluster_emerald", center + Vector((side * 11.0, 10.0)),
                                center + Vector((side * 8.0, 6.0)), 0.11, side * 0.7, (0.45, 1.0, 0.49))

    dress_terraces(library, map_definition)
    fixtures = dress_lanes(library, zones, map_definition, obstacles)
    create_arena_lights(library, context.scene, landmarks, fixtures)
    library.release_templates()
    merge_static_terrain_quadrants(context, col)
    groups = {obj.name.rsplit("_", 2)[0] for obj in col.objects if obj.name.startswith("Decor_Group_")}
    print(f"Harvest Valley placed {len(groups)} perimeter prop vignettes.")
    base_assets = [directory.name for directory in (MAP_DIRECTORY.parents[0] / "asset_generation" / "props").iterdir()
                   if directory.is_dir()]
    unused = [asset for asset in sorted(base_assets)
              if not any(variant == asset or variant.startswith(f"{asset}_") for variant in library.placed_assets)]
    print(f"Harvest Valley placed {len(base_assets) - len(unused)}/{len(base_assets)} prop families "
          f"({len(library.placed_assets)} variants).")
    if unused:
        print("Unused prop families:", ", ".join(unused))


def render_review(context: bpy.types.Context, map_definition: dict, directory: Path) -> None:
    directory.mkdir(parents=True, exist_ok=True)
    scene = context.scene
    previous_camera = scene.camera
    camera_data = bpy.data.cameras.new("Harvest Valley review")
    camera = bpy.data.objects.new(camera_data.name, camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1152
    scene.render.resolution_y = 768
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    camera_data.lens = 37.0
    camera_data.clip_end = 600
    fill = create_light(scene.collection, "Preview sky fill", "SUN", (60, 10, 180),
                        (0.64, 0.74, 1.0), 0.45, target=(0, 0, 0))
    fill.data.use_shadow = False

    landmarks = {lm["id"]: lm for lm in map_definition["landmarks"]}
    targets = {"top-lane": (0, 21, 0), "bottom-lane": (0, -65, 0)}
    for name, landmark_id in (
        ("blue-farmstead", "blue_shop"), ("red-orchard", "red_shop"),
        ("west-jungle", "altar_west"), ("east-jungle", "altar_east"),
        ("center-creek", "relic_center"), ("bramblehorn", "boss_vilemaw"),
        ("top-lane-west", "blue_top_turret"), ("top-lane-east", "red_top_turret"),
        ("bottom-lane-west", "blue_bot_turret"), ("bottom-lane-east", "red_bot_turret"),
        ("scarecrow-camp", "blue_wolf_camp"), ("badger-camp", "blue_golem_camp"),
        ("crow-camp", "blue_wraith_camp"), ("red-badger-camp", "red_golem_camp"),
    ):
        if landmark_id in landmarks:
            landmark = landmarks[landmark_id]
            point = world_point(landmark["position"])
            if name == "blue-farmstead":
                point += Vector((-7.2, -8))
            if name == "red-orchard":
                point += Vector((7.2, -8))
            targets[name] = (*point, landmark["height"])
    for spawn in map_definition["spawns"]:
        point = world_point(spawn["position"])
        side = -1 if spawn["team"] == "blue" else 1
        targets[f"{spawn['team']}-backdrop"] = (point.x + side * 14, point.y + 3, spawn["height"])
    targets.update({
        "blue-pit-entrance": (-31, 44, 0),
        "blue-jungle-entrance": (-86, 30, 0),
        "red-mid-entrance": (34, 15, 0),
        "bottom-mid-entrance": (0, -49, 0),
    })
    for ramp in map_definition["ramps"]:
        entry = world_point(ramp["entryPointA"])
        crest = world_point(ramp["entryPointB"])
        point = entry.lerp(crest, 0.46)
        height = ramp["heightStart"] + 0.46 * (ramp["heightEnd"] - ramp["heightStart"])
        targets[ramp["id"]] = (*point, height)

    beta = math.radians(34)
    offset = Vector((0.0, -40 * math.sin(beta), 40 * math.cos(beta)))
    try:
        for name, point in targets.items():
            target = Vector(point)
            camera.location = target + offset
            camera.rotation_euler = (-offset).to_track_quat("-Z", "Y").to_euler()
            scene.render.filepath = str(directory / f"{name}.png")
            bpy.ops.render.render(write_still=True)
    finally:
        scene.camera = previous_camera
        bpy.data.objects.remove(camera, do_unlink=True)
        bpy.data.cameras.remove(camera_data)
        fill_data = fill.data
        bpy.data.objects.remove(fill, do_unlink=True)
        bpy.data.lights.remove(fill_data)


# =============================================================================
# 8. EXPORT PIPELINE (GLB + STRICT CONTRACT JSON)
# =============================================================================
def resolve_export_path(raw_path_str: str) -> Path:
    """
    Safely resolves export paths relative to the folder containing the .blend file
    or the current working directory, preventing 'file.blend' from being treated as a folder.
    """
    clean_str = raw_path_str.strip()

    # 1. Determine base folder
    if bpy.data.filepath:
        base_dir = Path(bpy.data.filepath).resolve().parent
    else:
        base_dir = Path.cwd()

    # Look upwards up to 4 levels for a workspace root that contains 'packages'
    search_dir = base_dir
    found_root = base_dir
    for _ in range(5):
        if (search_dir / "packages").is_dir():
            found_root = search_dir
            break
        if search_dir.parent == search_dir:
            break
        search_dir = search_dir.parent

    # 2. Handle Blender's '//' prefix or pure relative paths
    if clean_str.startswith("//"):
        rel_clean = clean_str[2:].lstrip("/\\")
        target_path = base_dir / rel_clean
    elif os.path.isabs(clean_str):
        target_path = Path(clean_str)
    else:
        target_path = found_root / clean_str

    return target_path.resolve()


def export_zoonexus_assets(
    context: bpy.types.Context,
    custom_via_path: str = "",
    glb_rel_path: str = DEFAULT_GLB_REL_PATH,
    json_rel_path: str = DEFAULT_JSON_REL_PATH,
) -> Tuple[Path, Path]:
    if context.object and context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    map_def = generate_harvest_valley_map(context, custom_via_path)
    p_glb = resolve_export_path(glb_rel_path)
    p_json = resolve_export_path(json_rel_path)

    p_glb.parent.mkdir(parents=True, exist_ok=True)
    p_json.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.object.select_all(action="DESELECT")
    col = bpy.data.collections[COLLECTION_NAME]
    for obj in col.objects:
        obj.select_set(True)
    with tempfile.TemporaryDirectory(prefix="harvest-valley-", dir=p_glb.parent) as directory:
        staged_glb = Path(directory) / p_glb.name
        result = bpy.ops.export_scene.gltf(
            filepath=str(staged_glb),
            use_selection=True,
            export_format="GLB",
            export_lights=True,
            export_tangents=True,
            export_import_convert_lighting_mode="COMPAT",
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_frame_range=False,
        )
        if "FINISHED" not in result:
            raise RuntimeError("Harvest Valley GLB export was cancelled.")
        from optimize_arena_glb import optimize_glb_file
        optimize_glb_file(staged_glb)
        # A local game or dev server can briefly hold the old GLB open on Windows.
        for attempt in range(8):
            try:
                staged_glb.replace(p_glb)
                break
            except PermissionError as error:
                if attempt == 7:
                    raise RuntimeError(f"Cannot replace {p_glb}. Close any process holding the map open.") from error
                time.sleep(0.4)

    json_output = json.dumps(map_def, indent=2)
    if not p_json.is_file() or p_json.read_text(encoding="utf-8") != json_output:
        p_json.write_text(json_output, encoding="utf-8")
    return p_glb, p_json


# =============================================================================
# 9. BLENDER 3D VIEWPORT SIDEBAR (N-PANEL) UI & OPERATORS
# =============================================================================


class ZoonexusMapSettings(PropertyGroup):
    via_json_path: StringProperty(
        name="VIA JSON File",
        description="Optional path to external VIA JSON file (leave blank to use embedded DEFAULT_VIA_DATA)",
        default="",
        subtype="FILE_PATH",
    )
    glb_export_path: StringProperty(
        name="GLB Output",
        description="Target path for exported Harvest Valley GLB model",
        default=DEFAULT_GLB_REL_PATH,
        subtype="FILE_PATH",
    )
    json_export_path: StringProperty(
        name="JSON Output",
        description="Target path for exported Harvest Valley collision/nav JSON",
        default=DEFAULT_JSON_REL_PATH,
        subtype="FILE_PATH",
    )


class ZOONEXUS_OT_regenerate_map(Operator):
    bl_idname = "zoonexus.regenerate_map"
    bl_label = "Re-Generate from JSON"
    bl_description = (
        "Rebuild the HarvestValley 3D arena collection from the VIA JSON annotations"
    )
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context: bpy.types.Context):
        settings = context.scene.zoonexus_map_settings
        try:
            map_def = generate_harvest_valley_map(context, settings.via_json_path)
            self.report(
                {"INFO"},
                f"Generated HarvestValley: {len(map_def['platforms'])} platforms, "
                f"{len(map_def['ramps'])} ramps, {len(map_def['landmarks'])} landmarks.",
            )
            return {"FINISHED"}
        except Exception as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class ZOONEXUS_OT_export_map(Operator):
    bl_idname = "zoonexus.export_map"
    bl_label = "Export to Zoonexus (GLB + JSON)"
    bl_description = (
        "Generate and export harvest_valley.glb and harvest_valley.json"
    )
    bl_options = {"REGISTER"}

    def execute(self, context: bpy.types.Context):
        settings = context.scene.zoonexus_map_settings
        try:
            glb_path, json_path = export_zoonexus_assets(
                context,
                custom_via_path=settings.via_json_path,
                glb_rel_path=settings.glb_export_path,
                json_rel_path=settings.json_export_path,
            )
            self.report(
                {"INFO"},
                f"Exported GLB -> {glb_path.name} | JSON -> {json_path.name}",
            )
            return {"FINISHED"}
        except Exception as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}


class ZOONEXUS_PT_sidebar_panel(Panel):
    bl_label = "Zoonexus Map Pipeline"
    bl_idname = "ZOONEXUS_PT_sidebar_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Tool"

    def draw(self, context: bpy.types.Context):
        layout = self.layout
        settings = getattr(context.scene, "zoonexus_map_settings", None)
        if not settings:
            layout.label(text="Settings not initialized", icon="ERROR")
            return

        box_in = layout.box()
        box_in.label(text="Input Annotations (VIA)", icon="FILE_TEXT")
        box_in.prop(settings, "via_json_path", text="")

        col_gen = layout.column(align=True)
        col_gen.scale_y = 1.3
        col_gen.operator("zoonexus.regenerate_map", icon="FILE_REFRESH")

        layout.separator()

        box_out = layout.box()
        box_out.label(text="Export Targets", icon="EXPORT")
        box_out.prop(settings, "glb_export_path", text="GLB")
        box_out.prop(settings, "json_export_path", text="JSON")

        col_exp = layout.column(align=True)
        col_exp.scale_y = 1.4
        col_exp.operator("zoonexus.export_map", icon="SCENE_DATA")


CLASSES = (
    ZoonexusMapSettings,
    ZOONEXUS_OT_regenerate_map,
    ZOONEXUS_OT_export_map,
    ZOONEXUS_PT_sidebar_panel,
)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.zoonexus_map_settings = bpy.props.PointerProperty(
        type=ZoonexusMapSettings
    )


def unregister():
    if hasattr(bpy.types.Scene, "zoonexus_map_settings"):
        del bpy.types.Scene.zoonexus_map_settings
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)


def run_cli(args: List[str]) -> None:
    parser = argparse.ArgumentParser(description="Zoonexus Harvest Valley headless Blender generator")
    parser.add_argument("--export", action="store_true", help="Generate and export GLB + JSON assets")
    parser.add_argument("--via", default="", help="Optional path to VIA annotations JSON")
    parser.add_argument("--preview-dir", help="Optional directory for gameplay-angle Blender renders")
    parsed, _ = parser.parse_known_args(args)

    if parsed.export:
        glb_path, json_path = export_zoonexus_assets(
            bpy.context,
            custom_via_path=parsed.via,
        )
        print(f"Zoonexus exported GLB -> {glb_path}")
        print(f"Zoonexus exported JSON -> {json_path}")
        if parsed.preview_dir:
            map_definition = json.loads(json_path.read_text(encoding="utf-8"))
    else:
        map_definition = generate_harvest_valley_map(bpy.context, custom_via_path=parsed.via)

    if parsed.preview_dir:
        render_review(bpy.context, map_definition, resolve_export_path(parsed.preview_dir))


if __name__ == "__main__":
    register()
    cli_args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if cli_args:
        run_cli(cli_args)
    else:
        # Automatically generate the arena if harvest_valley_labels.json is found
        try:
            generate_harvest_valley_map(bpy.context)
        except Exception as exc:
            print(f"Zoonexus auto-generation skipped: {exc}")
