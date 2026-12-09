"""Composite authoring tiles into the three standard terrain images used by glTF."""

from dataclasses import dataclass, replace

import bpy
import numpy as np


@dataclass(frozen=True)
class TerrainBlend:
    detail: str
    strength: float
    seed: int
    columns: int = 1
    accent: str | None = None
    accent_strength: float = 0.24


# More distant fields use two source tiles across their bake to preserve texel density.
TERRAIN_BLENDS = {
    "hv_lane_dirt": TerrainBlend("hv_gravel_shoulder", 0.77, 4, columns=2, accent="hv_mossy_bank"),
    "hv_lane_cobble": TerrainBlend("hv_gravel_shoulder", 0.59, 23, accent="hv_mossy_bank"),
    "hv_jungle_loam": TerrainBlend("hv_damp_loam", 0.71, 39, columns=2, accent="hv_mossy_bank", accent_strength=0.56),
    "hv_creek_silt": TerrainBlend("hv_damp_loam", 0.52, 15, accent="hv_mossy_bank", accent_strength=0.76),
    "hv_cliff_strata": TerrainBlend("hv_damp_cliff", 0.68, 23, accent="hv_mossy_bank", accent_strength=0.31),
    "hv_retaining_masonry": TerrainBlend("hv_damp_cliff", 0.29, 67, accent="hv_mossy_bank", accent_strength=0.18),
    "hv_wet_flagstone": TerrainBlend("hv_creek_silt", 0.30, 22),
    "hv_base_flagstone": TerrainBlend("hv_gravel_shoulder", 0.27, 42, accent="hv_mossy_bank"),
    "hv_spawn_dressed_stone": TerrainBlend("hv_lane_dirt", 0.14, 35),
    "hv_crop_soil": TerrainBlend("hv_damp_loam", 0.23, 7),
    "hv_camp_straw": TerrainBlend("hv_gravel_shoulder", 0.34, 31),
    "hv_camp_clay": TerrainBlend("hv_gravel_shoulder", 0.31, 18),
    "hv_camp_litter": TerrainBlend("hv_damp_loam", 0.39, 26),
    "hv_boss_trampled_wheat": TerrainBlend("hv_damp_loam", 0.28, 48),
}


def smoothstep(t: np.ndarray) -> np.ndarray:
    return t * t * (3 - 2 * t)


def wrapping_noise(width: int, height: int, lattice: np.ndarray) -> np.ndarray:
    rows, columns = lattice.shape
    x = (np.arange(width, dtype=np.float32) + 0.5) * (columns / width)
    y = (np.arange(height, dtype=np.float32) + 0.5) * (rows / height)
    left = x.astype(np.intp)
    top = y.astype(np.intp)
    right = (left + 1) % columns
    bottom = (top + 1) % rows
    horizontal = smoothstep(x - left)
    vertical = smoothstep(y - top)[:, None]
    upper = lattice[top[:, None], left] * (1 - horizontal) + lattice[top[:, None], right] * horizontal
    lower = lattice[bottom[:, None], left] * (1 - horizontal) + lattice[bottom[:, None], right] * horizontal
    return upper * (1 - vertical) + lower * vertical


def periodic_mask(width: int, height: int, recipe: TerrainBlend) -> np.ndarray:
    """Use several scales of irregular, wrapping patches with quiet areas between them."""
    rng = np.random.default_rng(recipe.seed)
    field = np.zeros((height, width), dtype=np.float32)
    for scale, weight in ((5, 0.54), (11, 0.31), (23, 0.15)):
        lattice = rng.uniform(-1, 1, (scale, scale * recipe.columns)).astype(np.float32)
        field += weight * wrapping_noise(width, height, lattice)
    ramp = np.clip((field + 0.38) / 0.78, 0, 1)
    return (recipe.strength * smoothstep(ramp))[..., None]


def decode_srgb(rgb: np.ndarray) -> np.ndarray:
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def encode_srgb(rgb: np.ndarray) -> np.ndarray:
    return np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)


def read_tile(image: bpy.types.Image, columns: int) -> np.ndarray:
    width, height = image.size
    pixels = np.empty((height, width, 4), dtype=np.float32)
    image.pixels.foreach_get(pixels.ravel())
    return np.tile(pixels[:, :, :3], (1, columns, 1))


def bake_terrain_maps(
    texture_id: str,
    base: tuple[bpy.types.Image, ...],
    detail: tuple[bpy.types.Image, ...],
    recipe: TerrainBlend,
    *, accent: tuple[bpy.types.Image, ...] = (),
) -> tuple[bpy.types.Image, ...]:
    width, height = base[0].size
    if any(tuple(image.size) != (width, height) for image in (*base, *detail, *accent)):
        raise ValueError(f"Terrain blend {texture_id} requires source maps of matching dimensions")

    inputs = [detail, accent] if accent else [detail]
    recipes = [recipe, replace(recipe, seed=recipe.seed + 139, strength=recipe.accent_strength)] if accent else [recipe]
    masks = [periodic_mask(width * recipe.columns, height, layer) for layer in recipes]
    baked = []
    for index, (channel, first) in enumerate(zip(("albedo", "normal", "orm"), base, strict=True)):
        name = f"{texture_id}_surface_{channel}"
        image = bpy.data.images.get(name)
        if image is None:
            rgb = read_tile(first, recipe.columns)
            if channel == "albedo":
                # Byte PNG albedo pixels are sRGB-encoded. Blend in linear light.
                rgb = decode_srgb(rgb)
            for maps, mask in zip(inputs, masks, strict=True):
                layer = read_tile(maps[index], recipe.columns)
                if channel == "albedo":
                    layer = decode_srgb(layer)
                rgb = rgb * (1 - mask) + layer * mask
            if channel == "albedo":
                rgb = encode_srgb(rgb)
            elif channel == "normal":
                direction = 2 * rgb - 1
                direction /= np.maximum(np.linalg.norm(direction, axis=2, keepdims=True), 1e-6)
                rgb = 0.5 * (direction + 1)

            pixels = np.ones((*rgb.shape[:2], 4), dtype=np.float32)
            pixels[:, :, :3] = np.clip(rgb, 0, 1)
            image = bpy.data.images.new(name, width * recipe.columns, height, alpha=False)
            image.colorspace_settings.name = "sRGB" if channel == "albedo" else "Non-Color"
            image.pixels.foreach_set(pixels.ravel())
            image.update()
            image.pack()
        baked.append(image)
    return tuple(baked)
