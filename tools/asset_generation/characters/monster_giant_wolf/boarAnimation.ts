import {
  AnimationClip, Box3, Euler, Group, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack,
} from 'three';
import { PURE_ENTITY_DEFINITIONS } from '../../../../packages/shared/src/entities/registry';
import { type PoseKey, poseAt, smooth, tau } from '../shared/monsterAnimation';
import type { Point } from '../shared/sculpt';

export interface BoarLeg {
  thigh: Group;
  shin: Group;
  foot: Group;
  front: 1 | -1;
  side: 1 | -1;
}

interface BoarRig {
  body: Group;
  head: Group;
  legs: BoarLeg[];
  ears: { node: Group; side: 1 | -1 }[];
  mane: Group;
  tail: Group;
  kettle: Group;
}

const attackWindup = PURE_ENTITY_DEFINITIONS.monster_giant_wolf.combat.windupDuration;
const stance = .58;
const frameRate = 36;

function rotation(x: number, y: number, z: number) {
  return new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ'));
}

function setLeg(leg: BoarLeg, body: Group, contact: Vector3, hoofPitch: number) {
  const hip = leg.thigh.position;
  const upper = leg.shin.position;
  const lower = leg.foot.position;
  const inverseBody = body.quaternion.clone().invert();
  const target = contact.clone().sub(body.position).applyQuaternion(inverseBody);
  const delta = target.sub(hip);
  const axis = delta.clone().normalize();
  const upperLength = upper.length();
  const lowerLength = lower.length();
  const length = MathUtils.clamp(delta.length(), Math.abs(upperLength - lowerLength) + .002, upperLength + lowerLength - .001);
  const along = (upperLength ** 2 + length ** 2 - lowerLength ** 2) / (2 * length);
  const bend = new Vector3(leg.side * .09, 0, leg.front);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  const knee = axis.clone().multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2)));
  leg.thigh.quaternion.setFromUnitVectors(upper.clone().normalize(), knee.clone().normalize());
  const inverseThigh = leg.thigh.quaternion.clone().invert();
  const shinDirection = axis.multiplyScalar(length).sub(knee).applyQuaternion(inverseThigh).normalize();
  leg.shin.quaternion.setFromUnitVectors(lower.clone().normalize(), shinDirection);
  leg.foot.quaternion.copy(leg.shin.quaternion).invert().multiply(inverseThigh)
    .multiply(inverseBody).multiply(rotation(hoofPitch, 0, 0));
}

function attackPose(t: number) {
  const body: readonly PoseKey[] = [
    [0, 0, -.018, 0], [.07, .008, -.023, -.020], [.14, .014, -.044, -.050],
    [.203, -.005, -.057, .025], [attackWindup, 0, -.065, .138], [.31, 0, -.056, .114],
    [.44, 0, -.022, .026], [.70, 0, -.018, 0],
  ];
  const lean: readonly PoseKey[] = [
    [0, 0, 0, 0], [.14, .16, -.045, -.07], [.203, .15, .01, -.03],
    [attackWindup, .07, 0, 0], [.31, .035, .02, 0], [.44, -.045, 0, 0], [.70, 0, 0, 0],
  ];
  const head: readonly PoseKey[] = [
    [0, 0, 0, 0], [.09, .16, -.035, -.020], [.16, .28, -.040, -.011],
    [.203, .20, -.021, .016], [attackWindup, .095, .002, .052], [.31, .09, -.004, .028],
    [.44, -.045, .008, 0], [.70, 0, 0, 0],
  ];
  return { body: poseAt(body, t), lean: poseAt(lean, t), head: poseAt(head, t) };
}

function attackHoof(leg: BoarLeg, t: number): Point {
  if (leg.front === -1) return [0, 0, 0];
  const left: readonly PoseKey[] = [
    [0, 0, 0, 0], [.035, .037, .044, -.22], [.062, .045, .006, .04],
    [.13, -.09, .005, .045], [.17, -.042, .060, -.08], [.218, .076, .067, -.24],
    [attackWindup, .099, 0, 0], [.37, .099, 0, 0], [.47, .073, .062, -.18], [.60, 0, 0, 0],
  ];
  const right: readonly PoseKey[] = [
    [0, 0, 0, 0], [.16, 0, 0, 0], [.21, .023, .048, -.20], [attackWindup, .043, 0, 0],
    [.37, .043, 0, 0], [.48, .020, .033, -.15], [.58, 0, 0, 0],
  ];
  return poseAt(leg.side === 1 ? left : right, t);
}

function deathPose(t: number) {
  const shift: readonly PoseKey[] = [
    [0, 0, -.018, 0], [.16, .010, -.068, .025], [.32, -.035, -.145, .043],
    [.48, -.079, -.180, .025], [.66, -.138, -.198, -.015], [1.05, -.154, -.207, -.026],
  ];
  const body: readonly PoseKey[] = [
    [0, 0, 0, 0], [.16, .24, 0, -.035], [.32, .36, -.065, .34], [.48, .24, -.1, .84],
    [.66, .075, -.12, 1.49], [.75, -.025, -.13, 1.63], [.90, .015, -.13, 1.53], [1.15, 0, -.13, 1.55],
  ];
  const head: readonly PoseKey[] = [
    [0, 0, 0, 0], [.23, .25, 0, .03], [.45, .16, -.14, .14],
    [.68, .06, -.19, .23], [.86, .09, -.16, .15], [1.18, .10, -.16, .17],
  ];
  return { shift: poseAt(shift, t), body: poseAt(body, t), head: poseAt(head, t) };
}

export function createBurrowBoarClips(root: Group, rig: BoarRig): AnimationClip[] {
  const { body, head, legs, ears, mane, tail, kettle } = rig;
  const restingBody = body.position.clone();
  const restingHead = head.position.clone();
  const restContacts = legs.map(({ thigh, shin, foot }) =>
    restingBody.clone().add(thigh.position).add(shin.position).add(foot.position));
  const contactBounds = new Box3();

  function pose(name: 'idle' | 'move' | 'attack' | 'death', t: number, duration: number) {
    body.quaternion.identity();
    head.quaternion.identity();
    head.position.copy(restingHead);
    mane.quaternion.identity();
    tail.quaternion.identity();
    kettle.quaternion.identity();
    for (const ear of ears) ear.node.quaternion.identity();
    body.position.copy(restingBody).add(new Vector3(0, -.018, 0));

    const phase = t / duration;
    if (name === 'idle') {
      const breath = Math.sin(tau * phase);
      body.position.y += .008 * breath;
      body.quaternion.copy(rotation(.011 * breath, .009 * Math.sin(tau * phase - .4), 0));
      head.quaternion.copy(rotation(.018 * breath, .035 * Math.sin(tau * phase), 0));
      mane.quaternion.copy(rotation(.012 * Math.sin(tau * phase - .6), 0, 0));
      kettle.quaternion.copy(rotation(.011 * Math.sin(tau * phase - .45), 0, -.008 * breath));
      tail.quaternion.copy(rotation(.036 * breath, .068 * Math.sin(tau * phase - .32), 0));
      for (const { node, side } of ears) {
        const p = (phase + (side === 1 ? .03 : .48)) % 1;
        const flick = smooth(p, .22, .245) * (1 - smooth(p, .255, .33));
        node.quaternion.copy(rotation(-.18 * flick, 0, side * (.025 * breath + .21 * flick)));
      }
    } else if (name === 'move') {
      const beat = tau * phase;
      const cross = Math.sin(beat);
      body.position.y += -.023 - .011 * Math.cos(beat * 2);
      body.quaternion.copy(rotation(.029 * Math.sin(beat * 2 - .5), -.026 * cross, .068 * cross));
      head.quaternion.copy(rotation(.065 * Math.sin(beat * 2 - .38), .023 * cross, -.042 * cross));
      mane.quaternion.copy(rotation(-.052 * Math.sin(beat * 2 - .61), 0, 0));
      kettle.quaternion.copy(rotation(.025 * Math.sin(beat * 2 - .85), 0, -.035 * Math.sin(beat - .42)));
      tail.quaternion.copy(rotation(.18 * Math.sin(beat * 2 - .68), .20 * Math.sin(beat - .7), 0));
      for (const { node, side } of ears) {
        node.quaternion.copy(rotation(.074 * Math.sin(beat * 2 - .45), 0, side * .06 * cross));
      }
    } else if (name === 'attack') {
      const action = attackPose(t);
      const [pitch, y, reach] = action.head;
      body.position.copy(restingBody).add(new Vector3(...action.body));
      body.quaternion.copy(rotation(...action.lean));
      head.position.add(new Vector3(0, y, reach));
      head.quaternion.copy(rotation(pitch, 0, 0));
      const brace = smooth(t, .07, .173) * (1 - smooth(t, .28, .49));
      for (const { node, side } of ears) node.quaternion.copy(rotation(.30 * brace, 0, side * .13 * brace));
      mane.quaternion.copy(rotation(-.08 * brace, 0, 0));
      kettle.quaternion.copy(rotation(.026 * Math.sin(26 * t) * brace, 0, .017 * brace));
      tail.quaternion.copy(rotation(.18 * brace, -.15 * brace, 0));
    } else {
      const action = deathPose(t);
      body.position.copy(restingBody).add(new Vector3(...action.shift));
      body.quaternion.copy(rotation(...action.body));
      head.quaternion.copy(rotation(...action.head));
      const slump = smooth(t, .09, .76);
      for (const { node, side } of ears) node.quaternion.copy(rotation(.43 * slump, 0, side * .19 * slump));
      mane.quaternion.copy(rotation(.18 * slump, 0, -.1 * slump));
      tail.quaternion.copy(rotation(.34 * slump, -.43 * slump, .15 * slump));
      const impact = Math.max(0, t - .55);
      const rattle = Math.sin(impact * 38) * Math.exp(-impact * 9) * (1 - smooth(t, 1.02, 1.25));
      kettle.quaternion.copy(rotation(.045 * rattle, 0, .082 * rattle + .039 * slump));
    }

    for (const [i, leg] of legs.entries()) {
      const contact = restContacts[i].clone();
      let pitch = 0;
      if (name === 'move') {
        const p = (phase + (leg.front === leg.side ? 0 : .5)) % 1;
        if (p < stance) {
          contact.z += MathUtils.lerp(.112, -.112, p / stance);
        } else {
          const lift = (p - stance) / (1 - stance);
          contact.z += MathUtils.lerp(-.112, .112, smooth(lift, 0, 1));
          contact.y += .101 * Math.pow(Math.sin(Math.PI * lift), 1.1);
          pitch = -.4 * Math.sin(tau * lift);
        }
      } else if (name === 'attack') {
        const [advance, lift, angle] = attackHoof(leg, t);
        contact.z += advance;
        contact.y += lift;
        pitch = angle;
      }
      setLeg(leg, body, contact, pitch);
      if (name === 'death') {
        const tuck = smooth(t - (leg.front === 1 ? 0 : .085), .17, .50);
        leg.thigh.quaternion.slerp(rotation(leg.front * .88, 0, leg.side * .15), tuck);
        leg.shin.quaternion.slerp(rotation(-leg.front * 1.51, 0, 0), tuck);
        leg.foot.quaternion.slerp(rotation(leg.front * .65, 0, leg.side * .1), tuck);
      }
    }

    if (name === 'death') {
      const y = contactBounds.setFromObject(root, true).min.y;
      // Let the flank take the weight without passing the kettle or the hooves through the ground.
      body.position.y -= Math.min(0, y) / root.scale.y;
      body.position.y -= Math.max(0, y) / root.scale.y * smooth(t, .50, .72);
    }
  }

  const animatedNodes = [body, head, mane, tail, kettle, ...ears.map(({ node }) => node),
    ...legs.flatMap(({ thigh, shin, foot }) => [thigh, shin, foot])];
  const clips = ([
    ['idle', 2.4, true], ['move', .78, true], ['attack', .76, false], ['death', 1.38, false],
  ] as const).map(([name, duration, loop]) => {
    const count = Math.ceil(duration * frameRate);
    const times = Array.from({ length: count + 1 }, (_, i) => duration * i / count);
    if (name === 'attack' && !times.some((t) => Math.abs(t - attackWindup) < 1e-6)) {
      times.push(attackWindup);
      times.sort((a, b) => a - b);
    }
    const rotations = animatedNodes.map((): number[] => []);
    const bodyPositions: number[] = [];
    const headPositions: number[] = [];
    const previous = animatedNodes.map(() => new Quaternion());
    for (const [frame, time] of times.entries()) {
      pose(name, loop && frame === times.length - 1 ? 0 : time, duration);
      bodyPositions.push(...body.position.toArray());
      headPositions.push(...head.position.toArray());
      animatedNodes.forEach((node, i) => {
        const q = node.quaternion;
        const sign = q.dot(previous[i]) < 0 ? -1 : 1;
        rotations[i].push(sign * q.x, sign * q.y, sign * q.z, sign * q.w);
        previous[i].set(sign * q.x, sign * q.y, sign * q.z, sign * q.w);
      });
    }
    return new AnimationClip(name, duration, [
      new VectorKeyframeTrack(body.name + '.position', times, bodyPositions),
      new VectorKeyframeTrack(head.name + '.position', times, headPositions),
      ...animatedNodes.map((node, i) => new QuaternionKeyframeTrack(node.name + '.quaternion', times, rotations[i])),
    ]);
  });
  body.position.copy(restingBody);
  head.position.copy(restingHead);
  for (const node of animatedNodes) node.quaternion.identity();
  root.updateMatrixWorld(true);
  return clips;
}
