import type { Group } from 'three';
import { PURE_ENTITY_DEFINITIONS } from '../../../../packages/shared/src/entities/registry';
import { animateMonster, footPlant, type PlantedLeg, poseAt, settleOnFloor, smooth, tau } from '../shared/monsterAnimation';

interface BadgerRig {
  body: Group;
  head: Group;
  ears: { node: Group; side: 1 | -1 }[];
  legs: PlantedLeg[];
  tail: Group;
  lid: Group;
}

const release = PURE_ENTITY_DEFINITIONS.monster_lesser_wolf.combat.windupDuration;

export function animateBadger(root: Group, { body, head, ears, legs, tail, lid }: BadgerRig) {
  const feet = legs.map((leg) => ({ ...leg, plant: footPlant(body, leg) }));
  const idleHeight = -.018;
  animateMonster(root, [body, head, ...ears.map(({ node }) => node),
    ...legs.flatMap(({ upper, knee, foot }) => [upper, knee, foot]), tail, lid], [body], [
    {
      name: 'idle', duration: 2.25, loop: true,
      pose: (t, phase) => {
        const breath = Math.sin(phase * tau);
        const sniff = smooth(t, .27, .39) - smooth(t, .52, .69)
          + .65 * (smooth(t, .57, .68) - smooth(t, .76, .93));
        const shift = Math.sin(tau * phase) * .009;
        body.position.x += shift;
        body.position.y += idleHeight + breath * .006;
        body.rotation.z = breath * .021;
        head.rotation.set(.105 + .18 * sniff, .075 * Math.sin(tau * phase - .4), -.023 * breath, 'YXZ');
        for (const { node, side } of ears) node.rotation.set(-.20 * sniff, 0, side * .11 * sniff);
        tail.rotation.y = Math.sin(phase * tau - .9) * .12;
        for (const { front, side, plant } of feet) {
          const tap = front === 1 && side === -1
            ? smooth(t, 1.22, 1.38) - smooth(t, 1.39, 1.55)
            : 0;
          plant(shift * .10, tap * .018, tap * .025, -tap * .12);
        }
      },
    },
    {
      name: 'move', duration: .56, loop: true,
      pose: (_, phase) => {
        const stride = phase * tau;
        const bob = Math.cos(2 * stride);
        body.position.y += -.054 + .018 * bob;
        body.position.x += .018 * Math.sin(stride);
        body.rotation.set(.065 * Math.sin(2 * stride), .05 * Math.sin(stride), .078 * Math.sin(stride), 'YXZ');
        head.rotation.set(.10 - .048 * Math.sin(2 * stride), -.036 * Math.sin(stride), -.044 * Math.sin(stride), 'YXZ');
        for (const { node, side } of ears) node.rotation.z = side * (.06 + .052 * Math.cos(2 * stride - side * .3));
        lid.rotation.x = .023 * Math.sin(2 * stride - .56);
        lid.rotation.z = -.016 * Math.sin(stride);
        tail.rotation.set(.14 * Math.sin(2 * stride - 1), .29 * Math.sin(stride - 1), 0);
        for (const { front, side, plant } of feet) {
          const p = (phase + (front === side ? .5 : 0) + (front < 0 ? .10 : 0)) % 1;
          const swing = p > .59 ? (p - .59) / .41 : 0;
          const reach = p <= .59 ? .096 - .192 * p / .59 : -.096 + .192 * smooth(swing, 0, 1);
          const lift = .087 * Math.sin(Math.PI * swing) ** 2;
          plant(.015 * side * Math.sin(Math.PI * swing), lift, reach, -.19 * Math.sin(tau * swing));
        }
      },
    },
    {
      name: 'attack', duration: .63, beats: [release],
      pose: (t) => {
        const shift = poseAt([
          [0, 0, idleHeight, 0], [.13, -.045, -.06, -.044], [.20, -.049, -.063, .011],
          [release, -.042, -.070, .069], [.33, -.028, -.058, .042], [.50, 0, idleHeight, 0],
        ], t);
        body.position.x += shift[0];
        body.position.y += shift[1];
        body.position.z += shift[2];
        body.rotation.set(...poseAt([
          [0, 0, 0, 0], [.14, -.11, -.16, -.13], [release, .12, .105, -.15], [.50, 0, 0, 0],
        ], t), 'YXZ');
        head.rotation.set(...poseAt([
          [0, .105, 0, 0], [.15, -.17, -.07, .05], [release, .11, -.045, .12], [.50, .105, 0, 0],
        ], t), 'YXZ');
        lid.rotation.x = .025 * (smooth(t, .19, .29) - smooth(t, .29, .45));
        tail.rotation.y = .32 * (smooth(t, .08, .21) - smooth(t, .29, .57));
        const rake = poseAt([
          [0, 0, 0, 0], [.093, .032, .10, -.058], [.165, .095, .147, -.104],
          [.216, .143, .127, .12], [release, .064, .060, .257], [.302, -.01, .046, .181],
          [.41, -.018, .046, .067], [.54, 0, 0, 0],
        ], t);
        const wrist = poseAt([[0, 0, 0, 0], [.165, -.37, 0, 0], [release, .19, -.19, 0], [.54, 0, 0, 0]], t);
        for (const { front, side, plant } of feet) {
          if (front === 1 && side === 1) plant(...rake, wrist[0], wrist[1]);
          else plant();
        }
      },
    },
    {
      name: 'death', duration: 1.12, beats: [.51, .65],
      pose: (t) => {
        const drop = smooth(t, .06, .48);
        const roll = smooth(t, .13, .57);
        const jolt = smooth(t, .46, .56) - smooth(t, .56, .71);
        body.position.x -= .125 * roll;
        body.position.y += idleHeight - .217 * drop;
        body.position.z += .053 * drop;
        body.rotation.set(.19 * drop - .19 * roll, -.16 * roll, 1.49 * roll + .10 * jolt, 'YXZ');
        head.rotation.set(.105 + .22 * drop, -.21 * roll, .17 * roll, 'YXZ');
        lid.rotation.z = -.085 * jolt;
        lid.rotation.x = .052 * jolt;
        tail.rotation.y = .30 * roll - .17 * jolt;
        const tuck = smooth(t, .10, .45);
        for (const { front, side, upper, knee, foot, plant } of feet) {
          plant(0, 0, 0);
          upper.quaternion.slerp(upper.quaternion.clone().identity(), tuck);
          knee.quaternion.slerp(knee.quaternion.clone().identity(), tuck);
          foot.quaternion.slerp(foot.quaternion.clone().identity(), tuck);
          upper.rotateX(-front * (.53 + side * .09) * tuck);
          upper.rotateZ(side * .18 * tuck);
          knee.rotateX(front * .43 * tuck);
          foot.rotateX(.31 * tuck);
        }
        settleOnFloor(root, body, smooth(t, .22, .58));
      },
    },
  ]);
}
