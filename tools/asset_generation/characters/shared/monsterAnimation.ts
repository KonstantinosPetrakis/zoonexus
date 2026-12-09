import {
  AnimationClip, Box3, type Group, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack,
} from 'three';
import type { Point } from './sculpt';

export type PoseKey = readonly [time: number, x: number, y: number, z: number];
export const smooth = MathUtils.smoothstep;
export const tau = 2 * Math.PI;

export function poseAt(keys: readonly PoseKey[], t: number): Point {
  const end = keys.findIndex(([time]) => time > t);
  if (end === 0) return [keys[0][1], keys[0][2], keys[0][3]];
  const [startTime, x, y, z] = keys[end < 0 ? keys.length - 1 : end - 1];
  if (end < 0) return [x, y, z];
  const [endTime, nextX, nextY, nextZ] = keys[end];
  const f = smooth(t, startTime, endTime);
  return [MathUtils.lerp(x, nextX, f), MathUtils.lerp(y, nextY, f), MathUtils.lerp(z, nextZ, f)];
}

interface ClipPose {
  name: string;
  duration: number;
  loop?: boolean;
  beats?: readonly number[];
  pose: (time: number, phase: number) => void;
}

export function animateMonster(root: Group, rotations: Group[], positions: Group[], clips: ClipPose[]) {
  const rotationNodes = rotations.map((node) => ({ node, bind: node.quaternion.clone() }));
  const positionNodes = positions.map((node) => ({ node, bind: node.position.clone() }));
  const restore = () => {
    for (const { node, bind } of rotationNodes) node.quaternion.copy(bind);
    for (const { node, bind } of positionNodes) node.position.copy(bind);
  };
  root.animations = clips.map(({ name, duration, loop, beats = [], pose }) => {
    const steps = Math.ceil(duration * 36);
    // Keep authored contacts and releases even when they fall between samples.
    const times = [...new Set([...Array.from({ length: steps + 1 }, (_, i) =>
      i === steps ? duration : Math.round(duration * i / steps * 1e6) / 1e6), ...beats])].sort((a, b) => a - b);
    const rotationValues = rotations.map(() => [] as number[]);
    const positionValues = positions.map(() => [] as number[]);
    for (const time of times) {
      restore();
      const elapsed = loop && time === duration ? 0 : time;
      pose(elapsed, elapsed / duration);
      for (const [i, node] of rotations.entries()) {
        const channel = rotationValues[i];
        const q = node.quaternion;
        if (channel.length && q.dot(new Quaternion().fromArray(channel, channel.length - 4)) < 0) {
          channel.push(-q.x, -q.y, -q.z, -q.w);
        } else {
          channel.push(q.x, q.y, q.z, q.w);
        }
      }
      for (const [i, node] of positions.entries()) positionValues[i].push(...node.position.toArray());
    }
    return new AnimationClip(name, duration, [
      ...rotations.map((node, i) => new QuaternionKeyframeTrack(node.name + '.quaternion', times, rotationValues[i])),
      ...positions.map((node, i) => new VectorKeyframeTrack(node.name + '.position', times, positionValues[i])),
    ]);
  });
  restore();
  root.updateMatrixWorld(true);
  root.userData.sculptRuntime.pose = 'articulated clips';
}

export interface PlantedLeg {
  upper: Group;
  knee: Group;
  foot: Group;
  front: 1 | -1;
  side: 1 | -1;
}

/** Solve the articulated leg to a contact in authored root space, preserving its bind bend plane. */
export function footPlant(body: Group, leg: PlantedLeg) {
  const { upper, knee, foot } = leg;
  const hip = upper.position;
  const top = knee.position;
  const bottom = foot.position;
  const upperLength = top.length();
  const lowerLength = bottom.length();
  const bindAxis = top.clone().add(bottom).normalize();
  const bend = top.clone().addScaledVector(bindAxis, -top.dot(bindAxis)).normalize();
  const rest = body.position.clone().add(hip).add(top).add(bottom);
  const x = new Vector3(1, 0, 0);
  return (dx = 0, dy = 0, dz = 0, pitch = 0, yaw = 0) => {
    const inverseBody = body.quaternion.clone().invert();
    const axis = rest.clone().add(new Vector3(dx, dy, dz)).sub(body.position).applyQuaternion(inverseBody).sub(hip);
    const aim = axis.length();
    const length = MathUtils.clamp(aim, Math.abs(upperLength - lowerLength) + .001, upperLength + lowerLength - .0001);
    axis.divideScalar(aim);
    const kneePlane = bend.clone().addScaledVector(axis, -bend.dot(axis)).normalize();
    const along = (upperLength ** 2 + length ** 2 - lowerLength ** 2) / (2 * length);
    const kneePoint = axis.clone().multiplyScalar(along)
      .addScaledVector(kneePlane, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
    upper.quaternion.setFromUnitVectors(top.clone().normalize(), kneePoint.clone().normalize());
    const inverseUpper = upper.quaternion.clone().invert();
    const shin = axis.multiplyScalar(length).sub(kneePoint).applyQuaternion(inverseUpper).normalize();
    knee.quaternion.setFromUnitVectors(bottom.clone().normalize(), shin);
    foot.quaternion.copy(knee.quaternion).invert().multiply(inverseUpper).multiply(inverseBody);
    foot.rotateY(yaw);
    foot.rotateOnAxis(x, pitch);
  };
}

export function settleOnFloor(root: Group, body: Group, progress: number) {
  const bounds = new Box3().setFromObject(root, true);
  const correction = -bounds.min.y / root.scale.y;
  body.position.y += correction > 0 ? correction : correction * progress;
}
