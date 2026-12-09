"""Assemble Ignatius's dressed, animated client GLB from the Mixamo takes."""

import argparse
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blender_mixamo as pipeline
from blender_ignatius_gear import CARRY, GUN_SCALE, PALM_REST, fit_gear
from blender_lily import close_loop, write_rotations
from blender_lily_gear import bone_rest, mount_matrix, smoothstep

ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "tools/asset_generation/characters/ignatius"
CLIENT = ROOT / "packages/client/public/models/champions/ignatius.glb"
CLIPS = {
    "idle", "move", "attack", "cast_q", "cast_w", "cast_e", "cast_r", "death",
    "recall", "emote_joke", "emote_taunt", "emote_dance", "emote_laugh",
}
FORWARD = Vector((0.20, -1.0, 0.02))
SKY = Vector((0.03, -0.22, 1.0))
UP = Vector((0, 0, 1))


def interpolate(keys, frame):
    for (first, a), (last, b) in zip(keys, keys[1:]):
        if frame <= last:
            return a.lerp(b, smoothstep(first, last, frame))
    return keys[-1][1].copy()


def reframe_ultimate(action, strip):
    """Make room for the lift and preserve the original recoil and settle."""
    first = action.frame_range[0]
    source = (0, 5, 12, 28)
    target = (0, 22, 32, 48)
    if abs(action.frame_range[1] - first - source[-1]) > 0.01:
        raise ValueError("Recheck the ultimate release marks after replacing the source take")

    def remap(frame):
        offset = frame - first
        index = 0 if offset <= source[1] else 1 if offset <= source[2] else 2
        ratio = (offset - source[index]) / (source[index + 1] - source[index])
        return first + target[index] + ratio * (target[index + 1] - target[index])

    for curve in pipeline._iter_action_fcurves(action):
        for key in curve.keyframe_points:
            key.co.x = remap(key.co.x)
            key.interpolation = "LINEAR"
        curve.update()
    strip.action_frame_end = first + target[-1]
    strip.frame_end = strip.frame_start + target[-1]


def map_direction(matrix, source, target):
    """Swing a bone toward the next joint while keeping its original twist."""
    rotation = source.rotation_difference(target)
    rotated = rotation.to_matrix().to_4x4() @ matrix
    rotated.translation = matrix.translation
    return rotated


def reach(pose, side, target, bend_hint):
    """Solve the shoulder and elbow at their original lengths in world space."""
    upper, fore, hand = (f"{side}{part}" for part in ("Arm", "ForeArm", "Hand"))
    shoulder, elbow, wrist = (pose[name].translation for name in (upper, fore, hand))
    a, b = (elbow - shoulder).length, (wrist - elbow).length
    axis = (target - shoulder).normalized()
    distance = min(a + b - 0.016, max(abs(a - b) + 0.02, (target - shoulder).length))
    along = (a * a + distance * distance - b * b) / (2 * distance)
    pole = bend_hint - axis * bend_hint.dot(axis)
    bent = shoulder + axis * along + pole.normalized() * (a * a - along * along) ** 0.5
    destination = shoulder + axis * distance
    pose[upper] = map_direction(pose[upper], elbow - shoulder, bent - shoulder)
    pose[fore] = map_direction(pose[fore], wrist - elbow, destination - bent)
    pose[fore].translation = bent
    pose[hand].translation = destination


def palm_position(pose, rests, side):
    return pose[f"{side}Hand"] @ (rests[f"{side}Hand"].inverted() @ PALM_REST[side])


def gun_frame(clip, frame, last, pose, rests):
    """Choose the action's barrel angle and pose the hands around it."""
    wrist = pose["RightHand"].translation
    right_forearm = (wrist - pose["RightForeArm"].translation).normalized()
    flight, up = CARRY, UP
    if clip == "idle":
        elbow = pose["RightForeArm"].translation - pose["RightArm"].translation
        reach(pose, "Right", wrist + Vector((-0.06, -0.02, -0.26)), elbow)
        flight = Vector((0.26, -1.0, -0.42))
    elif clip == "cast_q":
        flight = FORWARD
    elif clip == "cast_r":
        lift = smoothstep(0, 18, frame) * (1.0 - smoothstep(27, last, frame))
        kick = smoothstep(20, 23, frame) * (1.0 - smoothstep(23, 30, frame))
        shoulder = pose["RightArm"].translation
        overhead = shoulder + Vector((-0.28, -0.32 - 0.16 * kick, 0.65 - 0.06 * kick))
        if lift > 0:
            reach(pose, "Right", wrist.lerp(overhead, lift), Vector((-0.82, 0.42, -0.54)))
            look = (pose["Head"].to_3x3() @ rests["Head"].to_3x3().inverted()) @ Vector((0, -1, 0))
            pose["Head"] = map_direction(pose["Head"], look, look.lerp(Vector((-0.1, -0.78, 0.62)), lift))
        flight = FORWARD.lerp(SKY, lift)
        up = UP.lerp(Vector((0, 1, 0.32)), lift)
    elif clip == "cast_w":
        lift = smoothstep(5, 12, frame) * (1.0 - smoothstep(17, 29, frame))
        flight = CARRY.lerp(Vector((-0.24, -0.28, 1.0)), lift)
        up = UP.lerp(Vector((0, 1, 0.32)), lift)
    elif clip == "attack":
        # Follow the supplied overhead swing with the front iron of the gun.
        directions = ((0, (-0.20, -1, -0.38)), (8, (-0.55, 0.62, 0.62)),
                      (16, (-0.28, 0.38, 1)), (19, (-0.15, -0.36, 1)),
                      (23, (0.76, -0.37, 0.05)), (27, (1, -0.22, -0.24)),
                      (33, (1, -0.28, -0.30)), (43, (0.67, -1, -0.18)),
                      (55, (-0.23, -1, -0.35)), (last, (-0.20, -1, -0.38)))
        flight = interpolate([(f, Vector(v)) for f, v in directions], frame)
        up = UP.lerp(Vector((0, 1, 0.1)), smoothstep(11, 17, frame) * (1 - smoothstep(20, 23, frame)))
    elif clip == "cast_e":
        flight = Vector((-0.45, -0.65, -0.64))
    elif clip == "death":
        fallen = smoothstep(33, 48, frame)
        if wrist.z < 0.13:
            target = wrist.copy()
            target.z = 0.13
            reach(pose, "Right", target, pose["RightForeArm"].translation - pose["RightArm"].translation)
        flight = CARRY.lerp(Vector((-0.87, -0.47, 0.03)), fallen)
        up = UP.lerp(Vector((0.40, -0.71, 0.17)), fallen)
    else:
        # Keep the stock outside the torso during running and emote gestures.
        flight = Vector((-0.14, -1, -0.32)) + 0.26 * right_forearm
    return mount_matrix(palm_position(pose, rests, "Right"), flight, up)


def pose_left(clip, frame, last, pose, rests, gun):
    if clip in {"idle", "cast_q", "cast_r"}:
        original = pose["LeftHand"].translation
        hold = 1.0
        if clip == "cast_r":
            hold -= smoothstep(1, 9, frame) * (1.0 - smoothstep(33, last, frame))
        support = gun @ (GUN_SCALE * Vector((0, -0.228, 0.036)))
        lcl_palm = palm_position(pose, rests, "Left") - original
        reach(pose, "Left", original.lerp(support - lcl_palm, hold), Vector((0.9, 0.16, -0.55)))
    elif clip == "cast_e":
        original = pose["LeftHand"].translation
        shoulder = pose["LeftArm"].translation
        extension = interpolate([
            (0, Vector((0.21, -0.33, -0.23))),
            (7, Vector((0.34, -0.40, -0.11))),
            (15, Vector((0.10, -0.76, -0.03))),
            (19, Vector((0.08, -0.77, -0.03))),
            (34, Vector((0.24, -0.28, -0.21))),
            (45, Vector((0.33, -0.27, -0.31))),
        ], frame)
        active = smoothstep(0, 9, frame) * (1 - smoothstep(44, last, frame))
        elbow = pose["LeftForeArm"].translation - shoulder
        bend = elbow.normalized().lerp(Vector((0.78, 0.0, -0.64)), active)
        reach(pose, "Left", original.lerp(shoulder + extension, active), bend)
        original_claw = palm_position(pose, rests, "Left") - pose["LeftHand"].translation
        pull_direction = Vector((0.2, -1, 0.18 * smoothstep(19, 34, frame)))
        pose["LeftHand"] = map_direction(pose["LeftHand"], original_claw, original_claw.normalized().lerp(pull_direction, active))


def bake_action(armature, clip, strip, rests):
    animation = armature.animation_data
    action, slot = strip.action, strip.action_slot
    animation.action = action
    animation.action_slot = slot
    if clip == "cast_r":
        reframe_ultimate(action, strip)
    if clip in {"idle", "move", "emote_dance"}:
        close_loop(action, 5 if clip == "move" else 8)
    first, end = map(round, action.frame_range)
    frames = range(first, end + 1)
    edits = {"IgnatiusFireGun"}
    if clip in {"idle", "cast_q", "cast_r", "cast_e"}:
        edits.update(("LeftArm", "LeftForeArm", "LeftHand"))
    if clip in {"idle", "cast_r", "death"}:
        edits.update(("RightArm", "RightForeArm", "RightHand"))
    if clip == "cast_r":
        edits.add("Head")
    needed = edits | {armature.pose.bones[name].parent.name for name in edits}
    needed.update(("RightArm", "RightForeArm", "RightHand"))
    rotations = {name: [] for name in sorted(edits)}
    for frame in frames:
        bpy.context.scene.frame_set(frame)
        pose = {name: armature.matrix_world @ armature.pose.bones[name].matrix for name in needed}
        gun = gun_frame(clip, frame - first, end - first, pose, rests)
        pose_left(clip, frame - first, end - first, pose, rests, gun)
        pose["IgnatiusFireGun"] = gun
        for name, keys in rotations.items():
            parent = armature.pose.bones[name].parent.name
            local = (rests[parent].inverted() @ rests[name]).inverted() @ pose[parent].inverted() @ pose[name]
            keys.append(local.to_quaternion())

    bag = action.layers[0].strips[0].channelbag(slot, ensure=True)
    for name, keys in rotations.items():
        path = f'pose.bones["{name}"].rotation_quaternion'
        for curve in list(bag.fcurves):
            if curve.data_path == path:
                bag.fcurves.remove(curve)
        write_rotations(action, slot, name, frames, keys)
    animation.action = None


def prepare_export(armature, meshes):
    animation = armature.animation_data
    for track in animation.nla_tracks:
        if track.name == "laugh":
            track.name = "emote_laugh"
            track.strips[0].name = track.name
            track.strips[0].action.name = track.name
    tracks = {track.name: track.strips[0] for track in animation.nla_tracks}
    if tracks.keys() != CLIPS:
        raise ValueError(f"Ignatius's clip set differs from the handoff: {tracks.keys() ^ CLIPS}")
    animation.use_nla = False
    for bone in armature.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    accessories = fit_gear(armature, SOURCE)
    armature.pose.bones["IgnatiusFireGun"].rotation_mode = "QUATERNION"
    rests = {bone.name: bone_rest(armature, bone.name) for bone in armature.data.bones}
    for name, strip in tracks.items():
        bake_action(armature, name, strip, rests)
    for bone in armature.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    animation.use_nla = True
    bpy.context.scene.render.fps = 30
    bpy.context.scene.render.fps_base = 1
    bpy.context.scene.frame_set(0)
    return accessories


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "ignatius")
    parser.add_argument("--output", type=Path, default=CLIENT)
    paths = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    pipeline.cmd_to_glb(argparse.Namespace(
        input=str(paths.input), skin=str(paths.input / "idle.fbx"), anims=(), clip_name=None,
        output=str(paths.output), reference_glb=str(SOURCE / "ignatius_mixamo.glb"),
        in_place=(), reattach=(), strip_mixamo_prefix=True,
    ), prepare_asset=prepare_export)


if __name__ == "__main__":
    main()
