"""Placement helpers for walkable surface relief and compact prop compositions."""

import math
import random
from collections.abc import Callable
from dataclasses import dataclass

from mathutils import Matrix, Vector


@dataclass(frozen=True)
class VignetteProp:
    asset: str
    offset: tuple[float, float]
    scale: float
    yaw: float = 0.0


@dataclass(frozen=True)
class VignetteAnchor:
    name: str
    point: Vector
    height: float
    yaw: float


SUPPLY_VIGNETTE = (
    VignetteProp("prop_harvest_wagon_crate_load", (-0.64, -0.46), 1.17, 0.72),
    VignetteProp("prop_barrels_crates", (2.18, 0.43), 1.38, 0.09),
    VignetteProp("prop_woodpile_stump", (-2.03, 1.12), 1.31, -0.32),
    VignetteProp("light_pumpkin_single", (1.84, -1.60), 1.13),
)

FARM_VIGNETTE = (
    VignetteProp("prop_haybale_stack", (-1.24, -0.43), 1.40, 0.26),
    VignetteProp("prop_wheelbarrow", (1.40, -0.41), 1.36, -0.48),
    VignetteProp("prop_milk_cans_buckets", (-1.93, 1.42), 1.30, 0.42),
    VignetteProp("light_pumpkin_cluster", (1.24, 1.41), 1.06, 0.53),
)

PLAZA_VIGNETTE = (
    VignetteProp("prop_barrels_crates", (-0.84, -0.32), 1.45, 0.30),
    VignetteProp("prop_woodpile_stump", (1.43, -0.13), 1.31, -0.30),
    VignetteProp("prop_flower_trough_blue_blossom", (-1.64, 1.24), 1.25, 0.90),
    VignetteProp("light_pumpkin_single", (1.02, 1.32), 1.0, -0.16),
)

MARKET_VIGNETTE = (
    VignetteProp("prop_harvest_wagon_crate_load", (-1.10, 0.02), 1.10, 0.58),
    VignetteProp("prop_milk_cans_buckets", (1.72, -0.65), 1.20, -0.28),
    VignetteProp("prop_barrels_crates", (1.85, 1.18), 1.16, 0.37),
    VignetteProp("prop_flower_trough_sunflower_gold", (-2.23, 1.43), 1.1, 0.65),
)

APIARY_VIGNETTE = (
    VignetteProp("prop_beehive_skep", (-0.85, 0.12), 1.28, 0.21),
    VignetteProp("prop_milk_cans_buckets", (0.79, 0.16), 1.12, -0.62),
    VignetteProp("prop_wildflower_tuft", (1.65, 0.58), 1.18, 0.36),
)

MILL_VIGNETTE = (
    VignetteProp("prop_millstone_flat_half_buried", (-0.94, 0.19), 1.28, 0.3),
    VignetteProp("prop_barrels_crates", (1.22, 0.24), 1.17, 0.54),
    VignetteProp("prop_woodpile_stump", (1.12, 1.32), 1.32, -0.43),
    VignetteProp("prop_milk_cans_buckets", (-1.52, -1.02), 1.18, 0.82),
)

CAMP_VIGNETTES = {
    "wolf": (
        VignetteProp("prop_wheelbarrow", (0.28, 0.84), 1.14, 0.52),
        VignetteProp("prop_haybale_single", (-1.15, 0.13), 1.14, 0.75),
        VignetteProp("prop_woodpile_stump", (1.58, 0.08), 1.14, -0.22),
    ),
    "golem": (
        VignetteProp("prop_mossy_boulders", (-0.95, 0.25), 1.20, 0.4),
        VignetteProp("prop_millstone_flat_half_buried", (1.38, 0.20), 1.04, -0.65),
        VignetteProp("prop_wildflower_tuft", (0.34, -0.80), 1.16, 0.8),
    ),
    "wraith": (
        VignetteProp("prop_woodpile_stump", (-1.16, 0.14), 1.08, -0.4),
        VignetteProp("prop_mossy_boulders_slate_blue", (1.10, 0.53), 1.08, -1.1),
        VignetteProp("prop_wildflower_tuft_blue", (0.88, -0.63), 1.24, 0.8),
    ),
}


def place_vignette(library, anchor: VignetteAnchor, pieces: tuple[VignetteProp, ...],
                   accepts: Callable[[Vector, float], bool]) -> list[tuple[Vector, float]]:
    """Check every member before placing the first piece of the group."""
    rotation = Matrix.Rotation(anchor.yaw, 2)
    placements = []
    for prop in pieces:
        library.load(prop.asset)
        scale = library.scale_for(prop.asset, (prop.scale,) * 3)
        point = anchor.point + rotation @ Vector(prop.offset)
        size = library.dimensions[prop.asset]
        radius = math.hypot(size.x * scale[0], size.y * scale[1]) * 0.5
        if not accepts(point, radius) or not library.allows_placement(prop.asset, point, anchor.height, radius):
            return []
        placements.append((point, radius))

    for i, (prop, (point, _radius)) in enumerate(zip(pieces, placements, strict=True)):
        library.place(prop.asset, f"Decor_Group_{anchor.name}_{i}", point, anchor.height,
                      anchor.yaw + prop.yaw, (prop.scale,) * 3)
    return placements


def dress_jungle_paths(library, polygon: list[Vector], accepts: Callable[[Vector, float], bool]) -> None:
    if not polygon:
        return
    rng = random.Random("Harvest Valley jungle dressing")
    understory = random.Random("Harvest Valley woodland understory")
    min_x = math.floor(min(p.x for p in polygon))
    max_x = math.ceil(max(p.x for p in polygon))
    min_y = math.floor(min(p.y for p in polygon))
    max_y = math.ceil(max(p.y for p in polygon))
    for row, y in enumerate(range(min_y, max_y, 8)):
        for col, x in enumerate(range(min_x + 3 * (row % 2), max_x, 8)):
            point = Vector((x + rng.uniform(-2.2, 2.2), y + rng.uniform(-2.1, 2.1)))
            if not accepts(point, 2.0):
                continue
            size = rng.uniform(0.73, 1.12)
            density = rng.random()
            variant = "woodland" if density < 0.49 else "verge"
            library.place(f"ground_dressing_{variant}", f"Decor_WoodlandFloor_{row}_{col}", point, 0.025,
                          rng.uniform(-math.pi, math.pi), (size, size, size * 0.76))

            angle = understory.uniform(-math.pi, math.pi)
            direction = Vector((math.cos(angle), math.sin(angle)))
            for slot, (offset, secondary, scale) in enumerate((
                (2.7, "orchard_fruit" if 0.75 <= density < 0.88 else "leaf_litter", 1.13),
                (-2.9, "woodland" if (row + col) % 3 == 0 else "leaf_litter", 0.88),
            )):
                patch = point + direction * offset
                if accepts(patch, 1.35):
                    library.place(f"ground_dressing_{secondary}", f"Decor_Understory_{row}_{col}_{slot}",
                                  patch, 0.025, angle + slot * 1.7, (scale, scale, 0.69))
