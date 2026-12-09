"""Fit the authored Lily assets to the supplied Mixamo FBXs and export a client GLB."""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blender_mixamo as pipeline
from blender_lily_gear import (
    BOW_SCALE, NOCK_REST, WORLD_FORWARD, WORLD_UP, Gear,
    bone_rest, fit_gear, mount_matrix, smoothstep,
)


ROOT = Path(__file__).resolve().parents[3]
EXPECTED_CLIPS = frozenset({
    "attack", "cast_e", "cast_q", "cast_r", "cast_w", "death", "emote_dance",
    "emote_joke", "emote_laugh", "emote_taunt", "idle", "move", "move_hop", "recall", "spawn",
})
LOOPS = {"emote_dance", "idle", "move", "move_hop"}
WORLD_RIGHT = Vector((1, 0, 0))
IDENTITY_ROTATION = Quaternion((1, 0, 0, 0))
UNIT_SCALE = Vector((1, 1, 1))


@dataclass(frozen=True)
class Draw:
    lift: int
    ready: int
    release: int
    settle: int


# Frame offsets from the beginning of each 30 fps authored clip.
DRAWS = {"attack": Draw(0, 0, 3, 10), "cast_q": Draw(26, 34, 39, 54),
         "cast_r": Draw(37, 47, 54, 80)}
BITE_FRAME = 43
HIDDEN_SCALE = 0.0001


@dataclass
class Sample:
    hip: Matrix
    upper_spine: Matrix
    head: Matrix
    left: Matrix
    right_palm: Vector


def retime_w_return(action, strip):
    """Append the exact reversed sample sequence, sharing the turnaround key."""
    start, turn = action.frame_range
    if round(turn - start) != 56:
        raise ValueError(f"Expected 56 forward frames in cast_w, found {turn - start}")
    for curve in pipeline._iter_action_fcurves(action):
        source = [
            (point.co.copy(), point.handle_left.copy(), point.handle_right.copy(), point.interpolation)
            for point in curve.keyframe_points
        ]
        for loc, left, right, interpolation in reversed(source):
            if loc.x >= turn:
                continue
            point = curve.keyframe_points.insert(2 * turn - loc.x, loc.y, options={"FAST"})
            point.interpolation = interpolation
            if interpolation == "BEZIER":
                point.handle_left_type = point.handle_right_type = "FREE"
                point.handle_left = (2 * turn - right.x, right.y)
                point.handle_right = (2 * turn - left.x, left.y)
        curve.update()
    end = turn + (turn - start)
    strip.action_frame_end = end
    strip.frame_end = strip.frame_start + end - start


def close_loop(action, tail_frames):
    """Blend small differences at the end of an authored cycle back to its first pose."""
    start, end = action.frame_range
    for curve in pipeline._iter_action_fcurves(action):
        first = curve.evaluate(start)
        last = curve.evaluate(end)
        for point in curve.keyframe_points:
            drift = (first - last) * smoothstep(end - tail_frames, end, point.co.x)
            point.co.y += drift
            point.handle_left.y += drift
            point.handle_right.y += drift
        curve.update()


def soften_hop(armature, action, frames):
    """Lower the airborne arc while leaving the planted takeoff and landing intact."""
    scene = bpy.context.scene
    pose = armature.pose.bones
    inverse_hips = bone_rest(armature, "Hips").to_3x3().inverted()
    ankle_height = min(bone_rest(armature, name).translation.z for name in ("LeftFoot", "RightFoot"))
    corrections = {}
    for frame in frames:
        scene.frame_set(frame)
        lowest = min((armature.matrix_world @ pose[name].head).z for name in ("LeftFoot", "RightFoot"))
        drop = 0.42 * max(0, lowest - ankle_height - 0.035)
        corrections[frame] = inverse_hips @ Vector((0, 0, -drop))
    for curve in pipeline._iter_action_fcurves(action):
        if curve.data_path != 'pose.bones["Hips"].location':
            continue
        for point in curve.keyframe_points:
            delta = corrections[round(point.co.x)][curve.array_index]
            point.co.y += delta
            point.handle_left.y += delta
            point.handle_right.y += delta
        curve.update()
    close_loop(action, 4)


def sample_body(armature, frames):
    scene = bpy.context.scene
    bones = armature.pose.bones
    result = []
    for frame in frames:
        scene.frame_set(frame)
        world = armature.matrix_world
        right_palm = bones["RightHand"].head.lerp(bones["RightHandMiddle1"].head, 0.68)
        result.append(Sample(
            world @ bones["Hips"].matrix,
            world @ bones["Spine2"].matrix,
            world @ bones["Head"].matrix,
            world @ bones["LeftHand"].matrix,
            world @ right_palm,
        ))
    return result


def blend_rotation(a, b, weight):
    return a.to_quaternion().slerp(b.to_quaternion(), weight).to_matrix().to_4x4()


def stow_factor(clip, frame, last):
    if clip != "cast_e":
        return 0
    return smoothstep(0, 8, frame) * (1 - smoothstep(last - 13, last - 2, frame))


def bow_pose(sample, hip_rest, spine_rest, gear, clip, frame, last):
    grip = sample.left @ gear.palm
    hip_delta = sample.hip @ hip_rest.inverted()
    side = hip_delta.to_3x3() @ WORLD_RIGHT
    side.z = 0
    side.normalize()
    forward = side.cross(WORLD_UP)
    near_ground = 1 - smoothstep(0.13, 0.83, grip.z)
    top = forward * 0.88 + WORLD_UP * (0.72 * (1 - near_ground))
    carry = mount_matrix(grip, -side, top)

    draw = DRAWS.get(clip)
    if draw:
        lifting = smoothstep(draw.lift, max(draw.ready, draw.lift + 1), frame) if draw.ready else 1
        aiming = lifting * (1 - smoothstep(draw.release + 2, draw.settle, frame))
        aim = (grip - sample.right_palm).normalized()
        aim = WORLD_FORWARD.lerp(aim, 0.70)
        if clip == "cast_r":
            aim.z = max(0.25, aim.z + 0.18)
        carry = blend_rotation(carry, mount_matrix(grip, aim), aiming)
        carry.translation = grip

    stowed = stow_factor(clip, frame, last)
    if stowed:
        torso_delta = sample.upper_spine @ spine_rest.inverted()
        rest_stow = mount_matrix(Vector((0.27, 0.285, 1.53)), WORLD_FORWARD, Vector((-0.57, 0.04, 0.82)))
        stow = torso_delta @ rest_stow
        carry_position = carry.translation.copy()
        carry = blend_rotation(carry, stow, stowed)
        carry.translation = carry_position.lerp(stow.translation, stowed)

    nock_delta = Vector()
    if draw:
        pull_in = smoothstep(draw.lift, max(draw.ready, draw.lift + 1), frame) if draw.ready else 1
        pull = pull_in * (1 - smoothstep(draw.release - 1, draw.release + 1, frame))
        relative = carry.inverted() @ sample.right_palm / BOW_SCALE
        drawn = Vector((
            min(0.075, max(-0.075, relative.x)),
            min(0.91, max(NOCK_REST.y, relative.y)),
            min(0.17, max(-0.05, relative.z)),
        ))
        nock_delta = (drawn - NOCK_REST) * (pull * BOW_SCALE)
    return carry, nock_delta


def local_pose(armature, name, parent_world, desired_world):
    bone = armature.data.bones[name]
    parent_to_rest = bone.parent.matrix_local.inverted() @ bone.matrix_local
    return (parent_to_rest.inverted() @ parent_world.inverted() @ desired_world).decompose()


def feast_pose(armature, sample, gear, clip, frame):
    if clip != "cast_e":
        return Vector(), IDENTITY_ROTATION, UNIT_SCALE * HIDDEN_SCALE
    palm = sample.left @ gear.palm
    mouth = sample.head @ gear.head_local_mouth
    up = (palm - mouth).normalized()
    front = WORLD_RIGHT if abs(up.dot(WORLD_FORWARD)) > 0.9 else WORLD_FORWARD
    carrot = mount_matrix(palm, front, up)
    visible = smoothstep(8, 15, frame) * (1 - smoothstep(BITE_FRAME, BITE_FRAME + 3, frame))
    location, rotation, _ = local_pose(armature, "LilyFeastProp", sample.left, carrot)
    return location, rotation, UNIT_SCALE * max(HIDDEN_SCALE, visible)


def nocked_arrow(clip, frame):
    draw = DRAWS.get(clip)
    if not draw:
        return UNIT_SCALE * HIDDEN_SCALE
    ready = smoothstep(draw.lift - 3, draw.lift + 3, frame) if draw.lift else 1
    released = smoothstep(draw.release - 1, draw.release, frame)
    return UNIT_SCALE * max(HIDDEN_SCALE, ready * (1 - released))


def sway(samples, index, looping):
    def at(offset):
        if looping:
            return samples[(index + offset) % (len(samples) - 1)]
        return samples[min(len(samples) - 1, max(0, index + offset))]

    previous, current, upcoming = at(-2), at(0), at(2)
    momentum = upcoming.head.translation + previous.head.translation - 2 * current.head.translation
    local = current.head.to_quaternion().inverted() @ momentum
    side = min(0.17, max(-0.17, -local.x * 2.7))
    bounce = min(0.17, max(-0.17, local.y * 2.6))
    return (
        Euler((bounce, 0, side)).to_quaternion(),
        Euler((bounce * 1.18, 0, side * 0.86)).to_quaternion(),
        Euler((-side * 0.4, bounce * 0.55, 0)).to_quaternion(),
    )


def add_curves(action, slot, bone_name, property_name, frames, values):
    channelbag = action.layers[0].strips[0].channelbag(slot, ensure=True)
    path = f'pose.bones["{bone_name}"].{property_name}'
    for i, channel in enumerate(zip(*values)):
        curve = channelbag.fcurves.new(path, index=i)
        curve.keyframe_points.add(len(frames))
        coordinates = [value for pair in zip(frames, channel) for value in pair]
        curve.keyframe_points.foreach_set("co", coordinates)
        for point in curve.keyframe_points:
            point.interpolation = "LINEAR"
        curve.update()


def write_rotations(action, slot, bone, frames, quaternions):
    for index in range(1, len(quaternions)):
        quaternions[index].make_compatible(quaternions[index - 1])
    add_curves(action, slot, bone, "rotation_quaternion", frames, quaternions)


def action_gear(armature, strip, clip, gear: Gear):
    action, slot = strip.action, strip.action_slot
    animation = armature.animation_data
    animation.action = action
    animation.action_slot = slot
    start, end = map(round, action.frame_range)
    frames = range(start, end + 1)
    if clip == "move_hop":
        soften_hop(armature, action, frames)
    elif clip == "emote_dance":
        close_loop(action, 10)
    samples = sample_body(armature, frames)
    hip, spine = bone_rest(armature, "Hips"), bone_rest(armature, "Spine2")
    bow_delta, nock_delta, feast_delta, sways = [], [], [], []
    for i, sample in enumerate(samples):
        bow, nock = bow_pose(sample, hip, spine, gear, clip, i, len(samples) - 1)
        bow_delta.append(local_pose(armature, "LilyBow", sample.left, bow))
        nock_delta.append(nock)
        feast_delta.append(feast_pose(armature, sample, gear, clip, i))
        sways.append(sway(samples, i, clip in LOOPS))
    for bone, measures in (("LilyBow", bow_delta), ("LilyFeastProp", feast_delta)):
        translation, rotation, scale = map(list, zip(*measures))
        add_curves(action, slot, bone, "location", frames, translation)
        write_rotations(action, slot, bone, frames, rotation)
        if bone == "LilyFeastProp":
            add_curves(action, slot, bone, "scale", frames, scale)
    add_curves(action, slot, "LilyNock", "location", frames, nock_delta)
    add_curves(action, slot, "LilyNockedArrow", "scale", frames,
               [nocked_arrow(clip, i) for i in range(len(frames))])
    for bone, rotation in zip(("LilyEarLeft", "LilyEarRight", "LilyTail"), map(list, zip(*sways))):
        write_rotations(action, slot, bone, frames, rotation)
    animation.action = None

    if clip == "cast_w":
        contact = min(range(len(samples)), key=lambda index: samples[index].right_palm.z)
        print(f"[lily] cast_w right-hand low point {contact}/112")
        retime_w_return(action, strip)


def prepare_export(armature, meshes):
    animation = armature.animation_data
    tracks = {track.name: track.strips[0] for track in animation.nla_tracks}
    if tracks.keys() != EXPECTED_CLIPS:
        raise ValueError(f"Lily clips differ from the expected set: {tracks.keys() ^ EXPECTED_CLIPS}")
    animation.use_nla = False
    for bone in armature.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    gear = fit_gear(armature, meshes)
    for bone_name in ("LilyBow", "LilyNock", "LilyNockedArrow", "LilyFeastProp",
                      "LilyEarLeft", "LilyEarRight", "LilyTail"):
        armature.pose.bones[bone_name].rotation_mode = "QUATERNION"
    for name in sorted(tracks):
        action_gear(armature, tracks[name], name, gear)
    for bone in armature.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    animation.use_nla = True
    bpy.context.scene.render.fps = 30
    bpy.context.scene.render.fps_base = 1
    bpy.context.scene.frame_set(0)
    return gear.objects


def hide_props_in_bind_pose(path):
    """Keep clip-only rigid props hidden before the first animation starts."""
    data = path.read_bytes()
    magic, version, _, size, kind = struct.unpack_from("<4sIII4s", data)
    if (magic, version, kind) != (b"glTF", 2, b"JSON"):
        raise ValueError(f"{path} is not a glTF 2.0 binary")
    asset = json.loads(data[20:20 + size])
    prop_bones = {"LilyNockedArrow", "LilyFeastProp"}
    for node in asset["nodes"]:
        if node.get("name") in prop_bones:
            node["scale"] = [HIDDEN_SCALE] * 3
    metadata = json.dumps(asset, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    binary = data[20 + size:]
    header = struct.pack("<4sIII4s", magic, version, 20 + len(metadata) + len(binary), len(metadata), kind)
    path.write_bytes(header + metadata + binary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "lily")
    parser.add_argument("--output", type=Path, default=ROOT / "packages/client/public/models/champions/lily.glb")
    paths = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    paths.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="lily-export-", dir=paths.output.parent) as directory:
        staged = Path(directory) / paths.output.name
        pipeline.cmd_to_glb(argparse.Namespace(
            input=str(paths.input), skin=str(paths.input / "idle.fbx"), anims=(), clip_name=None,
            output=str(staged), reference_glb=str(ROOT / "tools/asset_generation/characters/lily/lily.glb"),
            in_place=(), reattach=(), strip_mixamo_prefix=True,
        ), prepare_asset=prepare_export)
        hide_props_in_bind_pose(staged)
        staged.replace(paths.output)
    print(f"[lily] Published {paths.output.resolve()}")


if __name__ == "__main__":
    main()
