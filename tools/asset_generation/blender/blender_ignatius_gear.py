"""Fit the authored Ignatius wearables and fire gun to the Mixamo bind pose."""

import bpy
from mathutils import Matrix, Vector

from blender_lily_gear import (
    bone_rest, compact_rigid_parts, import_accessory, import_glb, mount_matrix,
    smoothstep,
)

GUN_SCALE = 0.84
GUN_BONE_LENGTH = 0.13
CARRY = Vector((0.20, -1.0, -0.15))
PALM_REST = {"Right": Vector((-1.426, -0.047, 1.611)),
             "Left": Vector((1.426, -0.047, 1.611))}


def blend(a, b, weight):
    return {a: 1.0 - weight, b: weight}


def dress_weights(part, point, center):
    if part == "pelt_hood":
        return {"Head": 1.0}
    if part == "pelt_mantle":
        side = "Left" if point.x > 0 else "Right"
        shoulder = smoothstep(0.26, 0.71, abs(point.x))
        # Keep the trailing pelt on the back instead of stretching it with the arms.
        shoulder *= 1.0 - smoothstep(0.24, 0.54, point.y)
        return blend("Spine2", f"{side}Shoulder", shoulder * 0.83)
    if part == "chest_armor":
        return {"Spine2": 1.0}
    if part == "leather_harness":
        return blend("Spine1", "Spine2", smoothstep(1.47, 1.85, point.z))
    side = part.rsplit("_", 1)[1].capitalize()
    if part.startswith("gauntlet"):
        # Keep plates, claws, and their fasteners rigid. The leather cuff can flex.
        if abs(center.x) >= 1.24 and abs(center.x) <= 1.39:
            return blend(f"{side}ForeArm", f"{side}Hand", smoothstep(1.21, 1.39, abs(point.x)))
        return {f"{side}{'Hand' if abs(center.x) > 1.39 else 'ForeArm'}": 1.0}
    if center.z < 0.115:
        return {f"{side}ToeBase": 1.0}
    if center.z < 0.23:
        return {f"{side}Foot": 1.0}
    return {f"{side}Leg": 1.0}


def skin_wearable(obj, armature, part):
    matrix = obj.matrix_world.copy()
    obj.parent = armature
    obj.matrix_world = matrix
    mesh = obj.data
    # Exported accessories batch by material. Recover individual plates from
    # connected components, joining coincident vertices across normal/UV seams.
    links = [set() for _ in mesh.vertices]
    positions = {}
    for vertex in mesh.vertices:
        key = tuple(round(axis, 5) for axis in matrix @ vertex.co)
        other = positions.setdefault(key, vertex.index)
        links[other].add(vertex.index)
        links[vertex.index].add(other)
    for edge in mesh.edges:
        a, b = edge.vertices
        links[a].add(b)
        links[b].add(a)
    groups = {}
    remaining = set(range(len(mesh.vertices)))
    while remaining:
        pending = [remaining.pop()]
        component = []
        while pending:
            index = pending.pop()
            component.append(index)
            for other in links[index] & remaining:
                remaining.remove(other)
                pending.append(other)
        points = [matrix @ mesh.vertices[index].co for index in component]
        center = sum(points, Vector((0, 0, 0))) / len(points)
        for index, point in zip(component, points):
            for bone, weight in dress_weights(part, point, center).items():
                if weight > 0:
                    if bone not in groups:
                        groups[bone] = obj.vertex_groups.new(name=bone)
                    groups[bone].add([index], weight, "REPLACE")
    obj.modifiers.new("Ignatius rig", "ARMATURE").object = armature


def attachment_joint(armature, name, parent, world, length):
    joints = armature.data.edit_bones
    joint = joints.new(name)
    joint.parent = joints[parent]
    joint.matrix = armature.matrix_world.inverted() @ world
    joint.length = length
    joint.use_deform = False


def fit_gear(armature, source):
    armature.data.pose_position = "REST"
    root, wearables = import_glb(source / "ignatius_wearables.glb")
    pieces = []
    sockets = {}
    for obj in sorted(wearables - {root}, key=lambda item: item.name):
        if obj.type == "MESH":
            skin_wearable(obj, armature, obj.parent.name)
            pieces.append(obj)
        elif obj.name in {"grasp_origin", "right_claw_origin"}:
            side = "Left" if obj.name == "grasp_origin" else "Right"
            rest = bone_rest(armature, f"{side}Hand").translation
            tip = obj.matrix_world.translation.copy()
            sockets[obj.name] = (f"{side}Hand", mount_matrix(tip, tip - rest))
    for obj in wearables - set(pieces):
        bpy.data.objects.remove(obj, do_unlink=True)

    gun, objects = import_accessory("weapon_ignatius_fire_gun")
    bind = mount_matrix(PALM_REST["Right"], CARRY)
    for obj in objects:
        if obj.name in {"grip_anchor", "support_grip"}:
            local = gun.matrix_world.inverted() @ obj.matrix_world
            sockets[obj.name] = ("IgnatiusFireGun", bind @ Matrix.Scale(GUN_SCALE, 4) @ local)
    gun_parts = compact_rigid_parts(gun, objects, ("projectile_origin",))
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    attachment_joint(armature, "IgnatiusFireGun", "RightHand", bind, GUN_BONE_LENGTH)
    # Keep both hands' attachment points through the client loader's node compaction.
    for name, (parent, world) in sockets.items():
        attachment_joint(armature, name, parent, world, 0.045)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Blender's bone parenting places the object origin at the joint's tail.
    # Shift it back to the palm while keeping the weapon axes aligned to the joint.
    gun.parent = armature
    gun.parent_type = "BONE"
    gun.parent_bone = "IgnatiusFireGun"
    gun.matrix_parent_inverse = Matrix.Identity(4)
    gun.matrix_basis = Matrix.Translation((0, -GUN_BONE_LENGTH, 0)) @ Matrix.Scale(GUN_SCALE, 4)
    armature.data.pose_position = "POSE"
    return [*pieces, *sorted(gun_parts, key=lambda item: item.name)]
