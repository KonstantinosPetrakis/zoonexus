"""Fit Lily's generated accessories to her Mixamo skeleton in the bind pose."""

from dataclasses import dataclass
from math import cos, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


ACCESSORIES = Path(__file__).resolve().parents[1] / "accessories"
PROJECTILES = Path(__file__).resolve().parents[3] / "packages/client/public/models/projectiles"
BOW_SCALE = 0.79
ARROW_SCALE = 1.39
ARROW_WIDTH_SCALE = 0.79
WORLD_UP = Vector((0, 0, 1))
WORLD_FORWARD = Vector((0, -1, 0))
BOW_TIP = Vector((0, 0.143, 0.705))
NOCK_REST = Vector((0, 0.143, 0.06))
MOUTH_REST = Vector((0, -0.164, 1.813))


@dataclass(frozen=True)
class Gear:
    objects: list[bpy.types.Object]
    palm: Vector
    head_local_mouth: Vector


def mount_matrix(position, forward=WORLD_FORWARD, up=WORLD_UP):
    """Map the imported item's front (-Y) and up (+Z) into world space."""
    forward = forward.normalized()
    right = up.cross(forward).normalized()
    back = -forward
    up = right.cross(back).normalized()
    matrix = Matrix((right, back, up)).transposed().to_4x4()
    matrix.translation = position
    return matrix


def import_glb(path):
    before = set(bpy.data.objects)
    if not path.is_file():
        raise FileNotFoundError(f"Run pnpm modelgen {path.stem} to generate {path.name}")
    bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    objects = set(bpy.data.objects) - before
    root, = (obj for obj in objects if obj.parent not in objects)
    return root, objects


def import_accessory(folder, stem=None):
    return import_glb(ACCESSORIES / folder / f"{stem or folder}.glb")


def compact_rigid_parts(root, objects, marker_names=()):
    """Keep the sockets and merge rigid surfaces with the same material."""
    brushes = {}
    keep = {root}
    for obj in sorted(objects - {root}, key=lambda item: item.name):
        if obj.type != "MESH" and obj.name not in marker_names:
            continue
        world = obj.matrix_world.copy()
        obj.parent = root
        obj.matrix_world = world
        keep.add(obj)
        if obj.type == "MESH":
            material = obj.data.materials[0]
            name, dot, suffix = material.name.rpartition(".")
            key = name if dot and suffix.isdigit() else material.name
            brushes.setdefault(key, []).append(obj)

    for obj in objects - keep:
        bpy.data.objects.remove(obj, do_unlink=True)

    bpy.context.view_layer.update()
    for name, meshes in brushes.items():
        if len(meshes) < 2:
            continue
        active = meshes[0]
        bpy.ops.object.select_all(action="DESELECT")
        for mesh in meshes:
            mesh.data.materials[0] = active.data.materials[0]
            mesh.select_set(True)
        bpy.context.view_layer.objects.active = active
        keep.difference_update(meshes[1:])
        bpy.ops.object.join()
        active.name = f"{root.name}_{name}"
    return keep


def bone_rest(armature, name):
    return armature.matrix_world @ armature.data.bones[name].matrix_local


def parent_to_bone(obj, armature, bone, world):
    obj.parent = armature
    obj.parent_type = "BONE"
    obj.parent_bone = bone
    bpy.context.view_layer.update()
    obj.matrix_world = world


def rigid_skin(obj, armature, bone):
    if not any(mod.type == "ARMATURE" for mod in obj.modifiers):
        modifier = obj.modifiers.new("Lily rig", "ARMATURE")
        modifier.object = armature
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")


def smoothstep(low, high, value):
    t = min(1.0, max(0.0, (value - low) / (high - low)))
    return t * t * (3 - 2 * t)


def condition_body(armature, meshes):
    """Keep the original bind geometry and use a shared deformation field on the skirt."""
    for obj in meshes:
        if obj.name in {"ear_left", "ear_right", "tail_ivory_linen"}:
            target = {"ear_left": "LilyEarLeft", "ear_right": "LilyEarRight", "tail_ivory_linen": "LilyTail"}
            rigid_skin(obj, armature, target[obj.name])
            if obj.name.startswith("ear_"):
                base = obj.vertex_groups[target[obj.name]]
                head = obj.vertex_groups.new(name="Head")
                for vertex in obj.data.vertices:
                    height = (obj.matrix_world @ vertex.co).z
                    w = smoothstep(2.045, 2.155, height)
                    base.add([vertex.index], w, "REPLACE")
                    head.add([vertex.index], 1 - w, "REPLACE")
        elif obj.name in {"face", "scalp", "olive_headband"} or obj.name.startswith("copper_bob_"):
            rigid_skin(obj, armature, "Head")
        elif obj.name.startswith(("layered_skirt_", "cream_underskirt", "orange_ruffle")):
            obj.vertex_groups.clear()
            hips = obj.vertex_groups.new(name="Hips")
            left = obj.vertex_groups.new(name="LeftUpLeg")
            right = obj.vertex_groups.new(name="RightUpLeg")
            for vertex in obj.data.vertices:
                w = obj.matrix_world @ vertex.co
                front = 1 - smoothstep(-0.2, 0.05, w.y)
                lift = (1 - smoothstep(0.83, 1.18, w.z)) * (0.45 + 0.22 * front)
                split = smoothstep(-0.15, 0.15, w.x)
                hips.add([vertex.index], 1 - lift, "REPLACE")
                left.add([vertex.index], lift * split, "REPLACE")
                right.add([vertex.index], lift * (1 - split), "REPLACE")


def add_gear_bones(armature):
    left = bone_rest(armature, "LeftHand")
    palm = left.translation.lerp(bone_rest(armature, "LeftHandMiddle1").translation, 0.72)
    # In the bind pose the left palm faces down. Seat the grip inside its inner edge.
    palm.z -= 0.021
    bow = Matrix.Translation(palm)
    nock = bow @ Matrix.Translation(NOCK_REST * BOW_SCALE)
    carrot = Matrix.Translation(palm)
    specs = [
        ("LilyBow", "LeftHand", bow, None),
        ("LilyNock", "LilyBow", nock, None),
        ("LilyNockedArrow", "LilyNock", nock, None),
        ("LilyFeastProp", "LeftHand", carrot, None),
        ("LilyEarLeft", "Head", Vector((0.067, 0.0, 2.05)), Vector((0.178, 0, 2.36))),
        ("LilyEarRight", "Head", Vector((-0.10, 0.01, 2.05)), Vector((-0.202, -0.036, 2.25))),
        ("LilyTail", "Hips", Vector((0, 0.10, 1.25)), Vector((0, 0.207, 1.26))),
    ]
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    world_to_armature = armature.matrix_world.inverted()
    for name, parent, start, end in specs:
        bone = armature.data.edit_bones.new(name)
        bone.parent = armature.data.edit_bones[parent]
        if end is None:
            bone.tail = Vector((0, 0.09, 0))
            bone.matrix = world_to_armature @ start
        else:
            bone.head = world_to_armature @ start
            bone.tail = world_to_armature @ end
        bone.use_deform = True
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    return left.inverted() @ palm


def replace_bowstring(armature, bow_world, old_string):
    """Pin each end to the bow and the center to the draw joint."""
    rope = old_string.data.materials[0]
    bpy.data.objects.remove(old_string, do_unlink=True)
    points = [Vector((0, BOW_TIP.y, -BOW_TIP.z)), NOCK_REST, BOW_TIP]
    count = 8
    vertices = []
    for point in points:
        for i in range(count):
            angle = tau * i / count
            vertices.append(bow_world @ (point + Vector((cos(angle), sin(angle), 0)) * 0.0026))
    faces = [
        (ring * count + i, ring * count + (i + 1) % count,
         (ring + 1) * count + (i + 1) % count, (ring + 1) * count + i)
        for ring in range(2)
        for i in range(count)
    ]
    mesh = bpy.data.meshes.new("Lily bowstring")
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(rope)
    string = bpy.data.objects.new("bowstring", mesh)
    bpy.context.collection.objects.link(string)
    string.parent = armature
    string.matrix_parent_inverse = armature.matrix_world.inverted()
    rigid_skin(string, armature, "LilyBow")
    string.vertex_groups["LilyBow"].remove(list(range(count, 2 * count)))
    string.vertex_groups.new(name="LilyNock").add(list(range(count, 2 * count)), 1.0, "REPLACE")
    return string


def fit_gear(armature, meshes):
    armature.data.pose_position = "REST"
    bpy.context.view_layer.update()
    palm = add_gear_bones(armature)
    condition_body(armature, meshes)

    bow, bow_parts = import_accessory("weapon_lily_bow")
    old_string = next(obj for obj in bow_parts if obj.name == "bowstring_rest")
    bow_parts.remove(old_string)
    bow_world = bone_rest(armature, "LilyBow") @ Matrix.Scale(BOW_SCALE, 4)
    string = replace_bowstring(armature, bow_world, old_string)
    bow_parts = compact_rigid_parts(bow, bow_parts, ("bow_grip_anchor", "projectile_origin", "string_nock_anchor"))
    parent_to_bone(bow, armature, "LilyBow", bow_world)
    nock = next(obj for obj in bow_parts if obj.name == "string_nock_anchor")
    parent_to_bone(nock, armature, "LilyNock", bone_rest(armature, "LilyNock"))
    arrow, arrow_parts = import_glb(PROJECTILES / "projectile_lily_auto.glb")
    arrow.name = "nocked_carrot_arrow"
    arrow_parts = compact_rigid_parts(arrow, arrow_parts)
    arrow_center = Vector((0, -0.317 * ARROW_SCALE, 0))
    arrow_mount = Matrix.Translation(arrow_center) @ Matrix.Diagonal(
        (ARROW_WIDTH_SCALE, ARROW_SCALE, ARROW_WIDTH_SCALE, 1)
    )
    parent_to_bone(arrow, armature, "LilyNockedArrow", bone_rest(armature, "LilyNockedArrow") @ arrow_mount)

    quiver, quiver_parts = import_accessory("gear_lily_quiver")
    quiver_parts = compact_rigid_parts(quiver, quiver_parts, ("hip_mount",))
    hip_pose = mount_matrix(
        Vector((-0.355, 0.123, 1.07)), Vector((0, -1, 0.14)), Vector((-0.41, 0, 0.91)),
    ) @ Matrix.Scale(0.68, 4)
    parent_to_bone(quiver, armature, "Hips", hip_pose)

    _, harness_parts = import_accessory("gear_lily_quiver", "gear_lily_harness")
    strap = next(obj for obj in harness_parts if obj.name == "shoulder_crossbody_strap")
    strap_world = strap.matrix_world.copy()
    strap.parent = armature
    bpy.context.view_layer.update()
    strap.matrix_world = strap_world
    rigid_skin(strap, armature, "Hips")
    groups = {name: strap.vertex_groups.new(name=name) for name in ("Spine", "Spine1", "Spine2", "LeftShoulder")}
    centers = [(1.21, "Hips"), (1.285, "Spine"), (1.399, "Spine1"), (1.545, "Spine2"), (1.72, "LeftShoulder")]
    groups["Hips"] = strap.vertex_groups["Hips"]
    groups["Hips"].remove(range(len(strap.data.vertices)))
    for vertex in strap.data.vertices:
        z = (strap_world @ vertex.co).z
        for i in range(1, len(centers)):
            lo, a = centers[i - 1]
            hi, b = centers[i]
            if z <= hi or i == len(centers) - 1:
                t = smoothstep(lo, hi, z)
                groups[a].add([vertex.index], 1 - t, "REPLACE")
                groups[b].add([vertex.index], t, "REPLACE")
                break
    for obj in harness_parts:
        if obj.type == "MESH" and obj != strap:
            parent_to_bone(obj, armature, "Hips", obj.matrix_world.copy())

    feast, feast_parts = import_accessory("gear_lily_harvest_carrot")
    feast.name = "feast_carrot"
    feast_parts = compact_rigid_parts(feast, feast_parts)
    parent_to_bone(feast, armature, "LilyFeastProp",
                   bone_rest(armature, "LilyFeastProp") @ Matrix.Scale(0.57, 4))

    armature.data.pose_position = "POSE"
    bpy.context.view_layer.update()
    meshes_and_nodes = (bow_parts | arrow_parts | quiver_parts | harness_parts | feast_parts | {string})
    return Gear(sorted(meshes_and_nodes, key=lambda obj: obj.name), palm,
                bone_rest(armature, "Head").inverted() @ MOUTH_REST)
