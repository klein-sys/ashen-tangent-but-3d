import * as THREE from 'three';
import type { BossId } from '../bosses/bossDefinitions';
import type { HarvestableNodeModelBundle, MinionModelBundle } from './ProceduralModels';
import {
  alignSegmentDown, approach, hexRgb, lerpKeys, mergeStaticMeshes, mixRgb, PixelCanvas,
  solveTwoBoneArm, sweepGeometry, v3,
} from './SculptKit';

export type { HarvestableNodeModelBundle, MinionModelBundle } from './ProceduralModels';

type Point = readonly [number, number, number];
type Profile = readonly (readonly [number, number])[];

const ivory = 0xffe8b7;
const ink = 0x223657;
const cobalt = 0x315da8;
const teal = 0x2b9287;
const gold = 0xe8ac50;
const amber = 0xffdb76;
const sides = [-1, 1] as const;
const tau = Math.PI * 2;

function paint(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.77 });
}

function enamel(color: number, strength = 0.25): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: strength, roughness: 0.48 });
}

const creamPaint = paint(ivory);
const navyPaint = paint(ink);
const bluePaint = paint(cobalt);
const tealPaint = paint(teal);
const giltPaint = paint(gold);
const matte = {
  front: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.77 }),
  double: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.77, side: THREE.DoubleSide }),
};

function part(parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, at: Point = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function pivot(parent: THREE.Group, name: string, at: Point = [0, 0, 0]): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...at);
  parent.add(group);
  return group;
}

function round(parent: THREE.Group, material: THREE.Material, at: Point, size: Point): THREE.Mesh {
  const mesh = part(parent, new THREE.SphereGeometry(1, 8, 6), material, at);
  mesh.scale.set(...size);
  return mesh;
}

function carve(
  parent: THREE.Group, material: THREE.Material, points: readonly Point[], profile: Profile,
  segments: number, radial: number, width = 1, depth = 1, up?: Point,
): THREE.Mesh {
  const geometry = sweepGeometry(points.map((point) => v3(...point)), segments, {
    radial, radius: (t) => lerpKeys(profile, t), scaleX: () => width, scaleY: () => depth,
    up: up && v3(...up), capStart: true, capEnd: true,
  });
  return part(parent, geometry, material);
}

function turn(parent: THREE.Group, material: THREE.Material, profile: Profile, sides: number, at: Point = [0, 0, 0]): THREE.Mesh {
  return part(parent, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), sides), material, at);
}

function plate(parent: THREE.Group, material: THREE.Material, outline: readonly (readonly [number, number])[], depth: number): THREE.Mesh {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  return part(parent, new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 }), material);
}

function advance(dt: number): number {
  return Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, 0.1) : 0;
}

function glazedCoat(dark: number, light: number, stippled = false): THREE.Material {
  const base = hexRgb(dark);
  const highlight = hexRgb(light);
  const canvas = new PixelCanvas(64, 64, base).shade((u, v) => {
    const band = Math.abs(Math.sin(v * Math.PI));
    const dapple = stippled && Math.sin(u * 65 + v * 50) * Math.sin(v * 80) > 0.7;
    return mixRgb(base, highlight, (band > 0.8 ? 0.7 : band > 0.48 ? 0.4 : 0.12) + (dapple ? 0.18 : 0));
  });
  return new THREE.MeshStandardMaterial({ map: canvas.toTexture(), roughness: 0.77 });
}

function paintedEye(iris: number, slit = false): THREE.MeshStandardMaterial {
  const canvas = new PixelCanvas(32, 32, hexRgb(ink));
  canvas.ellipse(15.5, 15.5, 13.8, 12.2, hexRgb(ivory));
  canvas.ellipse(16.3, 15.4, 9, 10.8, hexRgb(iris));
  canvas.ellipse(17.1, 15.4, slit ? 2 : 4.8, 8.2, hexRgb(ink));
  canvas.ellipse(13.2, 21, 2.6, 2.4, [255, 253, 227]);
  return new THREE.MeshStandardMaterial({ map: canvas.toTexture(), roughness: 0.58, emissive: 0x75602e, emissiveIntensity: 0.14 });
}

function eye(parent: THREE.Group, material: THREE.Material, side: number, at: Point, width: number, height: number): void {
  const lens = new THREE.CircleGeometry(1, 12);
  // Raise the painted center slightly so a curved cheek never covers the pupil.
  lens.getAttribute('position').setZ(0, 0.029);
  lens.computeVertexNormals();
  const painted = part(parent, lens, material, at);
  painted.scale.set(width, height, 1);
  painted.rotation.y = side * 0.55;
  painted.rotation.z = side * -0.12;
}

// IK keeps paws attached to their targets while the torso breathes and crouches.
function limb(parent: THREE.Group, length: readonly [number, number], radius: number, material: THREE.Material) {
  const [upperLength, lowerLength] = length;
  const upper = carve(parent, material, [[0, 0, 0], [0.025, -upperLength * 0.48, 0], [0, -upperLength, 0]],
    [[0, radius], [0.42, radius * 0.76], [1, radius * 0.58]], 4, 6);
  const lower = carve(parent, material, [[0, 0, 0], [0, -lowerLength * 0.5, -0.015], [0, -lowerLength, 0]],
    [[0, radius * 0.6], [0.45, radius * 0.48], [1, radius * 0.52]], 4, 6);
  const elbow = v3(0, 0, 0);
  const end = v3(0, 0, 0);
  return (origin: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3) => {
    solveTwoBoneArm(origin, target, upperLength, lowerLength, pole, elbow, end);
    alignSegmentDown(upper, origin, elbow);
    alignSegmentDown(lower, elbow, end);
    return end;
  };
}

function leg(
  parent: THREE.Group, anchor: Point, lengths: readonly [number, number], radius: number,
  material: THREE.Material, toes: THREE.Material, size: Point, bend: number,
) {
  const moveLimb = limb(parent, lengths, radius, material);
  const foot = round(parent, toes, [0, 0, 0], size);
  const origin = v3(...anchor);
  const target = v3(...anchor);
  const pole = v3(0, 0, bend);
  return (stride: number, lift: number, torsoHeight: number) => {
    origin.y = anchor[1] + torsoHeight;
    target.set(anchor[0] * 1.04, size[1] + lift, anchor[2] + stride + 0.025);
    foot.position.copy(moveLimb(origin, target, pole));
    foot.position.z += size[2] * 0.27;
  };
}

const wolfCoat = glazedCoat(cobalt, 0x8fbce3, true);
const wolfEye = paintedEye(0x6fe4d4);

export function createPhaseWolfModel(): MinionModelBundle {
  const group = new THREE.Group();
  group.name = 'phase_wolf_rig';
  const body = pivot(group, 'painted-coat');
  carve(body, wolfCoat, [[0, 0.63, -0.65], [0, 0.72, -0.33], [0, 0.79, 0.13], [0, 0.88, 0.44], [0, 0.99, 0.55]],
    [[0, 0.06], [0.25, 0.25], [0.65, 0.31], [1, 0.13]], 10, 10, 0.78);
  carve(body, creamPaint, [[0, 0.58, 0.22], [0, 0.71, 0.41], [0, 0.98, 0.5]],
    [[0, 0.025], [0.47, 0.21], [1, 0.09]], 6, 8, 1.05, 0.62);

  const head = pivot(body, 'wolf-head', [0, 1.01, 0.41]);
  carve(head, bluePaint, [[0, 0.08, -0.16], [0, 0.11, 0.07], [0, 0.03, 0.25]],
    [[0, 0.1], [0.46, 0.225], [1, 0.13]], 6, 10, 1.13, 0.88);
  carve(head, creamPaint, [[0, -0.028, 0.08], [0, -0.044, 0.25], [0, -0.05, 0.45]],
    [[0, 0.115], [0.52, 0.128], [1, 0.069]], 5, 8, 1.18, 0.83);
  round(head, navyPaint, [0, -0.021, 0.45], [0.075, 0.045, 0.036]);
  for (const side of sides) {
    carve(head, creamPaint, [[side * 0.11, 0.012, 0.19], [side * 0.19, -0.01, 0.08], [side * 0.27, -0.095, -0.065]],
      [[0, 0.07], [0.45, 0.07], [1, 0.006]], 5, 6, 0.58, 0.9);
    carve(head, bluePaint, [[side * 0.14, 0.21, -0.05], [side * 0.19, 0.32, -0.059], [side * 0.235, 0.48, -0.089]],
      [[0, 0.108], [0.4, 0.072], [1, 0.003]], 5, 6, 1, 0.62, [0, 0, 1]);
    carve(head, creamPaint, [[side * 0.147, 0.23, 0.007], [side * 0.188, 0.31, -0.017], [side * 0.222, 0.425, -0.061]],
      [[0, 0.052], [0.41, 0.045], [1, 0.002]], 4, 6, 1, 0.32, [0, 0, 1]);
    eye(head, wolfEye, side, [side * 0.15, 0.093, 0.265], 0.073, 0.053);
    carve(head, navyPaint, [[side * 0.087, 0.146, 0.278], [side * 0.145, 0.162, 0.257], [side * 0.205, 0.157, 0.203]],
      [[0, 0.005], [0.5, 0.022], [1, 0.005]], 4, 5);
  }
  const crescent = Array.from({ length: 7 }, (_, i): Point => {
    const a = i * Math.PI / 5 - Math.PI * 0.08;
    return [Math.cos(a) * 0.066, 0.206 + Math.sin(a) * 0.049, 0.220 - Math.sin(a) * 0.033];
  });
  const marking = enamel(0x9bffec, 0.23);
  carve(head, marking, crescent, [[0, 0.003], [0.52, 0.018], [1, 0.003]], 8, 5);

  const tail = pivot(body, 'wolf-tail', [0, 0.66, -0.53]);
  carve(tail, wolfCoat, [[0, 0, 0], [0.06, 0.14, -0.33], [0.19, 0.33, -0.61], [0.24, 0.48, -0.74]],
    [[0, 0.10], [0.58, 0.145], [1, 0.007]], 9, 8, 0.91);
  carve(tail, creamPaint, [[0.14, 0.256, -0.526], [0.195, 0.344, -0.626], [0.24, 0.488, -0.747]],
    [[0, 0.074], [0.31, 0.116], [1, 0.004]], 6, 8, 0.98);

  mergeStaticMeshes(body, [head, tail], matte);
  mergeStaticMeshes(head, [], matte);
  mergeStaticMeshes(tail, [], matte);
  const paws = sides.flatMap((side) => [
    leg(group, [side * 0.188, 0.66, 0.30], [0.30, 0.33], 0.095, bluePaint, creamPaint, [0.091, 0.067, 0.119], -1),
    leg(group, [side * 0.171, 0.60, -0.36], [0.29, 0.30], 0.103, bluePaint, creamPaint, [0.088, 0.066, 0.111], 1),
  ]);

  let pace = 0;
  let clock = 0;
  let gait = 0;
  const update: MinionModelBundle['update'] = (dt, state) => {
    const step = advance(dt);
    const windup = state === 'ATTACK_WINDUP';
    const stagger = state === 'STAGGERED';
    pace = (pace + step * (state === 'CHASE' ? 12 : 6)) % tau;
    clock = (clock + step * 2) % tau;
    gait = approach(gait, state === 'CHASE' ? 1 : state === 'IDLE_PATROL' ? 0.47 : 0, 10, step);
    body.position.y = approach(body.position.y, windup ? -0.12 : Math.sin(clock) * 0.019, 12, step);
    head.rotation.x = approach(head.rotation.x, windup ? 0.18 : stagger ? -0.24 : 0, 12, step);
    head.rotation.z = approach(head.rotation.z, stagger ? 0.23 : 0, 11, step);
    head.rotation.y = Math.sin(clock) * 0.09 * (1 - gait);
    tail.rotation.y = Math.sin(clock + pace) * (0.17 + gait * 0.16);
    marking.emissiveIntensity = windup ? 0.83 : 0.22 + Math.sin(clock) * 0.10;
    paws.forEach((move, i) => {
      const swing = Math.sin(pace + (i === 1 || i === 2 ? Math.PI : 0));
      move(swing * 0.17 * gait, Math.max(0, swing) * 0.09 * gait, body.position.y);
    });
  };
  update(0);
  return { group, update };
}

const sentinelEye = paintedEye(0xf8be4e);
const bronzePaint = paint(0x927041);
const wingPaint = new THREE.MeshStandardMaterial({ color: 0x318d91, roughness: 0.77, side: THREE.DoubleSide });

function sentinelShield(parent: THREE.Group): THREE.Group {
  const shield = pivot(parent, 'sun-shield');
  const face = turn(shield, bluePaint, [[0, -0.033], [0.23, -0.033], [0.265, 0], [0.228, 0.033], [0, 0.06]], 12);
  face.rotation.x = Math.PI / 2;
  const rim = part(shield, new THREE.TorusGeometry(0.234, 0.027, 5, 16), giltPaint, [0, 0, 0.025]);
  rim.scale.y = 1.01;
  const canvas = new PixelCanvas(64, 64, hexRgb(cobalt));
  for (let i = 0; i < 8; i++) {
    const a = i * tau / 8;
    canvas.line(32 + Math.cos(a) * 13, 32 + Math.sin(a) * 13, 32 + Math.cos(a) * 23, 32 + Math.sin(a) * 23, 3.2, hexRgb(gold));
  }
  canvas.ellipse(32, 32, 10.4, 10.4, hexRgb(ivory));
  canvas.line(27, 27, 37, 37, 2.4, hexRgb(bronzePaint.color.getHex()));
  const medallion = new THREE.MeshStandardMaterial({ map: canvas.toTexture(), roughness: 0.65 });
  part(shield, new THREE.CircleGeometry(0.197, 14), medallion, [0, 0, 0.066]);
  mergeStaticMeshes(shield, [], matte);
  return shield;
}

export function createSkeletalSentinelModel(): MinionModelBundle {
  const group = new THREE.Group();
  group.name = 'skeletal_sentinel_rig';
  const body = pivot(group, 'sentinel-torso');
  carve(body, creamPaint, [[0, 0.64, 0], [0, 0.89, -0.016], [0, 1.18, -0.025]],
    [[0, 0.07], [0.52, 0.043], [1, 0.067]], 6, 7, 1.13, 1, [0, 0, 1]);
  carve(body, creamPaint, [[-0.19, 0.64, 0], [0, 0.66, 0.025], [0.19, 0.64, 0]],
    [[0, 0.048], [0.5, 0.085], [1, 0.048]], 5, 7, 0.84);
  carve(body, tealPaint, [[0, 1.13, -0.075], [0, 0.96, -0.17], [0.055, 0.71, -0.21], [0.09, 0.63, -0.21]],
    [[0, 0.13], [0.5, 0.19], [1, 0.09]], 7, 8, 1.22, 0.18, [0, 0, -1]);
  for (let i = 0; i < 3; i++) {
    const y = 1.043 - i * 0.10;
    const width = 0.206 - i * 0.025;
    for (const side of sides) {
      carve(body, creamPaint, [[side * 0.029, y + 0.02, -0.04], [side * width, y, 0.034], [side * width * 0.66, y - 0.035, 0.135], [side * 0.025, y - 0.054, 0.152]],
        [[0, 0.029], [0.58, 0.027], [1, 0.019]], 6, 5);
    }
  }
  for (const side of sides) {
    carve(body, giltPaint, [[side * 0.095, 1.13, 0.02], [side * 0.20, 1.15, 0.01], [side * 0.295, 1.095, 0.029]],
      [[0, 0.031], [0.46, 0.078], [1, 0.019]], 6, 8, 1.27, 0.55);
  }
  const badge = part(body, new THREE.OctahedronGeometry(0.087), tealPaint, [0, 1.044, 0.169]);
  badge.scale.set(0.85, 1.18, 0.37);

  const skull = pivot(body, 'sentinel-skull', [0, 1.285, 0.01]);
  carve(skull, creamPaint, [[0, 0.04, -0.15], [0, 0.081, 0.03], [0, 0.036, 0.15]],
    [[0, 0.10], [0.50, 0.184], [1, 0.139]], 7, 10, 1.04, 1);
  carve(skull, creamPaint, [[-0.102, -0.041, 0.105], [-0.102, -0.121, 0.150], [0, -0.137, 0.184], [0.102, -0.121, 0.150], [0.102, -0.041, 0.105]],
    [[0, 0.043], [0.5, 0.034], [1, 0.043]], 8, 6);
  const nose = part(skull, new THREE.OctahedronGeometry(0.037), navyPaint, [0, -0.032, 0.161]);
  nose.scale.z = 0.30;
  for (const side of sides) {
    round(skull, navyPaint, [side * 0.082, 0.019, 0.156], [0.065, 0.061, 0.031]);
    eye(skull, sentinelEye, side, [side * 0.088, 0.016, 0.188], 0.041, 0.041);
    carve(skull, giltPaint, [[side * 0.17, 0.054, 0.043], [side * 0.115, 0.151, 0.109], [0, 0.177, 0.142]],
      [[0, 0.022], [0.5, 0.033], [1, 0.031]], 5, 6);
  }
  const crest = enamel(0x86efd4);
  const inset = part(skull, new THREE.OctahedronGeometry(0.051), crest, [0, 0.177, 0.16]);
  inset.scale.z = 0.42;
  mergeStaticMeshes(body, [skull], matte);
  mergeStaticMeshes(skull, [], matte);

  const feet = sides.map((side) => leg(group, [side * 0.128, 0.64, 0], [0.31, 0.31], 0.061,
    creamPaint, navyPaint, [0.065, 0.044, 0.117], 1));
  const arms = sides.map((side) => ({
    move: limb(group, [0.27, 0.29], 0.049, creamPaint),
    origin: v3(side * 0.229, 1.102, 0), target: v3(0, 0, 0), pole: v3(side, 0.1, -0.25),
  }));

  const shield = sentinelShield(group);
  const sword = pivot(group, 'sunblade');
  carve(sword, navyPaint, [[0, -0.113, 0], [0, -0.024, 0], [0, 0.09, 0]], [[0, 0.034], [0.5, 0.025], [1, 0.028]], 4, 7);
  carve(sword, giltPaint, [[-0.143, 0.124, 0], [0, 0.081, 0], [0.143, 0.124, 0]], [[0, 0.014], [0.5, 0.04], [1, 0.014]], 6, 6);
  carve(sword, creamPaint, [[0, 0.101, 0], [0, 0.39, 0], [0.018, 0.70, 0]],
    [[0, 0.064], [0.43, 0.073], [0.8, 0.055], [1, 0.002]], 7, 4, 1, 0.27, [0, 0, 1]);
  carve(sword, giltPaint, [[0, 0.115, 0.016], [0, 0.35, 0.018], [0.010, 0.61, 0.011]],
    [[0, 0.014], [0.37, 0.011], [1, 0.002]], 5, 4, 1, 0.38, [0, 0, 1]);
  mergeStaticMeshes(sword, [], matte);

  let pace = 0;
  let clock = 0;
  let gait = 0;
  let guard = 0;
  const update: MinionModelBundle['update'] = (dt, state) => {
    const step = advance(dt);
    const windup = state === 'ATTACK_WINDUP';
    const stagger = state === 'STAGGERED';
    pace = (pace + step * (state === 'CHASE' ? 10 : 6)) % tau;
    clock = (clock + step * 2.2) % tau;
    gait = approach(gait, state === 'CHASE' ? 1 : state === 'IDLE_PATROL' ? 0.50 : 0, 10, step);
    guard = approach(guard, windup ? 1 : 0, 12, step);
    body.position.y = Math.sin(clock) * 0.012 - guard * 0.064;
    skull.rotation.x = approach(skull.rotation.x, stagger ? -0.25 : guard * 0.18, 10, step);
    skull.rotation.y = Math.sin(clock) * 0.15 * (1 - gait);
    skull.rotation.z = approach(skull.rotation.z, stagger ? -0.24 : 0, 9, step);
    crest.emissiveIntensity = 0.26 + guard * 0.65;
    for (const [i, side] of sides.entries()) {
      const swing = Math.sin(pace) * side;
      feet[i](swing * 0.153 * gait, Math.max(0, swing) * 0.095 * gait, body.position.y);
      const arm = arms[i];
      arm.origin.y = 1.102 + body.position.y;
      arm.target.set(side * (0.30 + guard * (side === 1 ? 0.20 : 0.04)),
        0.611 + guard * (side === 1 ? 0.48 : 0.25), 0.100 - swing * gait * 0.13 + guard * 0.21);
      (side === 1 ? sword : shield).position.copy(arm.move(arm.origin, arm.target, arm.pole));
    }
    sword.rotation.set(-0.36 + guard * 0.62, 0, -0.33 - guard * 0.58);
    shield.rotation.y = -0.4 + guard * 0.37 + Math.sin(clock) * 0.055;
    shield.position.z += 0.07;
  };
  update(0);
  return { group, update };
}

const drakePaint = paint(0xc3644e);
const drakeCoat = glazedCoat(0xb85045, 0xf09760, true);
const drakeEye = paintedEye(amber, true);

function drakeWing(parent: THREE.Group, side: number): THREE.Group {
  const joint = pivot(parent, side === -1 ? 'left-wing' : 'right-wing', [side * 0.156, 0.74, 0.13]);
  const sail = pivot(joint, 'wing-sail');
  sail.rotation.x = -0.22;
  const outline = [
    [0, 0], [0.22, 0.35], [0.62, 0.52], [0.86, 0.37], [0.65, 0.25], [0.58, 0.05],
    [0.47, 0.18], [0.33, 0.15], [0.28, -0.03], [0.17, 0.058], [0.06, -0.07],
  ] as const;
  const membrane = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x * side, y)));
  part(sail, new THREE.ShapeGeometry(membrane, 1), wingPaint);
  carve(sail, drakePaint, [[0, 0, 0], [side * 0.23, 0.35, 0.006], [side * 0.61, 0.516, 0], [side * 0.86, 0.37, 0]],
    [[0, 0.084], [0.4, 0.052], [0.75, 0.034], [1, 0.009]], 8, 7, 0.82, 0.76);
  carve(sail, creamPaint, [[side * 0.37, 0.405, 0], [side * 0.506, 0.25, 0.011], [side * 0.58, 0.05, 0]],
    [[0, 0.032], [0.43, 0.024], [1, 0.004]], 6, 5, 0.87, 0.53);
  carve(sail, creamPaint, [[side * 0.22, 0.344, 0], [side * 0.266, 0.178, 0.008], [side * 0.28, -0.03, 0]],
    [[0, 0.027], [0.43, 0.021], [1, 0.004]], 6, 5, 0.87, 0.53);
  mergeStaticMeshes(sail, [], matte);
  return joint;
}

export function createDrakeWyrmlingModel(): MinionModelBundle {
  const group = new THREE.Group();
  group.name = 'drake_wyrmling_rig';
  const body = pivot(group, 'drake-body');
  carve(body, drakeCoat, [[0, 0.48, -0.43], [0, 0.59, -0.13], [0, 0.66, 0.20], [0, 0.86, 0.34], [0, 1.04, 0.43]],
    [[0, 0.08], [0.27, 0.267], [0.57, 0.256], [1, 0.108]], 10, 10, 0.87);
  carve(body, creamPaint, [[0, 0.40, -0.25], [0, 0.49, 0.14], [0, 0.75, 0.44], [0, 0.98, 0.52]],
    [[0, 0.07], [0.44, 0.166], [0.68, 0.138], [1, 0.059]], 8, 8, 1.08, 0.58);
  for (let i = 0; i < 4; i++) {
    const z = 0.17 - i * 0.139;
    const y = 0.92 - i * 0.039;
    carve(body, bluePaint, [[0, y - 0.048, z + 0.073], [0, y + 0.071, z], [0, y + 0.101, z - 0.119]],
      [[0, 0.044 - i * 0.004], [0.45, 0.045 - i * 0.004], [1, 0.003]], 4, 5, 0.45);
  }

  const head = pivot(body, 'drake-head', [0, 0.99, 0.39]);
  carve(head, drakePaint, [[0, 0.068, -0.14], [0, 0.085, 0.036], [0, 0.032, 0.23], [0, -0.008, 0.38]],
    [[0, 0.112], [0.34, 0.209], [0.67, 0.153], [1, 0.080]], 9, 10, 1.11, 0.83);
  carve(head, creamPaint, [[0, -0.055, 0.022], [0, -0.087, 0.194], [0, -0.071, 0.383]],
    [[0, 0.09], [0.54, 0.130], [1, 0.07]], 7, 8, 1.08, 0.38);
  for (const side of sides) {
    carve(head, creamPaint, [[side * 0.13, 0.196, -0.065], [side * 0.185, 0.292, -0.133], [side * 0.176, 0.432, -0.238]],
      [[0, 0.066], [0.4, 0.049], [1, 0.004]], 7, 7);
    carve(head, tealPaint, [[side * 0.16, 0.095, -0.062], [side * 0.257, 0.148, -0.143], [side * 0.306, 0.16, -0.234]],
      [[0, 0.059], [0.43, 0.07], [1, 0.004]], 5, 6, 0.58, 0.94);
    round(head, drakePaint, [side * 0.145, 0.103, 0.238], [0.090, 0.064, 0.036]);
    eye(head, drakeEye, side, [side * 0.147, 0.103, 0.271], 0.077, 0.056);
    carve(head, drakePaint, [[side * 0.077, 0.142, 0.256], [side * 0.151, 0.172, 0.218], [side * 0.210, 0.145, 0.167]],
      [[0, 0.009], [0.49, 0.031], [1, 0.002]], 5, 6);
    round(head, navyPaint, [side * 0.071, 0.021, 0.378], [0.027, 0.013, 0.012]);
  }
  const throat = enamel(0xffb868);
  const spark = part(head, new THREE.OctahedronGeometry(0.057), throat, [0, -0.120, 0.28]);
  spark.scale.set(1, 0.52, 0.71);
  const wings = sides.map((side) => drakeWing(body, side));
  const tail = pivot(body, 'drake-tail', [0, 0.49, -0.37]);
  carve(tail, drakeCoat, [[0, 0, 0], [-0.038, -0.052, -0.31], [-0.19, -0.032, -0.59], [-0.43, 0.085, -0.80]],
    [[0, 0.131], [0.33, 0.099], [0.7, 0.055], [1, 0.011]], 10, 8);
  carve(tail, tealPaint, [[-0.295, 0.021, -0.69], [-0.407, 0.09, -0.79], [-0.526, 0.18, -0.86]],
    [[0, 0.041], [0.48, 0.101], [1, 0.005]], 6, 7, 0.82, 0.43);
  mergeStaticMeshes(body, [head, ...wings, tail], matte);
  mergeStaticMeshes(head, [], matte);
  mergeStaticMeshes(tail, [], matte);
  const claws = sides.map((side) => leg(group, [side * 0.173, 0.55, -0.04], [0.31, 0.28], 0.116,
    drakePaint, creamPaint, [0.095, 0.063, 0.152], -1));

  let pace = 0;
  let clock = 0;
  let gait = 0;
  let threat = 0;
  const update: MinionModelBundle['update'] = (dt, state) => {
    const step = advance(dt);
    const stagger = state === 'STAGGERED';
    pace = (pace + step * (state === 'CHASE' ? 12 : 7)) % tau;
    clock = (clock + step * 3) % tau;
    gait = approach(gait, state === 'CHASE' ? 1 : state === 'IDLE_PATROL' ? 0.50 : 0, 10, step);
    threat = approach(threat, state === 'ATTACK_WINDUP' ? 1 : 0, 12, step);
    body.position.y = Math.sin(clock) * 0.026 - threat * 0.105;
    head.rotation.x = approach(head.rotation.x, stagger ? -0.32 : -threat * 0.24, 12, step);
    head.rotation.y = Math.sin(clock) * 0.13 * (1 - gait);
    throat.emissiveIntensity = 0.20 + threat * 1.05;
    tail.rotation.y = Math.sin(clock + 0.5) * (0.22 + gait * 0.19);
    for (const [i, side] of sides.entries()) {
      const stride = Math.sin(pace) * side;
      claws[i](stride * 0.175 * gait, Math.max(0, stride) * 0.13 * gait, body.position.y);
      wings[i].rotation.set(-0.40 - threat * 0.40, side * (0.69 - threat * 0.49),
        side * (-0.12 + Math.sin(clock + 0.27 * i) * (0.16 + gait * 0.18) + threat * 0.20));
    }
  };
  update(0);
  return { group, update };
}

export function createOreNodeModel(): HarvestableNodeModelBundle {
  const group = new THREE.Group();
  group.name = 'ore_node_model';
  const slate = paint(0x567584);
  const outcrop = turn(group, slate, [[0, 0], [0.54, 0], [0.63, 0.09], [0.56, 0.29], [0.34, 0.39], [0, 0.42]], 7);
  outcrop.scale.z = 0.82;
  outcrop.rotation.y = 0.32;
  const rubble = [
    [-0.37, 0.17, 0.14, 0.29, 0.17, 0.24], [0.39, 0.150, -0.01, 0.25, 0.16, 0.25],
    [0.23, 0.122, 0.33, 0.22, 0.13, 0.19], [-0.12, 0.15, -0.33, 0.23, 0.16, 0.21],
  ] as const;
  for (const [x, y, z, sx, sy, sz] of rubble) {
    const rock = part(group, new THREE.DodecahedronGeometry(1), paint(x < 0 ? 0x809895 : 0x9ea795), [x, y, z]);
    rock.scale.set(sx, sy, sz);
    rock.rotation.y = x * 4;
  }

  const cluster = pivot(group, 'harvestable-crystals');
  const crystal = enamel(0x44bdc7, 0.24);
  crystal.flatShading = true;
  const ice = enamel(0xa9f2df, 0.24);
  ice.flatShading = true;
  const prisms = [
    [0.035, 0.22, 0, 0.161, 0.79, -0.12, -0.13], [-0.21, 0.22, 0.01, 0.129, 0.63, 0.21, 0.39],
    [0.19, 0.215, -0.14, 0.113, 0.60, -0.27, -0.50], [0.18, 0.17, 0.19, 0.102, 0.46, 0.44, -0.31],
    [-0.016, 0.19, -0.23, 0.095, 0.53, -0.50, 0.16],
  ] as const;
  for (const [x, y, z, radius, height, pitch, roll] of prisms) {
    const gem = pivot(cluster, 'mithril-prism', [x, y, z]);
    gem.rotation.set(pitch, x * 2, roll);
    turn(gem, crystal, [[0, 0], [radius * 0.77, 0.01], [radius, height * 0.21], [radius * 0.92, height * 0.77]], 6);
    turn(gem, ice, [[radius * 0.92, height * 0.77], [0, height]], 6);
    carve(gem, creamPaint, [[radius * 0.44, height * 0.27, radius * 0.78], [radius * 0.47, height * 0.47, radius * 0.81], [radius * 0.46, height * 0.69, radius * 0.80]],
      [[0, 0.003], [0.4, 0.010], [1, 0.003]], 4, 4, 1, 0.40);
  }
  mergeStaticMeshes(group, [cluster], matte);
  mergeStaticMeshes(cluster, [], matte);

  let phase = 0;
  return {
    group,
    setHarvested: (harvested) => { cluster.visible = !harvested; },
    update: (dt) => {
      if (!cluster.visible) return;
      phase = (phase + advance(dt) * 2.8) % tau;
      crystal.emissiveIntensity = 0.20 + Math.sin(phase) * 0.125;
      ice.emissiveIntensity = 0.26 + Math.sin(phase) * 0.13;
    },
  };
}

export function createFloraNodeModel(): HarvestableNodeModelBundle {
  const group = new THREE.Group();
  group.name = 'flora_node_model';
  const spring = paint(0x399a70);
  const leafVein = paint(0x8ec784);
  turn(group, paint(0x668051), [[0, 0], [0.28, 0], [0.31, 0.027], [0.22, 0.071], [0, 0.09]], 8);
  for (let i = 0; i < 6; i++) {
    const axis = i * tau / 6;
    const reach = i % 2 === 0 ? 0.53 : 0.41;
    const along = (t: number, y: number): Point => [Math.cos(axis) * t * reach, y, Math.sin(axis) * t * reach];
    carve(group, i % 2 === 0 ? tealPaint : spring, [along(0, 0.051), along(0.55, 0.162), along(1, 0.064)],
      [[0, 0.017], [0.52, 0.10], [1, 0.003]], 6, 6, 1, 0.25);
    carve(group, leafVein, [along(0.2, 0.116), along(0.53, 0.178), along(0.89, 0.108)],
      [[0, 0.002], [0.45, 0.008], [1, 0.002]], 5, 4);
  }

  const flowers = pivot(group, 'harvestable-moonbells');
  const petals = new THREE.MeshStandardMaterial({ color: 0xffedc2, roughness: 0.77, side: THREE.DoubleSide });
  const stamen = enamel(amber, 0.30);
  for (const [i, [angle, height, distance]] of [[0.54, 0.95, 0.24], [2.54, 0.73, 0.32], [4.80, 0.77, 0.34]].entries()) {
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    carve(flowers, spring, [[0, 0.02, 0], [x * 0.13, height * 0.54, z * 0.13], [x * 0.62, height, z * 0.62], [x, height - 0.04, z]],
      [[0, 0.025], [0.53, 0.023], [1, 0.014]], 8, 6);
    const blossom = pivot(flowers, 'moonbell-blossom', [x, height - 0.039, z]);
    blossom.rotation.set(-0.18 + z, 0.12 * i, 0.20 - x);
    const bellProfile = [[0.139, -0.235], [0.121, -0.205], [0.094, -0.146], [0.09, -0.075], [0.045, -0.02], [0.014, 0]] as const;
    const bell = turn(blossom, petals, bellProfile, 15);
    const bellVertices = bell.geometry.getAttribute('position');
    for (let j = 0; j < bellVertices.count; j++) {
      if (bellVertices.getY(j) > -0.14) continue;
      const theta = Math.atan2(bellVertices.getX(j), bellVertices.getZ(j));
      bellVertices.setY(j, bellVertices.getY(j) + Math.cos(theta * 5) * 0.03);
    }
    bell.geometry.computeVertexNormals();
    turn(blossom, tealPaint, [[0.091, -0.075], [0.068, -0.025], [0.023, 0.012]], 9);
    round(blossom, stamen, [0, -0.215, 0], [0.047, 0.058, 0.047]);
  }
  mergeStaticMeshes(group, [flowers], matte);
  mergeStaticMeshes(flowers, [], matte);

  let phase = 0;
  return {
    group,
    setHarvested: (harvested) => { flowers.visible = !harvested; },
    update: (dt) => {
      if (!flowers.visible) return;
      phase = (phase + advance(dt) * 2) % tau;
      flowers.rotation.set(Math.cos(phase) * 0.055, 0, Math.sin(phase) * 0.065);
      stamen.emissiveIntensity = 0.32 + Math.sin(phase) * 0.18;
    },
  };
}

type Destination = 'ruins' | 'haven' | 'glade' | 'peak';

function trailBadge(destination: Destination): THREE.MeshStandardMaterial {
  const background = hexRgb(destination === 'peak' ? 0x31668e : destination === 'glade' ? 0x266e67 : ink);
  const bright = hexRgb(destination === 'ruins' ? amber : ivory);
  const canvas = new PixelCanvas(32, 32, background);
  if (destination === 'glade') {
    canvas.ellipse(15, 15, 9, 10, bright);
    canvas.ellipse(19, 18, 7.8, 8.6, background);
  } else if (destination === 'peak') {
    canvas.line(5, 9, 16, 24, 2.7, bright);
    canvas.line(16, 24, 27, 9, 2.7, bright);
    canvas.line(12, 18, 20, 18, 2, bright);
  } else if (destination === 'ruins') {
    canvas.ellipse(16, 16, 5.7, 5.7, bright);
    for (let i = 0; i < 8; i++) {
      const a = i * tau / 8;
      canvas.line(16 + Math.cos(a) * 8, 16 + Math.sin(a) * 8, 16 + Math.cos(a) * 12, 16 + Math.sin(a) * 12, 1.85, bright);
    }
  } else {
    canvas.line(7, 14, 16, 22, 2.7, bright);
    canvas.line(16, 22, 25, 14, 2.7, bright);
    canvas.line(10, 15, 10, 8, 2.5, bright);
    canvas.line(22, 15, 22, 8, 2.5, bright);
    canvas.line(10, 8, 22, 8, 2.5, bright);
  }
  return new THREE.MeshStandardMaterial({ map: canvas.toTexture(), roughness: 0.78 });
}

export function createTrailheadSignpost(label?: string): THREE.Group {
  const group = new THREE.Group();
  group.name = 'trailhead_signpost';
  const limestone = paint(0xd8c6a2);
  const wood = glazedCoat(0x8b593c, 0xd3995b, true);
  turn(group, limestone, [[0, 0], [0.47, 0], [0.53, 0.10], [0.48, 0.24], [0.31, 0.33], [0, 0.33]], 8);
  turn(group, tealPaint, [[0.222, 0.26], [0.224, 0.37], [0.17, 0.415]], 8);
  carve(group, wood, [[0, 0.18, 0], [-0.014, 1.05, 0.018], [0, 2.15, 0]],
    [[0, 0.169], [0.4, 0.103], [0.91, 0.105], [1, 0.09]], 7, 6, 1, 1, [0, 0, 1]);
  turn(group, giltPaint, [[0.148, 2.07], [0.15, 2.14], [0.106, 2.185], [0, 2.26]], 8);
  const finial = part(group, new THREE.OctahedronGeometry(0.108), tealPaint, [0, 2.285, 0]);
  finial.scale.y = 1.24;
  const routes: readonly (readonly [Destination, number, number])[] = label?.includes('Whispering Glade')
    ? [['glade', Math.PI / 4, 1.78], ['peak', -Math.PI / 4, 1.41]]
    : [['ruins', 0, 1.78], ['haven', Math.PI, 1.41]];
  for (const [destination, bearing, height] of routes) {
    const finger = pivot(group, `toward-${destination}`, [0, height, 0]);
    finger.rotation.y = bearing - Math.PI / 2;
    const arrowOutline = [[-0.22, -0.13], [-0.18, 0.13], [0.64, 0.13], [0.64, 0.20], [0.99, 0],
      [0.64, -0.20], [0.64, -0.13]] as const;
    const back = plate(finger, giltPaint, arrowOutline, 0.145);
    back.position.z = -0.073;
    const painted = [[-0.15, -0.096], [-0.125, 0.093], [0.674, 0.093], [0.674, 0.138],
      [0.91, 0], [0.674, -0.138], [0.674, -0.097]] as const;
    const face = plate(finger, destination === 'glade' || destination === 'haven' ? tealPaint : bluePaint, painted, 0.158);
    face.position.z = -0.079;
    const material = trailBadge(destination);
    for (const side of sides) {
      const badge = part(finger, new THREE.CircleGeometry(0.084, 14), material, [0.37, 0, side * 0.081]);
      badge.rotation.y = side === 1 ? 0 : Math.PI;
      round(finger, creamPaint, [0.062, 0, side * 0.080], [0.025, 0.025, 0.017]);
    }
  }
  mergeStaticMeshes(group, [], matte);
  return group;
}

export function createBossRelicModel(id: BossId): THREE.Group {
  const group = new THREE.Group();
  group.name = `${id}_relic_model`;
  group.visible = false;
  const glaze = id === 'witch' ? tealPaint : id === 'lich' ? bluePaint : paint(0xac5b4a);
  const light = enamel(id === 'witch' ? 0xa6f1cb : id === 'lich' ? amber : 0xffb275, 0.37);
  turn(group, creamPaint, [[0, 0], [0.74, 0], [0.79, 0.10], [0.715, 0.21], [0.52, 0.235],
    [0.44, 0.44], [0.47, 0.61], [0.57, 0.72], [0.57, 0.81], [0, 0.81]], 10);
  turn(group, glaze, [[0.68, 0.195], [0.68, 0.255], [0.47, 0.37], [0.44, 0.44],
    [0.474, 0.60], [0.582, 0.69], [0.582, 0.741]], 10);
  turn(group, giltPaint, [[0.73, 0.091], [0.785, 0.091], [0.754, 0.152], [0.72, 0.165]], 10);
  turn(group, giltPaint, [[0.55, 0.727], [0.615, 0.742], [0.607, 0.788], [0.558, 0.811]], 10);
  turn(group, glaze, [[0, 0.81], [0.325, 0.81], [0.30, 0.87], [0, 0.87]], 10);
  for (let i = 0; i < 5; i++) {
    const a = i * tau / 5;
    const stud = part(group, new THREE.OctahedronGeometry(0.085), giltPaint,
      [Math.sin(a) * 0.468, 0.51, Math.cos(a) * 0.468]);
    stud.rotation.y = a;
    stud.scale.set(0.64, 1, 0.44);
  }

  if (id === 'witch') {
    const arc = Array.from({ length: 10 }, (_, i): Point => {
      const a = (53 + i * 27) * Math.PI / 180;
      return [Math.cos(a) * 0.426, Math.sin(a) * 0.414 + 1.258, 0];
    });
    carve(group, giltPaint, arc, [[0, 0.007], [0.25, 0.10], [0.53, 0.123], [0.76, 0.094], [1, 0.008]], 15, 9, 0.78, 1.03, [0, 0, 1]);
    const jewel = part(group, new THREE.OctahedronGeometry(0.19), light, [-0.045, 1.098, 0.02]);
    jewel.scale.set(0.82, 1.40, 0.74);
  } else if (id === 'lich') {
    const solar = pivot(group, 'sun-seal', [0, 1.255, 0]);
    const halo = part(solar, new THREE.TorusGeometry(0.326, 0.062, 6, 20), giltPaint);
    halo.rotation.z = Math.PI * 0.035;
    for (let i = 0; i < 8; i++) {
      const a = i * tau / 8;
      const ray = part(solar, new THREE.OctahedronGeometry(0.098), giltPaint, [Math.sin(a) * 0.337, Math.cos(a) * 0.337, 0]);
      ray.rotation.z = -a;
      ray.scale.set(0.59, 1.37, 0.58);
    }
    const seal = part(solar, new THREE.IcosahedronGeometry(0.25), light);
    seal.scale.z = 0.63;
  } else {
    const scale = pivot(group, 'ember-scale', [0, 0.83, -0.07]);
    const outline = [[0, 0.0], [-0.39, 0.44], [-0.27, 0.715], [0, 0.875], [0.27, 0.715], [0.39, 0.44]] as const;
    plate(scale, giltPaint, outline, 0.14);
    const core = part(scale, new THREE.OctahedronGeometry(0.32), light, [0, 0.45, 0.08]);
    core.scale.set(1.05, 1.16, 0.76);
    for (const side of sides) {
      carve(scale, glaze, [[0, 0.06, 0.085], [side * 0.33, 0.40, 0.092], [side * 0.209, 0.704, 0.08], [0, 0.827, 0.084]],
        [[0, 0.027], [0.5, 0.051], [1, 0.022]], 9, 6, 0.85, 1, [0, 0, 1]);
    }
  }
  mergeStaticMeshes(group, [], matte);
  return group;
}
