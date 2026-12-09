import { type Group, Quaternion, Vector3 } from 'three';
import { PURE_ENTITY_DEFINITIONS } from '../../../../packages/shared/src/entities/registry';
import { animateMonster, type PoseKey, poseAt, settleOnFloor, smooth, tau } from './monsterAnimation';

export interface CrowSide {
  side: 1 | -1;
  shoulder: Group;
  elbow: Group;
  thigh: Group;
  foot: Group;
}

interface CrowRig {
  body: Group;
  head: Group;
  jaw: Group;
  crest: Group;
  tail: Group;
  sides: CrowSide[];
}

export function animateCrow(root: Group, elder: boolean, { body, head, jaw, crest, tail, sides }: CrowRig) {
  const id = elder ? 'monster_big_wraith' : 'monster_lesser_wraith';
  const release = PURE_ENTITY_DEFINITIONS[id].combat.windupDuration;
  const stance = body.position.clone();
  const tuckedTalon = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), .52);
  const legs = sides.map(({ thigh, foot }) => ({
    thigh, foot, bind: thigh.position.clone(), perch: thigh.position.clone().add(foot.position),
  }));

  const wings = (spread: number, flap: number, tip: number, stagger = 0) => {
    for (const { side, shoulder, elbow } of sides) {
      const stroke = flap + side * stagger;
      shoulder.rotation.set(.16 * (1 - spread), side * (1.42 - 1.32 * spread),
        side * (-.37 * (1 - spread) + stroke), 'YXZ');
      elbow.rotation.set(.048, side * (.14 - .04 * spread), side * tip, 'YXZ');
    }
  };
  const feet = (tuck: number) => {
    const inverseBody = body.quaternion.clone().invert();
    for (const { thigh, foot, bind, perch } of legs) {
      thigh.rotation.x = tuck * 1.14;
      // Preserve the actual talon contact in perch poses while the breast and head move.
      const pinned = perch.clone().add(stance).sub(body.position).applyQuaternion(inverseBody)
        .sub(foot.position.clone().applyQuaternion(thigh.quaternion));
      thigh.position.copy(pinned).lerp(bind, tuck);
      const localFloor = thigh.quaternion.clone().invert().multiply(inverseBody);
      foot.quaternion.copy(localFloor).slerp(tuckedTalon, tuck);
    }
  };
  const scan: readonly PoseKey[] = elder ? [
    [0, -.02, 0, 0], [.45, -.13, -.34, -.06], [1.01, -.08, -.34, -.08],
    [1.77, .05, .32, .06], [2.28, .01, .27, .08], [3.20, -.02, 0, 0],
  ] : [
    [0, .04, 0, 0], [.19, -.04, -.11, -.23], [.49, -.02, -.09, -.18],
    [.72, .07, .20, .21], [1.04, .02, .13, .17], [1.47, .04, 0, 0],
  ];
  animateMonster(root, [body, head, jaw, crest, tail, ...sides.flatMap(({ shoulder, elbow, thigh, foot }) =>
    [shoulder, elbow, thigh, foot])], [body, ...sides.map(({ thigh }) => thigh)], [
    {
      name: 'idle', duration: elder ? 3.2 : 1.85, loop: true,
      pose: (t, phase) => {
        const breath = Math.sin(phase * tau);
        body.position.y += -.009 + .009 * breath;
        body.rotation.x = -.019 * breath;
        head.rotation.set(...poseAt(scan, t), 'YXZ');
        crest.rotation.x = (elder ? .14 : .07) * Math.sin(tau * phase - .66);
        const fan = elder ? Math.sin(tau * phase) * .065
          : .22 * (smooth(t, 1.25, 1.34) - smooth(t, 1.35, 1.53));
        tail.rotation.y = fan;
        tail.rotation.x = -.045 * breath;
        wings(.015, .016 * breath, .025 * breath);
        feet(0);
      },
    },
    {
      name: 'move', duration: elder ? .72 : .38, loop: true,
      pose: (_, phase) => {
        const beat = phase * tau;
        const lift = Math.sin(beat);
        body.position.y += (elder ? .274 : .205) + (elder ? .065 : .041) * Math.cos(beat - .66);
        body.rotation.x = (elder ? .29 : .34) + .062 * Math.sin(beat - .58);
        head.rotation.x = -body.rotation.x + .028 * Math.sin(beat - .2);
        crest.rotation.x = .18 + .09 * lift;
        tail.rotation.set(.12 - .13 * Math.cos(beat - .65), (elder ? .145 : .072) * Math.sin(beat - .64), 0);
        wings(.96, (elder ? .79 : .63) * lift + .06, (elder ? .37 : .28) * Math.sin(beat - .58));
        feet(1);
      },
    },
    {
      name: 'attack', duration: elder ? .74 : .60, beats: [release, release + .035],
      pose: (t) => {
        const recoil = smooth(t, .027, .166) - smooth(t, .165, release);
        const thrust = smooth(t, .155, release) - smooth(t, release + .022, elder ? .53 : .42);
        const open = smooth(t, release - .036, release) - smooth(t, release + .027, release + .13);
        const spread = elder ? .42 * (smooth(t, .035, .19) - smooth(t, .30, .59))
          : .29 * (smooth(t, .081, .179) - smooth(t, .249, .43));
        body.position.y += -.009 + (elder ? .022 : .011) * recoil - .017 * thrust;
        body.position.z += -.045 * recoil + .040 * thrust;
        body.rotation.x = -.15 * recoil + .19 * thrust;
        head.rotation.x = (elder ? -.27 : -.19) * recoil - .16 * thrust;
        jaw.rotation.x = (elder ? .58 : .49) * open;
        crest.rotation.x = -.17 * recoil + .24 * thrust;
        tail.rotation.x = -.16 * recoil + .15 * thrust;
        wings(spread, .45 * recoil - .18 * thrust, .14 * recoil, elder ? 0 : .18 * spread);
        feet(0);
      },
    },
    {
      name: 'death', duration: elder ? 1.47 : 1.10,
      beats: elder ? [.23, .79] : [.14, .49],
      pose: (t) => {
        const deployed = smooth(t, .06, elder ? .27 : .16) - smooth(t, elder ? .42 : .22, elder ? .96 : .62);
        const collapse = smooth(t, elder ? .31 : .18, elder ? .79 : .49);
        const slide = smooth(t, .25, elder ? .71 : .46);
        const flutter = Math.sin(t * (elder ? 18 : 29)) * deployed;
        body.position.set((elder ? .088 : -.095) * slide, stance.y + .10 * deployed - .185 * collapse,
          stance.z + .069 * slide);
        body.rotation.set((elder ? .44 : .22) * collapse, -.14 * collapse,
          (elder ? -1.02 : 1.40) * collapse, 'YXZ');
        head.rotation.set(-.19 * deployed + .28 * collapse, .19 * collapse, .19 * collapse);
        jaw.rotation.x = .20 * deployed + .20 * collapse;
        crest.rotation.x = .26 * collapse + .17 * flutter;
        tail.rotation.set(.24 * collapse, .24 * collapse, .12 * flutter);
        wings(.82 * deployed + .15 * collapse, .37 * flutter + .11 * collapse,
          .24 * flutter, .21 * deployed + (elder ? .34 : -.25) * collapse);
        feet(Math.max(deployed * .51, .79 * collapse));
        settleOnFloor(root, body, collapse);
      },
    },
  ]);
}
