import { type Group, Quaternion, Vector3 } from 'three';
import { PURE_ENTITY_DEFINITIONS } from '../../../../packages/shared/src/entities/registry';
import { BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC } from '../../../../packages/shared/src/jungle/types';
import { animateMonster, footPlant, type PlantedLeg, poseAt, settleOnFloor, smooth, tau } from '../shared/monsterAnimation';

interface BramblehornRig {
  chassis: Group;
  head: Group;
  jaw: Group;
  legs: PlantedLeg[];
  plows: { node: Group; side: 1 | -1 }[];
  tail: Group[];
}

const release = PURE_ENTITY_DEFINITIONS.monster_vilemaw.combat.windupDuration;
const hoofImpact = BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC;
const restHeight = -.035;

export function animateBramblehorn(root: Group, { chassis, head, jaw, legs, plows, tail }: BramblehornRig) {
  const feet = legs.map((leg) => ({ ...leg, plant: footPlant(chassis, leg) }));
  const stance = chassis.position.clone();
  const across = new Vector3(1, 0, 0);
  animateMonster(root, [chassis, head, jaw, ...legs.flatMap(({ upper, knee, foot }) => [upper, knee, foot]),
    ...plows.map(({ node }) => node), ...tail], [chassis, head], [
    {
      name: 'idle', duration: 3.4, loop: true,
      pose: (_, phase) => {
        const beat = tau * phase;
        const breath = Math.sin(beat);
        chassis.position.y += restHeight + .012 * breath;
        chassis.rotation.x = -.029 * breath;
        head.rotation.x = .024 * breath;
        jaw.rotation.x = .036 * (1 + Math.sin(beat - .52));
        for (const { node, side } of plows) node.rotation.z = side * -.018 * breath;
        for (const [i, link] of tail.entries()) {
          link.rotation.y = (.091 + i * .027) * Math.sin(beat - .45 * i);
          link.rotation.x = .031 * Math.sin(beat - .51 * i);
        }
        for (const { plant } of feet) plant();
      },
    },
    {
      name: 'turn_in_place', duration: .90, beats: [.18, .38, .52, .72],
      pose: (t) => {
        const turn = smooth(t, .05, .75);
        const first = smooth(t, .12, .39);
        const second = smooth(t, .45, .73);
        chassis.position.y += restHeight - .015 * Math.sin(Math.PI * turn);
        chassis.rotation.y = .26 * turn;
        chassis.rotation.z = .055 * (Math.sin(first * Math.PI) - Math.sin(second * Math.PI));
        head.rotation.y = .13 * (smooth(t, 0, .30) - smooth(t, .42, .90));
        for (const [i, link] of tail.entries()) link.rotation.y = -.12 * (smooth(t, .12 + i * .047, .42 + i * .041)
          - smooth(t, .49 + i * .043, .71 + i * .043));
        for (const { front, side, plant } of feet) {
          const step = front === side ? first : second;
          const yaw = .255 * step;
          const dx = (front === 1 ? .257 : -.265) * Math.sin(yaw) + side * .214 * (Math.cos(yaw) - 1);
          const dz = -side * .214 * Math.sin(yaw) + (front === 1 ? .257 : -.265) * (Math.cos(yaw) - 1);
          plant(dx, .040 * Math.sin(step * Math.PI), dz, 0, yaw);
        }
      },
    },
    {
      name: 'aggro', duration: 1.24, beats: [.33, .61],
      pose: (t) => {
        const brace = smooth(t, .01, .28) - smooth(t, .69, 1.17);
        const bellow = smooth(t, .12, .34) - smooth(t, .55, 1.08);
        chassis.position.y += restHeight - .053 * brace;
        chassis.position.z += .035 * brace;
        chassis.rotation.x = .13 * brace;
        head.rotation.x = -.42 * bellow;
        jaw.rotation.x = .53 * bellow;
        for (const { node, side } of plows) node.rotation.z = side * .12 * brace;
        for (const [i, link] of tail.entries()) link.rotation.x = .12 * (smooth(t, .11 + i * .033, .35 + i * .04)
          - smooth(t, .55 + i * .065, .91 + i * .065));
        for (const { plant } of feet) plant();
      },
    },
    {
      name: 'attack', duration: .86, beats: [release, release + .04],
      pose: (t) => {
        const charge = smooth(t, .032, .212) - smooth(t, .212, release);
        const lunge = smooth(t, .22, release) - smooth(t, .34, .68);
        const open = smooth(t, .241, release) - smooth(t, .37, .57);
        chassis.position.y += restHeight - .066 * charge - .034 * lunge;
        chassis.position.z += -.044 * charge + .075 * lunge;
        chassis.rotation.x = .16 * charge + .077 * lunge;
        head.position.z += -.028 * charge + .018 * lunge;
        head.rotation.x = -.27 * charge - .12 * lunge;
        jaw.rotation.x = .55 * open;
        for (const { node, side } of plows) node.rotation.set(.053 * charge - .10 * lunge, 0, side * .065 * charge);
        for (const [i, link] of tail.entries()) {
          link.rotation.x = .13 * (smooth(t, .18 + .035 * i, .32 + .035 * i) - smooth(t, .49 + .045 * i, .71 + .02 * i));
          link.rotation.y = .12 * lunge * Math.sin(.40 + .59 * i);
        }
        for (const { plant } of feet) plant();
      },
    },
    {
      name: 'attack_shockwave', duration: 1.42, beats: [.18, .46, .57, hoofImpact, .77, 1.04],
      pose: (t) => {
        const load = smooth(t, .03, .18) - smooth(t, .18, .42);
        const rear = smooth(t, .18, .46) - smooth(t, .57, hoofImpact);
        const impact = smooth(t, .59, hoofImpact) - smooth(t, .76, 1.14);
        chassis.position.y += restHeight - .045 * load + .084 * rear - .064 * impact;
        chassis.position.z += -.063 * rear + .039 * impact;
        chassis.rotation.x = .16 * load - .47 * rear + .21 * impact;
        head.rotation.x = -.20 * load + .18 * rear - .11 * impact;
        jaw.rotation.x = .31 * rear + .29 * impact;
        for (const { node, side } of plows) node.rotation.set(.14 * rear - .22 * impact, 0, side * .10 * impact);
        for (const [i, link] of tail.entries()) {
          link.rotation.x = -.13 * rear + .19 * (smooth(t, hoofImpact + i * .023, .84 + i * .021)
            - smooth(t, .90 + i * .030, 1.07 + i * .044));
        }
        for (const { front, plant } of feet) {
          if (front === 1) plant(0, .265 * rear, -.108 * rear, -.33 * rear);
          else plant();
        }
      },
    },
    {
      name: 'death', duration: 1.83, beats: [.22, .62, .83, 1.15],
      pose: (t) => {
        const sag = smooth(t, .10, .70);
        const finish = smooth(t, .58, 1.36);
        const shake = smooth(t, .63, .82) - smooth(t, .83, 1.08);
        const shift = poseAt([
          [0, 0, restHeight, 0], [.23, -.025, -.078, .004], [.65, -.065, -.181, .049],
          [1.32, -.072, -.338, .058],
        ], t);
        chassis.position.set(stance.x + shift[0], stance.y + shift[1], stance.z + shift[2]);
        chassis.rotation.set(.24 * sag - .13 * finish, .10 * finish, .12 * sag + .05 * finish + .04 * shake, 'YXZ');
        head.rotation.set(.15 * sag - .11 * finish, -.23 * finish, .12 * finish, 'YXZ');
        jaw.rotation.x = .45 * smooth(t, .05, .40) + .17 * finish - .095 * shake;
        for (const { node, side } of plows) node.rotation.set(.16 * sag - .13 * shake, 0, side * (.14 * finish + .086 * shake));
        for (const [i, link] of tail.entries()) {
          const fall = smooth(t, .29 + i * .086, .69 + i * .11);
          link.rotation.x = -.095 * fall + .081 * shake;
          link.rotation.y = .16 * fall;
        }
        for (const { front, side, upper, knee, foot, plant } of feet) {
          plant(side * .023 * sag, 0, front * .036 * sag);
          // Once a knee takes the load, fold the mechanical link back onto itself.
          const foldedUpper = new Quaternion().setFromAxisAngle(across, front * (1.13 + .04 * side));
          const foldedKnee = new Quaternion().setFromAxisAngle(across, front * -2.16);
          const foldedHoof = foldedKnee.clone().invert().multiply(foldedUpper.clone().invert())
            .multiply(chassis.quaternion.clone().invert());
          upper.quaternion.slerp(foldedUpper, finish);
          knee.quaternion.slerp(foldedKnee, finish);
          foot.quaternion.slerp(foldedHoof, finish);
        }
        settleOnFloor(root, chassis, finish);
      },
    },
  ]);
}
