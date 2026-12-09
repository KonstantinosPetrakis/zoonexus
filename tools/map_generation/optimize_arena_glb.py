# -*- coding: utf-8 -*-
"""Compact material batching, bush consolidation, and spatial chunking for Harvest Valley GLB."""

from __future__ import annotations

import hashlib
import json
import math
import os
import struct
import tempfile
import time
import zlib
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import bpy
import numpy as np

GLTF_BYTE = 5120
GLTF_UNSIGNED_BYTE = 5121
GLTF_SHORT = 5122
GLTF_UNSIGNED_SHORT = 5123
GLTF_UNSIGNED_INT = 5125
GLTF_FLOAT = 5126
GLTF_ARRAY_BUFFER = 34962
GLTF_ELEMENT_ARRAY_BUFFER = 34963
GLB_JSON_CHUNK = 0x4E4F534A
GLB_BIN_CHUNK = 0x004E4942

_DTYPE_MAP = {
    GLTF_BYTE: np.dtype("<i1"),
    GLTF_UNSIGNED_BYTE: np.dtype("<u1"),
    GLTF_SHORT: np.dtype("<i2"),
    GLTF_UNSIGNED_SHORT: np.dtype("<u2"),
    GLTF_UNSIGNED_INT: np.dtype("<u4"),
    GLTF_FLOAT: np.dtype("<f4"),
}
_TYPE_COUNTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def _encode_png_rgba(rgba: np.ndarray) -> bytes:
    """Encode a uint8 (H, W, 4) or (H, W, 3) array as PNG bytes using zlib."""
    h, w, ch = rgba.shape
    color_type = 6 if ch == 4 else 2
    raw = b"".join(b"\x00" + rgba[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, color_type, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, level=6))
        + chunk(b"IEND", b"")
    )


def _decode_image_rgba(raw_bytes: bytes, mime: str) -> np.ndarray:
    """Decode embedded PNG/JPEG bytes via Blender's image loader into uint8 (H, W, 4) top-down."""
    ext = ".jpg" if "jpeg" in mime or "jpg" in mime else ".png"
    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)
    try:
        img = bpy.data.images.load(str(tmp_path), check_existing=False)
        try:
            w, h = img.size
            buf = np.empty((h, w, 4), dtype=np.float32)
            img.pixels.foreach_get(buf.ravel())
            return np.clip(np.rint(buf[::-1] * 255.0), 0, 255).astype(np.uint8)
        finally:
            bpy.data.images.remove(img)
    finally:
        tmp_path.unlink(missing_ok=True)


def _resize_bilinear(arr: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    h, w, _ = arr.shape
    if (w, h) == (target_w, target_h):
        return arr
    ys = np.linspace(0, h - 1, target_h)
    xs = np.linspace(0, w - 1, target_w)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    wy = (ys - y0)[:, None, None]
    wx = (xs - x0)[None, :, None]
    out = (
        arr[y0[:, None], x0[None, :]] * (1.0 - wx) * (1.0 - wy)
        + arr[y0[:, None], x1[None, :]] * wx * (1.0 - wy)
        + arr[y1[:, None], x0[None, :]] * (1.0 - wx) * wy
        + arr[y1[:, None], x1[None, :]] * wx * wy
    )
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def _node_trs_to_mat4(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    t = node.get("translation", [0.0, 0.0, 0.0])
    s = node.get("scale", [1.0, 1.0, 1.0])
    qx, qy, qz, qw = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    rot = np.array(
        [
            [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw), 0.0],
            [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw), 0.0],
            [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy), 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    mat = rot @ np.diag([s[0], s[1], s[2], 1.0])
    mat[0, 3], mat[1, 3], mat[2, 3] = t[0], t[1], t[2]
    return mat


def _next_pow2(v: int) -> int:
    return 1 << (max(1, v) - 1).bit_length()


def _weld_vertices(
    pos: np.ndarray, norm: np.ndarray, col_u8: np.ndarray, uv: np.ndarray, idx: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Deduplicate identical (position, normal, color, uv) vertices to shrink buffers and boost cache."""
    if len(pos) < 32:
        return pos, norm, col_u8, uv, idx
    q_pos = np.rint(pos * 1000.0).astype(np.int32)
    q_norm = np.rint(norm * 500.0).astype(np.int16)
    q_uv = np.rint(uv * 8192.0).astype(np.int32)
    packed = np.column_stack((q_pos, q_norm, col_u8, q_uv))
    packed_bytes = np.ascontiguousarray(packed).view(np.dtype((np.void, packed.shape[1] * packed.dtype.itemsize))).ravel()
    _, first_occ, inv = np.unique(packed_bytes, return_index=True, return_inverse=True)
    if len(first_occ) >= len(pos) * 0.9:
        return pos, norm, col_u8, uv, idx
    order = np.argsort(first_occ)
    remap = np.empty_like(order)
    remap[order] = np.arange(len(order))
    keep = first_occ[order]
    new_idx = remap[inv[idx]].astype(np.uint32)
    return pos[keep], norm[keep], col_u8[keep], uv[keep], new_idx


@dataclass
class _GlbContext:
    gltf: dict
    blob: bytearray
    image_remap: dict[int, int] = field(default_factory=dict)
    decoded_cache: dict[int, np.ndarray] = field(default_factory=dict)
    image_hash_by_id: dict[int, str] = field(default_factory=dict)

    def read_acc(self, idx: int) -> np.ndarray:
        a = self.gltf["accessors"][idx]
        bv = self.gltf["bufferViews"][a["bufferView"]]
        dt = _DTYPE_MAP[a["componentType"]]
        cols = _TYPE_COUNTS[a["type"]]
        offset = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", cols * dt.itemsize)
        arr = np.ndarray((a["count"], cols), dt, buffer=self.blob, offset=offset, strides=(stride, dt.itemsize)).copy()
        if a.get("normalized") and np.issubdtype(dt, np.integer):
            arr = arr.astype(np.float32) / float(np.iinfo(dt).max)
        return arr

    def append_view(self, data: bytes, target: int | None = None) -> int:
        pad = (-len(self.blob)) % 4
        if pad:
            self.blob.extend(b"\x00" * pad)
        idx = len(self.gltf["bufferViews"])
        entry: dict = {"buffer": 0, "byteOffset": len(self.blob), "byteLength": len(data)}
        if target is not None:
            entry["target"] = target
        self.gltf["bufferViews"].append(entry)
        self.blob.extend(data)
        return idx

    def put_acc(self, arr: np.ndarray, comp_type: int = GLTF_FLOAT, target: int | None = None, *, normalized: bool = False) -> int:
        dt = _DTYPE_MAP[comp_type]
        arr2 = np.ascontiguousarray(arr.reshape(len(arr), -1), dtype=dt)
        type_str = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}[arr2.shape[1]]
        idx = len(self.gltf["accessors"])
        acc: dict = {
            "bufferView": self.append_view(arr2.tobytes(), target),
            "componentType": comp_type,
            "count": len(arr2),
            "type": type_str,
        }
        if normalized:
            acc["normalized"] = True
        if comp_type == GLTF_FLOAT and type_str == "VEC3":
            acc["min"] = [float(x) for x in arr2.min(axis=0)]
            acc["max"] = [float(x) for x in arr2.max(axis=0)]
        self.gltf["accessors"].append(acc)
        return idx

    def get_tex_rgba(self, tex_info: dict | None) -> tuple[str, np.ndarray] | None:
        if not tex_info:
            return None
        src_idx = self.gltf["textures"][tex_info["index"]].get("source")
        if src_idx is None:
            return None
        src_idx = self.image_remap.get(src_idx, src_idx)
        if src_idx not in self.decoded_cache:
            img_def = self.gltf.get("images", [])[src_idx]
            bv = self.gltf["bufferViews"][img_def["bufferView"]]
            off = bv.get("byteOffset", 0)
            self.decoded_cache[src_idx] = _decode_image_rgba(
                bytes(self.blob[off : off + bv["byteLength"]]),
                img_def.get("mimeType", "image/png"),
            )
        return self.image_hash_by_id.get(src_idx, str(src_idx)), self.decoded_cache[src_idx]

    def add_png_texture(self, rgba: np.ndarray, name: str) -> dict:
        png = _encode_png_rgba(rgba)
        img_idx = len(self.gltf["images"])
        self.gltf["images"].append({"bufferView": self.append_view(png), "mimeType": "image/png", "name": name})
        tex_idx = len(self.gltf["textures"])
        self.gltf["textures"].append({"source": img_idx})
        return {"index": tex_idx}


def _dedupe_images(ctx: _GlbContext) -> None:
    images_list = ctx.gltf.get("images", [])
    hash_to_image_idx: dict[str, int] = {}
    for idx, img_def in enumerate(images_list):
        if "bufferView" not in img_def:
            ctx.image_remap[idx] = idx
            continue
        bv = ctx.gltf["bufferViews"][img_def["bufferView"]]
        off = bv.get("byteOffset", 0)
        img_bytes = bytes(ctx.blob[off : off + bv["byteLength"]])
        digest = hashlib.sha256(img_bytes).hexdigest()
        if digest in hash_to_image_idx:
            ctx.image_remap[idx] = hash_to_image_idx[digest]
        else:
            hash_to_image_idx[digest] = idx
            ctx.image_remap[idx] = idx
            ctx.image_hash_by_id[idx] = digest

    for tex in ctx.gltf.get("textures", []):
        if "source" in tex and tex["source"] in ctx.image_remap:
            tex["source"] = ctx.image_remap[tex["source"]]


def _collect_node_hierarchy(gltf: dict) -> tuple[set[int], dict[int, list[int]], dict[int, int]]:
    nodes = gltf.get("nodes", [])
    animated_nodes: set[int] = set()
    for anim in gltf.get("animations", []):
        for ch in anim.get("channels", []):
            tgt = ch.get("target", {}).get("node")
            if tgt is not None:
                animated_nodes.add(tgt)

    children_map: dict[int, list[int]] = {}
    parent_map: dict[int, int] = {}
    for idx, n in enumerate(nodes):
        for c in n.get("children", []):
            children_map.setdefault(idx, []).append(c)
            parent_map[c] = idx

    protected_nodes: set[int] = set(animated_nodes)
    stack = list(animated_nodes)
    while stack:
        cur = stack.pop()
        for c in children_map.get(cur, []):
            if c not in protected_nodes:
                protected_nodes.add(c)
                stack.append(c)
    for idx in list(animated_nodes):
        p = parent_map.get(idx)
        while p is not None:
            protected_nodes.add(p)
            p = parent_map.get(p)

    return protected_nodes, children_map, parent_map


def _is_static_prop_node(idx: int, nodes: list[dict], protected_nodes: set[int], children_map: dict[int, list[int]]) -> bool:
    if idx in protected_nodes or idx in children_map:
        return False
    n = nodes[idx]
    if "mesh" not in n or "skin" in n:
        return False
    name = n.get("name", "")
    low = name.lower()
    if any(k in low for k in ("turret", "tower", "inhibitor", "nexus", "shop", "vendor", "relic")):
        return False
    if name.startswith(("Decor_CropBed_", "Decor_Creek_", "Decor_BramblehornCropCircle", "Decor_Patch_", "Decor_KeyLantern_")):
        return False
    return name.startswith(("Decor_", "WallDressing_"))


def _can_optimize_primitive(prim: dict, materials: list[dict]) -> bool:
    if "material" not in prim:
        return False
    at = prim.get("attributes", {})
    if "JOINTS_0" in at or "POSITION" not in at or "NORMAL" not in at:
        return False
    mat = materials[prim["material"]]
    if mat.get("alphaMode", "OPAQUE") != "OPAQUE":
        return False
    return not ("extensions" in mat or "normalTexture" in mat or "occlusionTexture" in mat)


def _optimize_vertex_fetch(
    pos: np.ndarray, norm: np.ndarray, col_u8: np.ndarray, uv: np.ndarray, idx: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Reorder vertices by first-use order in the index buffer for sequential GPU vertex-cache fetch."""
    if len(idx) == 0 or len(pos) < 32:
        return pos, norm, col_u8, uv, idx
    first_use = np.full(len(pos), len(idx), dtype=np.int64)
    # Assign earliest index occurrence via reversed write
    rev_idx = idx[::-1]
    rev_pos = np.arange(len(idx) - 1, -1, -1, dtype=np.int64)
    first_use[rev_idx] = rev_pos
    used_mask = first_use < len(idx)
    used_verts = np.flatnonzero(used_mask)
    if len(used_verts) == 0:
        return pos, norm, col_u8, uv, idx
    order = used_verts[np.argsort(first_use[used_verts], kind="mergesort")]
    remap = np.empty(len(pos), dtype=np.uint32)
    remap[order] = np.arange(len(order), dtype=np.uint32)
    return pos[order], norm[order], col_u8[order], uv[order], remap[idx]


def _merge_and_weld_primitives(
    ctx: _GlbContext,
    parts: list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
    mat_id: int,
) -> dict:
    all_pos, all_norm, all_col, all_uv, all_idx = [], [], [], [], []
    v_off = 0
    for pos, norm, col_u8, uv, idx in parts:
        all_pos.append(pos)
        all_norm.append(norm)
        all_col.append(col_u8)
        all_uv.append(uv)
        all_idx.append(idx + v_off)
        v_off += len(pos)
    pos_c, norm_c, col_c, uv_c, idx_c = _weld_vertices(
        np.concatenate(all_pos), np.concatenate(all_norm), np.concatenate(all_col), np.concatenate(all_uv), np.concatenate(all_idx)
    )
    pos_c, norm_c, col_c, uv_c, idx_c = _optimize_vertex_fetch(pos_c, norm_c, col_c, uv_c, idx_c)
    return {
        "attributes": {
            "POSITION": ctx.put_acc(pos_c, GLTF_FLOAT, GLTF_ARRAY_BUFFER),
            "NORMAL": ctx.put_acc(norm_c, GLTF_FLOAT, GLTF_ARRAY_BUFFER),
            "COLOR_0": ctx.put_acc(col_c, GLTF_UNSIGNED_BYTE, GLTF_ARRAY_BUFFER, normalized=True),
            "TEXCOORD_0": ctx.put_acc(uv_c, GLTF_FLOAT, GLTF_ARRAY_BUFFER),
        },
        "indices": ctx.put_acc(idx_c, GLTF_UNSIGNED_INT if len(pos_c) > 65535 else GLTF_UNSIGNED_SHORT, GLTF_ELEMENT_ARRAY_BUFFER),
        "material": mat_id,
    }


def _compact_index_table(items: list[dict], used_indices: set[int]) -> tuple[list[dict], dict[int, int]]:
    remap: dict[int, int] = {}
    compacted: list[dict] = []
    for old_idx in sorted(used_indices):
        remap[old_idx] = len(compacted)
        compacted.append(items[old_idx])
    return compacted, remap


def _build_shared_prop_atlas(
    ctx: _GlbContext, prop_node_ids: list[int], bush_node_ids: list[int]
) -> tuple[dict, dict, dict, dict[bool, int], int, int]:
    nodes = ctx.gltf.get("nodes", [])
    materials = ctx.gltf.get("materials", [])
    palette_keys: dict[tuple, int] = {}
    palette_entries: list[tuple[float, float, tuple[float, float, float]]] = []
    tile_records: dict[tuple, dict] = {}
    prim_assignment: dict[tuple[int, int], tuple[str, object]] = {}

    def get_palette_idx(rough: float, metal: float, emit: tuple[float, float, float]) -> int:
        key = (round(rough, 3), round(metal, 3), tuple(round(c, 3) for c in emit))
        if key not in palette_keys:
            palette_keys[key] = len(palette_entries)
            palette_entries.append((key[0], key[1], key[2]))
        return palette_keys[key]

    def inspect_mesh_primitives(mesh_idx: int, force_atlas: bool = False) -> None:
        mesh = ctx.gltf["meshes"][mesh_idx]
        for p_idx, prim in enumerate(mesh.get("primitives", [])):
            if (mesh_idx, p_idx) in prim_assignment or not _can_optimize_primitive(prim, materials):
                continue
            mat = materials[prim["material"]]
            pm = mat.get("pbrMetallicRoughness", {})
            ds = bool(mat.get("doubleSided", False))
            al = ctx.get_tex_rgba(pm.get("baseColorTexture"))
            mr = ctx.get_tex_rgba(pm.get("metallicRoughnessTexture"))
            em = ctx.get_tex_rgba(mat.get("emissiveTexture"))
            emit_factor = tuple(float(x) for x in mat.get("emissiveFactor", [0.0, 0.0, 0.0]))
            if em is not None or any(c > 0.0 for c in emit_factor):
                continue
            rough_factor = float(pm.get("roughnessFactor", 1.0))
            metal_factor = float(pm.get("metallicFactor", 1.0))

            if al is None and mr is None and em is None:
                prim_assignment[(mesh_idx, p_idx)] = ("palette", (ds, get_palette_idx(rough_factor, metal_factor, emit_factor)))
                continue

            at = prim["attributes"]
            if "TEXCOORD_0" not in at or "indices" not in prim:
                continue
            uv = ctx.read_acc(at["TEXCOORD_0"])
            tri = ctx.read_acc(prim["indices"]).reshape(-1, 3)
            local_uv = uv[tri] - np.floor(uv[tri].min(axis=1)).astype(np.int32)[:, None, :]
            max_uv = local_uv.reshape(-1, 2).max(axis=0)
            if not force_atlas and (max_uv[0] > 4.5 or max_uv[1] > 4.5):
                continue

            ims = [x[1] for x in (al, mr, em) if x is not None]
            raw_w = max([im.shape[1] for im in ims] or [16])
            raw_h = max([im.shape[0] for im in ims] or [16])
            max_tile_px, pad = 240, 4
            src_w = max(32, min(192, raw_w, int(max_tile_px / max(1.0, float(max_uv[0])))))
            src_h = max(32, min(192, raw_h, int(max_tile_px / max(1.0, float(max_uv[1])))))
            tw = max(1, int(math.ceil(max_uv[0] * src_w))) + 2 * pad
            th = max(1, int(math.ceil(max_uv[1] * src_h))) + 2 * pad
            tile_key = (
                al[0] if al else None, mr[0] if mr else None, em[0] if em else None,
                round(rough_factor, 3), round(metal_factor, 3),
                tuple(round(c, 3) for c in emit_factor), tw, th, src_w, src_h,
            )
            if tile_key not in tile_records:
                tile_records[tile_key] = {
                    "key": tile_key, "al": al[1] if al else None, "mr": mr[1] if mr else None,
                    "em": em[1] if em else None, "rough": rough_factor, "metal": metal_factor,
                    "emit": emit_factor, "tw": tw, "th": th, "w": src_w, "h": src_h, "pad": pad,
                }
            prim_assignment[(mesh_idx, p_idx)] = ("atlas", (ds, tile_key))

    for i in prop_node_ids:
        inspect_mesh_primitives(nodes[i]["mesh"], force_atlas=False)
    for i in bush_node_ids:
        inspect_mesh_primitives(nodes[i]["mesh"], force_atlas=True)

    swatch_pitch, pal_cols = 8, 16
    pal_rows = max(1, (len(palette_entries) + pal_cols - 1) // pal_cols) if palette_entries else 0
    pal_block_w, pal_block_h = pal_cols * swatch_pitch, pal_rows * swatch_pitch

    tiles = sorted(tile_records.values(), key=lambda t: (-t["th"], -t["tw"]))
    total_area = pal_block_w * pal_block_h + sum(t["tw"] * t["th"] for t in tiles)
    max_tile_w = max([t["tw"] for t in tiles] + [pal_block_w, 64])
    atlas_w = min(2048, _next_pow2(max(max_tile_w, int(math.sqrt(total_area * 1.15)))))

    x, y, rh = (pal_block_w, 0, pal_block_h) if pal_block_h > 0 else (0, 0, 0)
    for t in tiles:
        if x + t["tw"] > atlas_w:
            x, y, rh = 0, y + rh, 0
        t["ax"], t["ay"] = x, y
        x += t["tw"]
        rh = max(rh, t["th"])
    atlas_h = min(2048, _next_pow2(y + rh))
    if y + rh > 2048:
        raise RuntimeError("Shared prop atlas exceeded 2048x2048; tighten tile bounds.")

    alb_canvas = np.full((atlas_h, atlas_w, 3), 255, dtype=np.uint8)
    orm_canvas = np.full((atlas_h, atlas_w, 3), 255, dtype=np.uint8)
    for i, (r, m, _emit) in enumerate(palette_entries):
        pr, pc = divmod(i, pal_cols)
        sx0, sy0 = pc * swatch_pitch, pr * swatch_pitch
        orm_canvas[sy0 : sy0 + swatch_pitch, sx0 : sx0 + swatch_pitch, 1] = int(np.clip(round(r * 255.0), 0, 255))
        orm_canvas[sy0 : sy0 + swatch_pitch, sx0 : sx0 + swatch_pitch, 2] = int(np.clip(round(m * 255.0), 0, 255))

    for t in tiles:
        tw, th, w, h, pad = t["tw"], t["th"], t["w"], t["h"], t["pad"]
        ax, ay = t["ax"], t["ay"]
        ys = (np.arange(th) - pad) % h
        xs = (np.arange(tw) - pad) % w

        def sample_tile(src: np.ndarray | None) -> np.ndarray:
            if src is None:
                return np.full((th, tw, 3), 255, dtype=np.uint8)
            return _resize_bilinear(src[:, :, :3], w, h)[ys[:, None], xs[None, :]]

        alb_canvas[ay : ay + th, ax : ax + tw] = sample_tile(t["al"])
        mr_pix = sample_tile(t["mr"]).astype(np.float32)
        mr_pix[:, :, 1] *= t["rough"]
        mr_pix[:, :, 2] *= t["metal"]
        orm_canvas[ay : ay + th, ax : ax + tw] = np.clip(np.rint(mr_pix), 0, 255).astype(np.uint8)

    alb_tex = ctx.add_png_texture(alb_canvas, "SharedPropAtlas_Albedo")
    orm_tex = ctx.add_png_texture(orm_canvas, "SharedPropAtlas_ORM")
    atlas_mat_indices: dict[bool, int] = {}
    for ds in (False, True):
        atlas_mat_indices[ds] = len(materials)
        materials.append({
            "name": f"Mat_PropAtlas_{'DS' if ds else 'SS'}",
            "doubleSided": ds,
            "pbrMetallicRoughness": {"baseColorTexture": dict(alb_tex), "metallicRoughnessTexture": dict(orm_tex)},
        })

    return prim_assignment, tile_records, {"pal_cols": pal_cols, "swatch_pitch": swatch_pitch}, atlas_mat_indices, atlas_w, atlas_h


def _extract_rewritten_primitive(
    ctx: _GlbContext,
    mesh_idx: int,
    p_idx: int,
    prim_assignment: dict,
    tile_records: dict,
    pal_meta: dict,
    atlas_mat_indices: dict[bool, int],
    atlas_w: int,
    atlas_h: int,
    *,
    force_single_mat: bool = False,
) -> tuple[int, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray] | None:
    prim = ctx.gltf["meshes"][mesh_idx]["primitives"][p_idx]
    assign = prim_assignment.get((mesh_idx, p_idx))
    if assign is None:
        return None
    kind, payload = assign
    at = prim["attributes"]
    pm = ctx.gltf["materials"][prim["material"]].get("pbrMetallicRoughness", {})
    base_factor = np.array(pm.get("baseColorFactor", [1.0, 1.0, 1.0, 1.0])[:3], dtype=np.float32)

    if kind == "palette":
        ds, entry_idx = payload
        target_mat = atlas_mat_indices[False if force_single_mat else ds]
        pos = ctx.read_acc(at["POSITION"]).astype(np.float32)
        norm = ctx.read_acc(at["NORMAL"]).astype(np.float32)
        idx = ctx.read_acc(prim["indices"]).astype(np.uint32).ravel() if "indices" in prim else np.arange(len(pos), dtype=np.uint32)
        col = ctx.read_acc(at["COLOR_0"])[:, :3].astype(np.float32) if "COLOR_0" in at else np.ones((len(pos), 3), dtype=np.float32)
        col_u8 = np.empty((len(pos), 4), dtype=np.uint8)
        col_u8[:, :3] = np.clip(np.rint(col * base_factor * 255.0), 0, 255).astype(np.uint8)
        col_u8[:, 3] = 255
        pr, pc = divmod(entry_idx, pal_meta["pal_cols"])
        sp = pal_meta["swatch_pitch"]
        uv = np.tile(np.array([(pc * sp + sp * 0.5) / atlas_w, (pr * sp + sp * 0.5) / atlas_h], dtype=np.float32), (len(pos), 1))
        return target_mat, pos, norm, col_u8, uv, idx

    ds, tile_key = payload
    target_mat = atlas_mat_indices[False if force_single_mat else ds]
    t = tile_records[tile_key]
    tri = ctx.read_acc(prim["indices"]).astype(np.int64).reshape(-1, 3)
    raw_uv = ctx.read_acc(at["TEXCOORD_0"]).astype(np.float32)
    base = np.floor(raw_uv[tri].min(axis=1)).astype(np.int32)
    keys, inv = np.unique(np.column_stack((tri.ravel(), np.repeat(base, 3, axis=0))), axis=0, return_inverse=True)
    vert_ids = keys[:, 0]
    local_uv = raw_uv[vert_ids] - keys[:, 1:]
    uv = (local_uv * np.array([t["w"], t["h"]], dtype=np.float32) + np.array([t["ax"] + t["pad"], t["ay"] + t["pad"]], dtype=np.float32)) / np.array([atlas_w, atlas_h], dtype=np.float32)
    pos = ctx.read_acc(at["POSITION"])[vert_ids].astype(np.float32)
    norm = ctx.read_acc(at["NORMAL"])[vert_ids].astype(np.float32)
    col = ctx.read_acc(at["COLOR_0"])[vert_ids, :3].astype(np.float32) if "COLOR_0" in at else np.ones((len(vert_ids), 3), dtype=np.float32)
    col_u8 = np.empty((len(vert_ids), 4), dtype=np.uint8)
    col_u8[:, :3] = np.clip(np.rint(col * base_factor * 255.0), 0, 255).astype(np.uint8)
    col_u8[:, 3] = 255
    return target_mat, pos, norm, col_u8, uv, inv.astype(np.uint32).ravel()


def _strip_unreferenced_resources(ctx: _GlbContext) -> tuple[list[dict], list[dict], list[dict]]:
    gltf = ctx.gltf
    nodes = gltf.get("nodes", [])
    materials = gltf.get("materials", [])

    used_meshes = {n["mesh"] for n in nodes if "mesh" in n}
    new_meshes, mesh_remap = _compact_index_table(gltf["meshes"], used_meshes)
    gltf["meshes"] = new_meshes
    for n in nodes:
        if "mesh" in n:
            n["mesh"] = mesh_remap[n["mesh"]]

    used_mats = {p["material"] for m in new_meshes for p in m.get("primitives", []) if "material" in p}
    new_mats, mat_remap = _compact_index_table(materials, used_mats)
    gltf["materials"] = new_mats
    for m in new_meshes:
        for p in m.get("primitives", []):
            if "material" in p:
                p["material"] = mat_remap[p["material"]]

    def _mat_tex_slots(m: dict) -> tuple:
        pm = m.get("pbrMetallicRoughness", {})
        return (pm.get("baseColorTexture"), pm.get("metallicRoughnessTexture"), m.get("normalTexture"), m.get("occlusionTexture"), m.get("emissiveTexture"))

    used_texs = {slot["index"] for m in new_mats for slot in _mat_tex_slots(m) if slot and "index" in slot}
    new_texs, tex_remap = _compact_index_table(gltf.get("textures", []), used_texs)
    gltf["textures"] = new_texs
    for m in new_mats:
        for slot in _mat_tex_slots(m):
            if slot and "index" in slot:
                slot["index"] = tex_remap[slot["index"]]

    used_imgs = {t["source"] for t in new_texs if "source" in t}
    new_imgs, img_remap = _compact_index_table(gltf.get("images", []), used_imgs)
    gltf["images"] = new_imgs
    for t in new_texs:
        if "source" in t:
            t["source"] = img_remap[t["source"]]

    used_accs: set[int] = set()
    for m in new_meshes:
        for p in m.get("primitives", []):
            used_accs.update(p.get("attributes", {}).values())
            if "indices" in p:
                used_accs.add(p["indices"])
    for anim in gltf.get("animations", []):
        for samp in anim.get("samplers", []):
            used_accs.add(samp["input"])
            used_accs.add(samp["output"])
    for skin in gltf.get("skins", []):
        if "inverseBindMatrices" in skin:
            used_accs.add(skin["inverseBindMatrices"])

    new_accs, acc_remap = _compact_index_table(gltf["accessors"], used_accs)
    gltf["accessors"] = new_accs
    for m in new_meshes:
        for p in m.get("primitives", []):
            p["attributes"] = {k: acc_remap[v] for k, v in p.get("attributes", {}).items()}
            if "indices" in p:
                p["indices"] = acc_remap[p["indices"]]
    for anim in gltf.get("animations", []):
        for samp in anim.get("samplers", []):
            samp["input"] = acc_remap[samp["input"]]
            samp["output"] = acc_remap[samp["output"]]
    for skin in gltf.get("skins", []):
        if "inverseBindMatrices" in skin:
            skin["inverseBindMatrices"] = acc_remap[skin["inverseBindMatrices"]]

    used_bvs = {acc["bufferView"] for acc in new_accs if "bufferView" in acc} | {
        img["bufferView"] for img in new_imgs if "bufferView" in img
    }
    bv_remap: dict[int, int] = {}
    new_bvs: list[dict] = []
    new_blob = bytearray()
    for old_idx in sorted(used_bvs):
        bv = dict(gltf["bufferViews"][old_idx])
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        pad = (-len(new_blob)) % 4
        if pad:
            new_blob.extend(b"\x00" * pad)
        bv["byteOffset"] = len(new_blob)
        new_blob.extend(ctx.blob[off : off + length])
        bv_remap[old_idx] = len(new_bvs)
        new_bvs.append(bv)

    gltf["bufferViews"] = new_bvs
    for acc in new_accs:
        if "bufferView" in acc:
            acc["bufferView"] = bv_remap[acc["bufferView"]]
    for img in new_imgs:
        if "bufferView" in img:
            img["bufferView"] = bv_remap[img["bufferView"]]
    pad = (-len(new_blob)) % 4
    if pad:
        new_blob.extend(b"\x00" * pad)
    gltf["buffers"] = [{"byteLength": len(new_blob)}]
    ctx.blob = new_blob
    return new_meshes, new_mats, new_imgs


def _write_glb_atomic(glb_path: Path, gltf: dict, blob: bytearray) -> int:
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    j_pad = (-len(json_bytes)) % 4
    if j_pad:
        json_bytes += b" " * j_pad

    total_len = 12 + 8 + len(json_bytes) + 8 + len(blob)
    tmp_path = glb_path.with_name(glb_path.name + ".tmp")
    with tmp_path.open("wb") as f:
        f.write(struct.pack("<4sIIII", b"glTF", 2, total_len, len(json_bytes), GLB_JSON_CHUNK))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(blob), GLB_BIN_CHUNK))
        view = memoryview(blob)
        chunk_bytes = 16 * 1024 * 1024
        for offset in range(0, len(blob), chunk_bytes):
            f.write(view[offset : offset + chunk_bytes])
    for attempt in range(5):
        try:
            os.replace(tmp_path, glb_path)
            break
        except OSError:
            if attempt == 4:
                raise
            time.sleep(0.1)
    return total_len


def optimize_glb_file(glb_path: Path) -> None:
    raw = glb_path.read_bytes()
    magic, version, _ = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        return
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    if json_type != GLB_JSON_CHUNK:
        raise ValueError(f"Expected GLB JSON chunk, got 0x{json_type:08X}")
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", raw, bin_off)
    if bin_type != GLB_BIN_CHUNK:
        raise ValueError(f"Expected GLB BIN chunk, got 0x{bin_type:08X}")
    ctx = _GlbContext(gltf=gltf, blob=bytearray(raw[bin_off + 8 : bin_off + 8 + bin_len]))

    _dedupe_images(ctx)
    protected_nodes, children_map, parent_map = _collect_node_hierarchy(gltf)
    nodes = gltf.get("nodes", [])
    prop_node_ids = [i for i in range(len(nodes)) if _is_static_prop_node(i, nodes, protected_nodes, children_map)]
    bush_node_ids = [i for i in range(len(nodes)) if "mesh" in nodes[i] and nodes[i].get("name", "").startswith("Bush_Fitted_")]

    prim_assignment, tile_records, pal_meta, atlas_mat_indices, atlas_w, atlas_h = _build_shared_prop_atlas(
        ctx, prop_node_ids, bush_node_ids
    )

    for node_id in bush_node_ids:
        mesh_idx = nodes[node_id]["mesh"]
        mesh = gltf["meshes"][mesh_idx]
        buckets: dict[int, list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]]] = defaultdict(list)
        kept_prims: list[dict] = []
        for p_idx, prim in enumerate(mesh.get("primitives", [])):
            extracted = _extract_rewritten_primitive(
                ctx, mesh_idx, p_idx, prim_assignment, tile_records, pal_meta, atlas_mat_indices, atlas_w, atlas_h, force_single_mat=True
            )
            if extracted is None:
                kept_prims.append(prim)
                continue
            mat_id, pos, norm, col_u8, uv, idx = extracted
            buckets[mat_id].append((pos, norm, col_u8, uv, idx))
        for mat_id, parts in buckets.items():
            kept_prims.append(_merge_and_weld_primitives(ctx, parts, mat_id))
        mesh["primitives"] = kept_prims

    world_mats: dict[int, np.ndarray] = {}

    def get_world_mat(idx: int) -> np.ndarray:
        if idx not in world_mats:
            local = _node_trs_to_mat4(nodes[idx])
            p = parent_map.get(idx)
            world_mats[idx] = get_world_mat(p) @ local if p is not None else local
        return world_mats[idx]

    ss_chunk_size, ds_chunk_size = 16.0, 24.0
    chunk_buckets: dict[tuple[int, int, int], list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]]] = defaultdict(list)
    rewritten_cache: dict[tuple[int, int], tuple | None] = {}
    node_remaining_prims: dict[int, tuple[list[dict], tuple[int, ...]]] = {}

    for node_id in prop_node_ids:
        mesh_idx = nodes[node_id]["mesh"]
        mesh = gltf["meshes"][mesh_idx]
        wmat = get_world_mat(node_id)
        rot3 = wmat[:3, :3]
        nmat = np.linalg.inv(rot3).T
        flipped = np.linalg.det(rot3) < 0
        leftover: list[dict] = []
        leftover_indices: list[int] = []
        for p_idx, prim in enumerate(mesh.get("primitives", [])):
            key = (mesh_idx, p_idx)
            if key not in rewritten_cache:
                rewritten_cache[key] = _extract_rewritten_primitive(
                    ctx, mesh_idx, p_idx, prim_assignment, tile_records, pal_meta, atlas_mat_indices, atlas_w, atlas_h
                )
            extracted = rewritten_cache[key]
            if extracted is None:
                leftover.append(prim)
                leftover_indices.append(p_idx)
                continue
            mat_id, pos, norm, col_u8, uv, idx = extracted
            c_size = ds_chunk_size if mat_id == atlas_mat_indices[True] else ss_chunk_size
            cx = int(math.floor(wmat[0, 3] / c_size))
            cz = int(math.floor(wmat[2, 3] / c_size))
            w_pos = (pos @ rot3.T + wmat[:3, 3]).astype(np.float32)
            w_norm = norm @ nmat.T
            w_norm = (w_norm / np.maximum(np.linalg.norm(w_norm, axis=1, keepdims=True), 1e-8)).astype(np.float32)
            w_idx = idx.reshape(-1, 3)[:, [0, 2, 1]].ravel() if flipped else idx
            chunk_buckets[(cx, cz, mat_id)].append((w_pos, w_norm, col_u8, uv, w_idx))
        if len(leftover) != len(mesh.get("primitives", [])):
            node_remaining_prims[node_id] = (leftover, tuple(leftover_indices))

    leftover_mesh_memo: dict[tuple[int, tuple[int, ...]], int] = {}
    for node_id, (leftover, kept_indices) in node_remaining_prims.items():
        if not leftover:
            del nodes[node_id]["mesh"]
        else:
            orig_mesh_idx = nodes[node_id]["mesh"]
            memo_key = (orig_mesh_idx, kept_indices)
            if memo_key not in leftover_mesh_memo:
                new_idx = len(gltf["meshes"])
                gltf["meshes"].append({"name": gltf["meshes"][orig_mesh_idx].get("name", "mesh") + "_rem", "primitives": leftover})
                leftover_mesh_memo[memo_key] = new_idx
            nodes[node_id]["mesh"] = leftover_mesh_memo[memo_key]

    scene_nodes = gltf["scenes"][gltf.get("scene", 0)]["nodes"]
    for (cx, cz, mat_id), parts in chunk_buckets.items():
        mesh_idx = len(gltf["meshes"])
        gltf["meshes"].append({"name": f"Decor_Chunk_{cx}_{cz}_{mat_id}", "primitives": [_merge_and_weld_primitives(ctx, parts, mat_id)]})
        node_idx = len(nodes)
        nodes.append({"name": f"Decor_Chunk_{cx}_{cz}_{mat_id}", "mesh": mesh_idx})
        scene_nodes.append(node_idx)

    new_meshes, new_mats, new_imgs = _strip_unreferenced_resources(ctx)
    total_len = _write_glb_atomic(glb_path, gltf, ctx.blob)
    print(
        f"Optimized GLB: {len(new_meshes)} meshes, {len(new_mats)} materials, "
        f"{len(new_imgs)} images, {len(chunk_buckets)} static prop chunks, "
        f"atlas {atlas_w}x{atlas_h}, {total_len / (1024 * 1024):.1f} MiB."
    )
