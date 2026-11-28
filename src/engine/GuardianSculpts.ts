import * as THREE from 'three';
import type { BossPhase } from '../bosses/bossAI';
import type { BossBuild } from './BossModels';
import {
  alignSegmentDown,
  approach,
  computeSafeNormals,
  hexRgb,
  lerpKeys,
  mergeStaticMeshes,
  PixelCanvas,
  solveTwoBoneArm,
  sweepGeometry,
  v3,
  type SweepOptions,
} from './SculptKit';

type Point = readonly [number, number, number];
type RadiusProfile = readonly (readonly [number, number])[];

// Opaque painted pieces share a material so the static surfaces of each moving part can be baked.
const paintedWood = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.84,
  side: THREE.DoubleSide,
});

function joint(parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}

function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, position?: Point): THREE.Mesh {
  const part = new THREE.Mesh(geometry, material);
  if (position) part.position.set(...position);
  part.castShadow = material === paintedWood || !!(material as THREE.MeshStandardMaterial).map;
  parent.add(part);
  return part;
}

function painted(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: number, position?: Point): THREE.Mesh {
  const { r, g, b } = new THREE.Color(color);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return mesh(parent, geometry, paintedWood, position);
}

function sweep(
  points: readonly Point[],
  profile: RadiusProfile,
  segments: number,
  options?: Omit<SweepOptions, 'radius'>,
): THREE.BufferGeometry {
  return sweepGeometry(points.map(([x, y, z]) => v3(x, y, z)), segments, {
    radial: 8,
    capStart: true,
    capEnd: true,
    radius: (s) => lerpKeys(profile, s),
    ...options,
  });
}

function glint(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, roughness: 0.58 });
}

function plaque(silhouette: readonly (readonly [number, number])[], depth: number, bevel = 0.028): THREE.ExtrudeGeometry {
  const [first, ...contour] = silhouette;
  const shape = new THREE.Shape().moveTo(...first);
  for (const point of contour) shape.lineTo(...point);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
  }).translate(0, 0, -depth / 2);
}

function star(radius: number, points = 4): THREE.ExtrudeGeometry {
  const outline: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = Math.PI / 2 + i * Math.PI / points;
    const length = radius * (i % 2 === 0 ? 1 : 0.42);
    outline.push([Math.cos(angle) * length, Math.sin(angle) * length]);
  }
  return plaque(outline, radius * 0.2, radius * 0.07);
}

function cloth(materialColor: number, trimColor: number, symbolColor: number): THREE.MeshStandardMaterial {
  const base = hexRgb(materialColor);
  const trim = hexRgb(trimColor);
  const symbol = hexRgb(symbolColor);
  const texture = new PixelCanvas(192, 256).shade((u, v) => {
    if ((u > 0.023 && u < 0.043) || (u > 0.085 && u < 0.113)) return trim;
    const panel = Math.floor(v * 12) % 3;
    const tone = (panel === 0 ? 0.84 : panel === 1 ? 0.96 : 1.05) + Math.floor(u * 4) * 0.018;
    return [base[0] * tone, base[1] * tone, base[2] * tone];
  });
  for (let i = 0; i < 8; i++) {
    const y = i * 32 + 16;
    texture.line(25, y, 33, y + 5, 2.5, symbol);
    texture.line(33, y + 5, 45, y, 2.5, symbol);
    texture.line(45, y, 33, y - 5, 2.5, symbol);
    texture.line(33, y - 5, 25, y, 2.5, symbol);
    texture.ellipse(33, y, 2, 2, trim);
  }
  return new THREE.MeshStandardMaterial({ map: texture.toTexture(), roughness: 0.93, flatShading: true });
}

function facePatch(
  parent: THREE.Object3D,
  material: THREE.MeshStandardMaterial,
  position: Point,
  width: number,
  height: number,
  curveDepth: number,
): THREE.Mesh {
  const geometry = new THREE.CircleGeometry(1, 14);
  const positionAttr = geometry.attributes.position;
  for (let i = 0; i < positionAttr.count; i++) {
    const x = positionAttr.getX(i);
    const y = positionAttr.getY(i);
    positionAttr.setXYZ(i, x * width, y * height, i === 0 ? curveDepth : 0);
  }
  computeSafeNormals(geometry);
  const face = mesh(parent, geometry, material, position);
  face.castShadow = false;
  return face;
}

function enamel(canvas: PixelCanvas): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: canvas.toTexture(), roughness: 0.88 });
}

const poses: Record<BossPhase, { reach: number; tilt: number; heat: number; open: number }> = {
  IDLE_GUARD: { reach: 0, tilt: 0, heat: 0.25, open: 0.05 },
  CHANNEL_WAVE: { reach: 0.57, tilt: 0.03, heat: 0.7, open: 0.21 },
  PHASE_WARD: { reach: 0.35, tilt: 0.04, heat: 0.55, open: 0.12 },
  TELEGRAPH: { reach: 1, tilt: -0.15, heat: 1.2, open: 0.67 },
  ASYMPTOTE_SURGE: { reach: 0.76, tilt: 0.11, heat: 1.65, open: 0.79 },
  STAGGERED: { reach: -0.3, tilt: 0.3, heat: 0.1, open: 0.28 },
  DEFEATED: { reach: -0.5, tilt: 0.38, heat: 0, open: 0.27 },
};

function createArm(
  parent: THREE.Group,
  shoulder: THREE.Vector3,
  lengths: readonly [number, number],
  sleeve: number,
  cuff: number,
  glove: number,
  wideSleeve: boolean,
) {
  const [upperLength, lowerLength] = lengths;
  const upper = joint(parent);
  const lower = joint(parent);
  const hand = joint(parent);
  painted(upper, sweep([[0, 0.1, 0], [0, -upperLength, 0]], [
    [0, 0.13], [0.28, wideSleeve ? 0.27 : 0.22], [1, 0.15],
  ], 4, { up: v3(0, 0, 1) }), sleeve);
  painted(lower, sweep([[0, 0.08, 0], [0, -lowerLength, 0]], [
    [0, 0.15], [0.68, 0.14], [1, wideSleeve ? 0.235 : 0.21],
  ], 4, { up: v3(0, 0, 1) }), sleeve);
  painted(lower, sweep([[0, -lowerLength + 0.08, 0], [0, -lowerLength - 0.018, 0]], [
    [0, wideSleeve ? 0.2 : 0.175], [1, wideSleeve ? 0.239 : 0.21],
  ], 1, { up: v3(0, 0, 1) }), cuff);
  painted(hand, sweep([[0, 0.08, 0], [0.02, -0.15, 0.045]], [
    [0, 0.095], [0.6, 0.133], [1, 0.07],
  ], 3, { up: v3(0, 0, 1) }), glove);
  mergeStaticMeshes(lower);

  const elbow = v3(0, 0, 0);
  const end = v3(0, 0, 0);
  const pole = v3(Math.sign(shoulder.x), -0.45, -0.38);
  return {
    hand,
    pose(target: THREE.Vector3) {
      solveTwoBoneArm(shoulder, target, upperLength, lowerLength, pole, elbow, end);
      alignSegmentDown(upper, shoulder, elbow);
      alignSegmentDown(lower, elbow, end);
      hand.position.copy(end);
    },
  };
}

function orbit(parent: THREE.Group, count: number, sculpt: (orb: THREE.Group, i: number) => void): THREE.Group[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = i * Math.PI * 2 / count;
    const orb = joint(parent, Math.cos(angle) * 2.15, 2.25, Math.sin(angle) * 2.15);
    sculpt(orb, i);
    mergeStaticMeshes(orb);
    return orb;
  });
}

function crescent(radius: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(radius * 0.27, radius * 0.94);
  shape.quadraticCurveTo(-radius * 0.91, radius * 1.06, -radius * 0.96, 0);
  shape.quadraticCurveTo(-radius * 0.94, -radius * 1.08, radius * 0.44, -radius * 0.83);
  shape.quadraticCurveTo(-radius * 0.32, -radius * 0.42, -radius * 0.37, 0.05 * radius);
  shape.quadraticCurveTo(-radius * 0.48, radius * 0.54, radius * 0.27, radius * 0.94);
  const depth = radius * 0.24;
  return new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, bevelEnabled: true, bevelSize: radius * 0.05,
    bevelThickness: radius * 0.05, bevelSegments: 1, curveSegments: 3,
  }).translate(0, 0, -depth / 2);
}

function witchFace(): PixelCanvas {
  const face = new PixelCanvas(128, 128, hexRgb(0xe6a977));
  const ink = hexRgb(0x342638);
  for (const side of [-1, 1]) {
    const x = 64 + side * 27;
    face.ellipse(x + side * 5, 49, 13, 7, hexRgb(0xd27d79), 0.75);
    face.line(x - 10, 82 - side * 3, x + 10, 84 + side * 3, 4, ink);
    face.ellipse(x, 69, 11, 12, ink);
    face.ellipse(x, 70, 9, 9.5, hexRgb(0xfff3d9));
    face.ellipse(x + 2, 70, 5, 8, hexRgb(0x28526b));
    face.ellipse(x + 3, 70, 3, 6, ink);
    face.ellipse(x + 4, 75, 2, 2.5, hexRgb(0xffffff));
    for (let i = 0; i < 3; i++) face.ellipse(x + side * (3 + i * 4), 53 - i * 2, 1.2, 1.2, ink, 0.65);
  }
  face.curve((t) => [51 + 26 * t, 39 - Math.sin(t * Math.PI) * 4 + t * 3], 7, 3.6, ink);
  return face;
}

export function buildWitch(body: THREE.Group): BossBuild {
  const navy = 0x244276;
  const cobalt = 0x406ca7;
  const plum = 0x633e72;
  const seam = 0xa05888;
  const night = 0x273052;
  const gold = 0xffce79;
  const paleGold = 0xffe5ae;
  const skin = 0xe6a977;
  const hair = 0xe7dcde;
  const magic = glint(0x8ce2f0);

  // The weighted hem and layered cape give the figure a wide paper-cut silhouette.
  mesh(body, sweep([[0, 0, 0], [0, 0.39, 0], [0, 1.28, -0.06], [0, 2.49, 0]], [
    [0, 1.03], [0.14, 1.12], [0.52, 0.78], [1, 0.39],
  ], 9, {
    radial: 12, up: v3(0, 0, 1), scaleY: () => 0.62,
    lift: (t, a) => Math.sin(a * 3) * Math.sin(t * Math.PI) * 0.08,
  }), cloth(cobalt, gold, 0xc9e3f9));
  const torso = joint(body, 0, 2.43);
  const tailoring = joint(torso);
  painted(tailoring, sweep([[0, -0.2, 0], [0, 0.42, 0.018], [0, 0.85, 0]], [
    [0, 0.41], [0.66, 0.68], [1, 0.28],
  ], 7, { up: v3(0, 0, 1), scaleY: () => 0.57 }), navy);
  painted(tailoring, sweep([[0, 0.56, -0.02], [0, 0.84, -0.035]], [
    [0, 0.65], [0.52, 0.52], [1, 0.24],
  ], 3, { radial: 10, up: v3(0, 0, 1), scaleY: () => 0.66 }), plum);
  painted(tailoring, plaque([[0, -0.43], [-0.29, 0.12], [0, 0.29], [0.29, 0.12]], 0.12), seam, [0, 0.43, 0.26]);
  painted(tailoring, star(0.21), gold, [0, 0.57, 0.36]);
  mergeStaticMeshes(tailoring);
  const coreMesh = mesh(torso, new THREE.OctahedronGeometry(0.085), magic, [0, 0.57, 0.43]);

  const head = joint(torso, 0, 1.16, 0.035);
  head.name = 'witch_head';
  painted(head, sweep([[0, -0.55, 0], [0, -0.23, 0], [0, 0.22, -0.07], [0, 0.43, -0.08]], [
    [0, 0.2], [0.32, 0.5], [0.65, 0.59], [1, 0.32],
  ], 7, { radial: 10, up: v3(0, 0, 1), scaleY: () => 0.77 }), hair);
  painted(head, sweep([[0, -0.34, 0.15], [0, 0.05, 0.13], [0, 0.31, 0.12]], [
    [0, 0.18], [0.5, 0.46], [1, 0.34],
  ], 6, { radial: 10, up: v3(0, 0, 1), scaleY: () => 0.57 }), skin);
  facePatch(head, enamel(witchFace()), [0, -0.035, 0.326], 0.425, 0.332, 0.084);
  painted(head, sweep([[0, 0.046, 0.379], [0.025, -0.045, 0.498], [0.015, -0.092, 0.452]], [
    [0, 0.055], [0.58, 0.105], [1, 0.035],
  ], 4, { radial: 7 }), skin);
  for (const side of [-1, 1]) {
    painted(head, sweep([[side * 0.38, 0.18, 0.25], [side * 0.52, -0.15, 0.17], [side * 0.54, -0.48, 0.17], [side * 0.39, -0.6, 0.28]], [
      [0, 0.17], [0.45, 0.15], [0.72, 0.105], [1, 0.02],
    ], 6, { radial: 6, up: v3(0, 0, 1), scaleY: () => 0.68 }), side === 1 ? hair : 0xc1b5ca);
    painted(head, new THREE.OctahedronGeometry(0.08), gold, [side * 0.5, -0.33, 0.28]);
  }

  const hat = joint(head, -0.017, 0.315, -0.04);
  hat.rotation.z = -0.11;
  painted(hat, sweep([[0, -0.075, 0], [0, 0.01, 0], [0, 0.1, 0]], [
    [0, 0.85], [0.5, 0.92], [1, 0.5],
  ], 4, { radial: 12, up: v3(0, 0, 1), scaleY: () => 0.84, lift: (_, a) => Math.sin(a - 0.45) * 0.08 + 0.045 * Math.cos(a * 2) }), night);
  painted(hat, sweep([[0, 0.055, 0], [0.015, 0.36, -0.03], [0.2, 0.75, -0.055], [0.49, 0.92, -0.105], [0.69, 0.91, -0.13]], [
    [0, 0.54], [0.29, 0.41], [0.62, 0.25], [0.83, 0.13], [1, 0.022],
  ], 9, { radial: 10, up: v3(0, 0, 1), scaleY: () => 0.82 }), cobalt);
  painted(hat, sweep([[0, 0.09, 0], [0, 0.21, -0.017]], [
    [0, 0.545], [1, 0.505],
  ], 2, { radial: 10, up: v3(0, 0, 1), scaleY: () => 0.84 }), plum);
  painted(hat, star(0.145), paleGold, [0.02, 0.18, 0.448]);
  mergeStaticMeshes(head);

  const veilRibbons = [-1, 1].map((side) => {
    const ribbon = joint(torso, side * 0.39, 0.62, -0.25);
    painted(ribbon, sweep([[0, 0.1, 0], [side * 0.34, -0.44, -0.34], [side * 0.54, -1.1, -0.45], [side * 0.49, -1.75, -0.43]], [
      [0, 0.145], [0.35, 0.26], [0.72, 0.24], [1, 0.045],
    ], 7, { radial: 6, up: v3(0, 0, 1), scaleY: () => 0.16 }), side === 1 ? plum : seam);
    return ribbon;
  });
  const cast = createArm(torso, v3(-0.51, 0.65, 0.06), [0.66, 0.62], plum, gold, skin, true);
  const carry = createArm(torso, v3(0.51, 0.65, 0.06), [0.66, 0.62], plum, gold, skin, true);
  cast.hand.name = 'witch_casting_hand';
  const spell = mesh(cast.hand, star(0.23), magic, [0, 0.18, 0.18]);

  const wand = joint(carry.hand, 0.06, 0, 0.09);
  painted(wand, sweep([[0, -0.66, 0], [0, 0.21, 0], [0.05, 0.76, 0.05], [0.08, 1.1, 0.035]], [
    [0, 0.047], [0.38, 0.07], [0.83, 0.059], [1, 0.088],
  ], 6, { radial: 6 }), 0xac6e56);
  painted(wand, crescent(0.38), gold, [0.15, 1.33, 0.045]);
  painted(wand, plaque([[-0.07, 0.16], [-0.1, -0.12], [0.09, -0.12], [0.09, 0.16]], 0.12), plum);
  mergeStaticMeshes(wand);
  const lantern = mesh(wand, star(0.17), magic, [0.18, 1.34, 0.07]);

  const orbitParts = orbit(body, 3, (orb, i) => {
    painted(orb, star(0.27), i === 1 ? paleGold : gold);
    painted(orb, new THREE.OctahedronGeometry(0.15), 0x85dbea, [0, 0, 0.085]);
    painted(orb, crescent(0.23), plum, [0.12, -0.1, -0.08]);
  });

  const target = v3(0, 0, 0);
  let reach = 0;
  let tilt = 0;
  let heat = poses.IDLE_GUARD.heat;
  return {
    coreMesh, orbitParts, veilRibbons,
    animate(dt, { phase, time, slope }) {
      const pose = poses[phase];
      reach = approach(reach, pose.reach, 8, dt);
      tilt = approach(tilt, pose.tilt, 6, dt);
      heat = approach(heat, pose.heat, 5, dt);
      torso.rotation.x = tilt + Math.sin(time * 1.4) * 0.022;
      head.rotation.set(tilt * 0.55, Math.sin(time * 0.7) * 0.13, 0.035 * Math.sin(time));
      cast.pose(target.set(-1.02 + reach * 0.3, 0.04 + reach * 1.28 + Math.sin(time * 2.8) * 0.05, 0.54 + reach * 0.13));
      carry.pose(target.set(1.03 - reach * 0.13, -0.15 + reach * 0.63, 0.5));
      wand.rotation.z = -0.13 + reach * 0.18;
      veilRibbons.forEach((ribbon, i) => {
        ribbon.rotation.y = Math.sin(time * 2.5 + i) * 0.18;
        ribbon.rotation.z = Math.sin(time * 2.1 + i) * 0.1;
      });
      spell.scale.setScalar(0.34 + heat * 0.57);
      spell.rotation.y = time * 2;
      lantern.rotation.z = time * 0.9;
      magic.emissiveIntensity = 0.4 + heat * 1.17 + slope * 0.015;
    },
  };
}

function lichFace(): PixelCanvas {
  const bone = hexRgb(0xe9d8a1);
  const ink = hexRgb(0x233b47);
  const face = new PixelCanvas(128, 128, bone);
  for (const side of [-1, 1]) {
    const x = 64 + side * 26;
    face.line(x - 17, 92 + side * 3, x + 16, 92 - side * 3, 8, hexRgb(0xc2a773));
    face.ellipse(x, 76, 17, 14, ink);
    face.ellipse(x, 76, 9, 6, hexRgb(0x42bda2));
    face.ellipse(x, 77, 5, 3, hexRgb(0xc3fff0));
    face.line(x - side * 6, 50, x + side * 12, 58, 7, hexRgb(0xbe9871));
  }
  face.line(57, 53, 64, 62, 6, ink);
  face.line(64, 62, 71, 53, 6, ink);
  face.line(47, 32, 81, 32, 6, ink);
  for (let x = 49; x < 82; x += 8) face.line(x, 34, x, 43, 3, ink);
  return face;
}

function scarabEnamel(): PixelCanvas {
  const canvas = new PixelCanvas(128, 128, hexRgb(0x246b6a));
  const gold = hexRgb(0xf4c078);
  const jade = hexRgb(0x71d3ae);
  canvas.ellipse(64, 64, 48, 48, gold);
  canvas.ellipse(64, 64, 42, 42, hexRgb(0x318b7a));
  canvas.ellipse(64, 62, 12, 22, jade);
  canvas.ellipse(64, 83, 9, 9, gold);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      canvas.curve((t) => [64 + side * (14 + t * 24), 70 - 10 * i + Math.sin(t * 2) * 15], 8, 4, gold);
    }
  }
  return canvas;
}

export function buildLich(body: THREE.Group): BossBuild {
  const stone = 0x867b78;
  const sandstone = 0xd7b181;
  const dark = 0x283f4d;
  const turquoise = 0x328c87;
  const jade = 0x63b69f;
  const gold = 0xffc86f;
  const bone = 0xe9d8a1;
  const spirit = glint(0x59e5b4);
  const base = joint(body);
  painted(base, sweep([[0, 0, 0], [0, 0.32, 0], [0, 0.51, 0]], [
    [0, 1.05], [0.46, 1.11], [0.82, 1.11], [1, 0.92],
  ], 4, { up: v3(0, 0, 1), scaleY: () => 0.68 }), stone);
  painted(base, sweep([[0, 0.19, 0], [0, 0.28, 0]], [
    [0, 1.132], [1, 1.132],
  ], 1, { up: v3(0, 0, 1), scaleY: () => 0.69 }), sandstone);
  mesh(base, sweep([[0, 0.27, 0], [0, 0.7, 0], [0, 1.48, -0.055], [0, 2.18, -0.045]], [
    [0, 0.96], [0.28, 0.91], [0.63, 0.73], [1, 0.5],
  ], 7, { up: v3(0, 0, 1), scaleY: () => 0.63 }), cloth(0x37626d, gold, jade));
  painted(base, plaque([[-0.5, 0.04], [-0.48, 1.24], [-0.29, 1.48], [0.29, 1.48], [0.48, 1.24], [0.5, 0.04], [0, -0.13]], 0.13), sandstone, [0, 0.7, 0.53]);
  painted(base, plaque([[-0.31, 0.14], [-0.31, 1.11], [0, 1.35], [0.31, 1.11], [0.31, 0.14], [0, 0.03]], 0.09), dark, [0, 0.7, 0.617]);
  for (let i = 0; i < 3; i++) {
    painted(base, plaque([[0, -0.05], [-0.24, 0.09], [0, 0.023], [0.24, 0.09]], 0.028, 0.009), i === 1 ? jade : gold, [0, 0.97 + i * 0.26, 0.678]);
  }
  mergeStaticMeshes(base);

  // The broad collar, inset scarab and upright headdress carry the sarcophagus silhouette.
  const torso = joint(body, 0, 2.04);
  const cuirass = joint(torso);
  painted(cuirass, sweep([[0, -0.22, -0.04], [0, 0.48, -0.04], [0, 1.0, -0.035]], [
    [0, 0.52], [0.63, 0.86], [1, 0.61],
  ], 7, { up: v3(0, 0, 1), scaleY: () => 0.65 }), dark);
  painted(cuirass, plaque([[-0.98, 0.3], [-1.15, 0.79], [-0.71, 1.03], [-0.36, 0.93], [0.36, 0.93], [0.71, 1.03], [1.15, 0.79], [0.98, 0.3], [0, -0.11]], 0.3), sandstone, [0, 0.34, 0.31]);
  painted(cuirass, plaque([[-0.89, 0.41], [-0.98, 0.73], [-0.71, 0.89], [-0.34, 0.79], [0.34, 0.79], [0.71, 0.89], [0.98, 0.73], [0.89, 0.41], [0, 0.01]], 0.16), turquoise, [0, 0.34, 0.47]);
  for (const side of [-1, 1]) {
    const feathers = [
      [[-0.42, -0.12], [-0.53, -0.048], [0.43, 0.18], [0.48, 0.077]],
      [[-0.46, -0.2], [-0.54, -0.14], [0.33, 0.06], [0.37, -0.013]],
    ] as const;
    for (const feather of feathers) {
      const fillet = painted(cuirass, plaque(feather, 0.026, 0.01), gold, [side * 0.48, 0.86, 0.574]);
      fillet.rotation.y = side === -1 ? Math.PI : 0;
    }
  }
  facePatch(cuirass, enamel(scarabEnamel()), [0, 0.62, 0.594], 0.26, 0.255, 0.045);
  mergeStaticMeshes(cuirass);
  const coreMesh = mesh(torso, new THREE.OctahedronGeometry(0.096), spirit, [0, 0.36, 0.639]);

  const head = joint(torso, 0, 1.48, -0.065);
  head.name = 'lich_head';
  painted(head, plaque([
    [-0.71, -0.38], [-0.74, 0.56], [-0.64, 0.98], [-0.36, 0.79],
    [-0.19, 0.87], [0.19, 0.87], [0.36, 0.79], [0.64, 0.98],
    [0.74, 0.56], [0.71, -0.38], [0.47, -0.61], [-0.47, -0.61],
  ], 0.61, 0.057), sandstone);
  painted(head, plaque([[-0.65, -0.34], [-0.62, 0.55], [-0.41, 0.71], [0.41, 0.71],
    [0.62, 0.55], [0.65, -0.34], [0.5, -0.51], [-0.5, -0.51]], 0.28, 0.038), dark, [0, 0.01, 0.21]);
  for (const side of [-1, 1]) {
    const wing = painted(head, plaque([[-0.1, -0.4], [-0.17, 0.51], [0.07, 0.72], [0.17, 0.48], [0.16, -0.35]], 0.13), turquoise, [side * 0.52, 0, 0.39]);
    wing.rotation.y = side === 1 ? 0.02 : Math.PI;
    for (let i = 0; i < 3; i++) {
      const inlay = painted(head, plaque([[-0.075, -0.022], [-0.07, 0.022], [0.074, 0.026], [0.085, -0.019]], 0.022, 0.01), gold, [side * 0.54, -0.18 + i * 0.24, 0.479]);
      inlay.rotation.z = side * 0.08;
    }
  }
  painted(head, plaque([[-0.42, -0.17], [-0.45, 0.19], [-0.33, 0.43], [0.32, 0.43],
    [0.45, 0.19], [0.41, -0.17], [0.25, -0.24], [-0.25, -0.24]], 0.14, 0.035), bone, [0, 0, 0.42]);
  facePatch(head, enamel(lichFace()), [0, 0.095, 0.533], 0.409, 0.294, 0.022);
  painted(head, star(0.23), gold, [0, 0.64, 0.392]);
  mergeStaticMeshes(head);

  const jaw = joint(head, 0, -0.24, 0.36);
  painted(jaw, plaque([[-0.26, 0.06], [-0.27, -0.12], [-0.13, -0.23], [0.13, -0.23], [0.27, -0.12], [0.26, 0.06]], 0.17), bone, [0, 0, 0.09]);
  for (const x of [-0.145, -0.048, 0.048, 0.145]) {
    painted(jaw, plaque([[-0.013, -0.055], [-0.01, 0.072], [0.01, 0.073], [0.012, -0.04]], 0.024, 0), dark, [x, 0.005, 0.181]);
  }
  mergeStaticMeshes(jaw);

  const cast = createArm(torso, v3(-0.83, 0.92, 0.12), [0.75, 0.64], 0x4b7678, jade, bone, false);
  const carry = createArm(torso, v3(0.83, 0.92, 0.12), [0.75, 0.64], 0x4b7678, jade, bone, false);
  cast.hand.name = 'lich_casting_hand';
  const spell = mesh(cast.hand, new THREE.OctahedronGeometry(0.32), spirit, [0, 0.15, 0.18]);
  spell.castShadow = false;
  const scepter = joint(carry.hand, -0.027, -0.04, 0.12);
  painted(scepter, sweep([[0, -1.1, 0], [0, -0.27, 0], [0, 0.73, 0]], [
    [0, 0.052], [0.61, 0.082], [1, 0.096],
  ], 5, { radial: 6, up: v3(0, 0, 1) }), stone);
  painted(scepter, plaque([[0, -0.45], [-0.42, -0.05], [-0.34, 0.42], [-0.16, 0.28], [0, 0.49],
    [0.16, 0.28], [0.34, 0.42], [0.42, -0.05]], 0.15, 0.035), gold, [0, 1.1, 0]);
  painted(scepter, new THREE.OctahedronGeometry(0.224), jade, [0, 1.18, 0.126]);
  mergeStaticMeshes(scepter);

  const orbitParts = orbit(body, 4, (orb, i) => {
    painted(orb, plaque([[-0.24, -0.38], [-0.2, 0.17], [0, 0.37], [0.2, 0.17], [0.24, -0.38]], 0.17, 0.035), i % 2 === 0 ? sandstone : stone);
    painted(orb, star(0.16), i % 2 === 0 ? turquoise : jade, [0, -0.04, 0.111]);
  });

  const target = v3(0, 0, 0);
  let reach = 0;
  let tilt = 0;
  let heat = poses.IDLE_GUARD.heat;
  let jawOpen = 0.05;
  return {
    coreMesh, orbitParts,
    animate(dt, { phase, time, slope }) {
      const pose = poses[phase];
      reach = approach(reach, pose.reach, 7, dt);
      heat = approach(heat, pose.heat, 5, dt);
      tilt = approach(tilt, pose.tilt, 5, dt);
      jawOpen = approach(jawOpen, pose.open * 0.82, 9, dt);
      torso.rotation.x = tilt;
      head.rotation.set(tilt * 0.35, Math.sin(time * 0.79) * 0.095, Math.sin(time * 0.62) * 0.026);
      jaw.rotation.x = jawOpen;
      cast.pose(target.set(-1.27 + reach * 0.28, 0.23 + reach * 1.25, 0.52 + reach * 0.19));
      carry.pose(target.set(1.24 - reach * 0.12, 0.22 + reach * 0.25, 0.51));
      scepter.rotation.z = -0.065 + reach * 0.1;
      spell.rotation.set(time * 1.8, time * 2.7, 0);
      spell.scale.setScalar(0.32 + heat * 0.57 + Math.sin(time * 7) * 0.05);
      spirit.emissiveIntensity = 0.52 + heat + slope * 0.016;
    },
  };
}

function wingFan(pivot: THREE.Object3D, side: number, terracotta: number, horn: number): void {
  const wing: Point[] = [
    [0, 0.04, 0.1], [0.97, 0.64, -0.19], [1.96, 0.88, -0.44], [3.56, 1.3, -0.92],
    [3.02, 0.53, -1.65], [2.23, -0.04, -2.04], [1.26, -0.44, -1.94], [0.11, -0.61, -1.28],
  ];
  const [root, elbow, wrist, tip] = wing;
  const vertices: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const paint = [0x94d9cc, 0x399b9a, 0x2a7183, 0x58b1ac].map((color) => new THREE.Color(color));
  const vec = ([x, y, z]: Point) => v3(x * side, y, z);
  const wristVector = vec(wrist);
  const push = (p: THREE.Vector3, color: THREE.Color): number => {
    vertices.push(p.x, p.y, p.z);
    colors.push(color.r, color.g, color.b);
    return vertices.length / 3 - 1;
  };
  for (let panel = 3; panel < wing.length - 1; panel++) {
    const a = vec(wing[panel]);
    const b = vec(wing[panel + 1]);
    const inner = push(wristVector, paint[0]);
    for (let segment = 0; segment <= 4; segment++) {
      const t = segment / 4;
      const edge = a.clone().lerp(b, t).lerp(wristVector, Math.sin(t * Math.PI) * 0.28);
      const mid = wristVector.clone().lerp(edge, 0.69);
      mid.z += 0.11 * Math.sin(t * Math.PI);
      const midIndex = push(mid, paint[panel % paint.length]);
      const edgeIndex = push(edge, paint[2]);
      if (segment > 0) {
        indices.push(inner, midIndex - 2, midIndex, midIndex - 2, edgeIndex - 2, midIndex, midIndex, edgeIndex - 2, edgeIndex);
      }
    }
  }
  indices.push(push(vec(root), paint[3]), push(vec(elbow), paint[0]), push(wristVector, paint[0]));
  indices.push(push(vec(root), paint[3]), push(wristVector, paint[0]), push(vec(wing[7]), paint[2]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  mesh(pivot, computeSafeNormals(geometry), paintedWood);

  const mirror = (points: readonly Point[]): Point[] => points.map(([x, y, z]) => [x * side, y, z]);
  painted(pivot, sweep(mirror([root, elbow, wrist, tip]), [
    [0, 0.21], [0.29, 0.149], [0.58, 0.111], [1, 0.04],
  ], 7, { radial: 5, capStart: false }), terracotta);
  for (const end of wing.slice(4)) {
    const mid: Point = [(end[0] + wrist[0]) / 2, (end[1] + wrist[1]) / 2, (end[2] + wrist[2]) / 2 + 0.12];
    painted(pivot, sweep(mirror([wrist, mid, end]), [
      [0, 0.079], [0.45, 0.053], [1, 0.027],
    ], 3, { radial: 4, capStart: false }), 0xeaa870);
  }
  const spur: Point = [wrist[0] + 0.13, wrist[1] + 0.38, wrist[2] + 0.03];
  painted(pivot, sweep(mirror([wrist, [wrist[0] + 0.05, wrist[1] + 0.24, wrist[2] + 0.09], spur]), [
    [0, 0.116], [0.52, 0.083], [1, 0.013],
  ], 3, { radial: 5, capStart: false }), horn);
  mergeStaticMeshes(pivot);
}

function dragonEye(): PixelCanvas {
  const canvas = new PixelCanvas(96, 96, hexRgb(0x86452f));
  canvas.ellipse(48, 45, 40, 31, hexRgb(0x442d36));
  canvas.ellipse(51, 46, 32, 24, hexRgb(0xefb954));
  canvas.ellipse(54, 46, 20, 22, hexRgb(0xfbd97a));
  canvas.ellipse(56, 45, 7, 20, hexRgb(0x382834));
  canvas.ellipse(61, 59, 6, 6, hexRgb(0xfff6c3));
  return canvas;
}

function dragonEyeEnamel() {
  const material = enamel(dragonEye());
  const closure = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.eyeClosure = closure;
    shader.fragmentShader = `uniform float eyeClosure;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 eye = (vMapUv - vec2(.53, .525)) / vec2(.425, .337);
      float taper = sqrt(max(0.0, 1.0 - eye.x * eye.x));
      float join = -.13 * taper;
      float upper = mix(.93 * taper, join, eyeClosure);
      float lower = mix(-.96 * taper, join, eyeClosure);
      float gap = min(upper - eye.y, eye.y - lower);
      float outside = max(1.0 - smoothstep(-.037, .060, gap), smoothstep(.94, 1.0, eyeClosure));
      float shell = 1.0 - smoothstep(.87, 1.035, length(eye));
      vec3 lid = mix(vec3(.28, .078, .044), vec3(.063, .025, .028), 1.0 - smoothstep(.015, .095, abs(gap)));
      diffuseColor.rgb = mix(diffuseColor.rgb, lid, outside * shell);
    `);
  };
  return { material, closure };
}

export function buildDragon(body: THREE.Group): BossBuild {
  const rust = 0xab4c41;
  const flame = 0xd56945;
  const peach = 0xe99363;
  const biscuit = 0xf3cf94;
  const cream = 0xffe2a3;
  const umber = 0x593845;
  const fire = glint(0xffad48);
  const chassis = joint(body);
  painted(chassis, sweep([[0, 1.34, -1.38], [0, 1.5, -0.63], [0, 1.48, 0.21], [0, 1.59, 0.9]], [
    [0, 0.46], [0.29, 0.89], [0.68, 0.93], [1, 0.61],
  ], 8, { radial: 10, scaleX: () => 1.16, scaleY: () => 0.92 }), rust);
  painted(chassis, sweep([[0, 1.87, 0.84], [0, 1.44, 1.05], [0, 1.07, 0.94], [0, 0.83, 0.71]], [
    [0, 0.42], [0.43, 0.59], [0.71, 0.48], [1, 0.32],
  ], 5, { radial: 6, up: v3(0, 0, 1), scaleY: () => 0.52 }), biscuit);
  for (let i = 0; i < 3; i++) {
    const stripe = painted(chassis, plaque([[-0.41, 0.06], [0, 0.005], [0.41, 0.06], [0.37, 0], [0, -0.043], [-0.37, 0]], 0.03, 0),
      i === 0 ? peach : 0xcb9669, [0, 1.26 + i * 0.18, 1.29 - Math.abs(i - 1) * 0.08]);
    stripe.scale.x = 0.82 + i * 0.06;
  }
  for (let i = 0; i < 3; i++) {
    painted(chassis, sweep([[0, 2.16, -0.17 - i * 0.39], [0, 2.47 - i * 0.07, -0.38 - i * 0.37], [0, 2.48 - i * 0.075, -0.49 - i * 0.37]], [
      [0, 0.15], [0.6, 0.101], [1, 0.018],
    ], 3, { radial: 5, scaleX: () => 0.74 }), i === 0 ? cream : peach);
  }
  const coreMesh = mesh(body, new THREE.OctahedronGeometry(0.166), fire, [0, 1.82, 1.176]);

  const forelegs = [-1, 1].map((side) => {
    const hindX = side * 0.84;
    painted(chassis, sweep([[hindX * 0.88, 1.56, -0.78], [hindX * 1.17, 1.1, -1.18], [hindX * 1.18, 0.64, -1.02], [hindX * 1.18, 0.25, -0.89]], [
      [0, 0.33], [0.3, 0.46], [0.62, 0.29], [1, 0.19],
    ], 5, { radial: 7, up: v3(0, 0, 1), scaleY: () => 0.91, capStart: false, capEnd: false }), flame);
    for (const [x, z, width] of [[hindX * 1.18, -0.81, 0.32], [side * 0.79, 1.02, 0.27]]) {
      painted(chassis, sweep([[x, 0, z], [x, 0.12, z], [x, 0.31, z - 0.04]], [
        [0, width * 0.9], [0.45, width], [1, width * 0.56],
      ], 3, { radial: 6, up: v3(0, 0, 1), scaleY: () => 1.45 }), flame);
      for (const offset of [-0.12, 0.12]) {
        painted(chassis, sweep([[x + offset, 0.13, z + 0.28], [x + offset, 0.12, z + 0.41], [x + offset, 0.055, z + 0.47]], [
          [0, 0.079], [0.61, 0.049], [1, 0.012],
        ], 2, { radial: 4, capStart: false }), biscuit);
      }
    }

    const shoulder = v3(side * 0.65, 1.53, 0.63);
    const foot = v3(side * 0.79, 0.24, 0.98);
    const upper = joint(body);
    const lower = joint(body);
    painted(upper, sweep([[0, 0.11, 0], [0, -0.28, 0.03], [0, -0.79, 0]], [
      [0, 0.258], [0.31, 0.334], [1, 0.188],
    ], 4, { radial: 6, up: v3(0, 0, 1), capStart: false, capEnd: false }), flame);
    painted(lower, sweep([[0, 0.06, 0], [0, -0.35, -0.025], [0, -0.69, 0]], [
      [0, 0.191], [0.68, 0.156], [1, 0.169],
    ], 3, { radial: 6, up: v3(0, 0, 1), capStart: false, capEnd: false }), flame);
    const bend = v3(side * 0.58, -0.2, -0.95);
    return { upper, lower, shoulder, foot, bend };
  });
  mergeStaticMeshes(chassis);

  const wingLeft = joint(body, 0.71, 1.96, -0.03);
  const wingRight = joint(body, -0.71, 1.96, -0.03);
  wingFan(wingLeft, 1, flame, cream);
  wingFan(wingRight, -1, flame, cream);

  const neckSegments: THREE.Group[] = [];
  const neckRadii = [0.57, 0.481, 0.39, 0.32];
  const neckRoots: Point[] = [[0, 1.6, 0.71], [0, 0.48, 0.35], [0, 0.46, 0.335]];
  let neckParent = body;
  for (let i = 0; i < 3; i++) {
    const segment = joint(neckParent, ...neckRoots[i]);
    painted(segment, sweep([[0, -0.115, -0.065], [0, 0.24, 0.18], [0, 0.54, 0.38]], [
      [0, neckRadii[i]], [0.54, neckRadii[i] * 0.97], [1, neckRadii[i + 1]],
    ], 4, { radial: 7, scaleX: () => 0.99, capStart: false, capEnd: false }), i % 2 === 0 ? flame : 0xd27655);
    painted(segment, plaque([[-0.26, 0.14], [0, 0.225], [0.26, 0.14], [0.203, -0.065], [0, -0.13], [-0.203, -0.065]], 0.062, 0),
      biscuit, [0, 0.07, neckRadii[i] * 0.8]);
    mergeStaticMeshes(segment);
    neckSegments.push(segment);
    neckParent = segment;
  }

  const head = joint(neckParent, 0, 0.47, 0.40);
  head.name = 'dragon_head';
  painted(head, sweep([[0, 0.14, -0.47], [0, 0.18, -0.08], [0, 0.17, 0.47], [0, 0.065, 0.89]], [
    [0, 0.39], [0.32, 0.635], [0.71, 0.46], [1, 0.31],
  ], 7, { radial: 10, scaleX: () => 1.2, scaleY: () => 0.76 }), flame);
  painted(head, sweep([[0, 0.034, 0.29], [0, 0.02, 0.6], [0, 0.04, 0.95]], [
    [0, 0.42], [0.61, 0.415], [1, 0.29],
  ], 5, { radial: 8, scaleX: () => 1.22, scaleY: () => 0.61 }), peach);
  const eyes = dragonEyeEnamel();
  for (const side of [-1, 1]) {
    const eye = facePatch(head, eyes.material, [side * 0.565, 0.29, 0.328], 0.29, 0.207, 0.066);
    eye.rotation.y = side * 0.91;
    const eyeCenter = joint(head, side * 0.617, 0.29, 0.369);
    eyeCenter.name = side === 1 ? 'dragon_eye_left' : 'dragon_eye_right';
    eyeCenter.rotation.copy(eye.rotation);
    const brow = painted(head, plaque([[-0.31, -0.015], [-0.12, 0.13], [0.15, 0.115], [0.31, -0.038], [0.05, 0.028]], 0.10), rust,
      [side * 0.55, 0.426, 0.28]);
    brow.rotation.y = side * 0.91;
    painted(head, sweep([[side * 0.48, 0.4, -0.17], [side * 0.62, 0.68, -0.34], [side * 0.67, 0.87, -0.62], [side * 0.59, 1.01, -0.78]], [
      [0, 0.174], [0.4, 0.153], [0.7, 0.086], [1, 0.012],
    ], 6, { radial: 7 }), cream);
    painted(head, sweep([[side * 0.58, 0.06, 0.075], [side * 0.78, 0.04, -0.02], [side * 0.92, 0.13, -0.36]], [
      [0, 0.14], [0.51, 0.16], [1, 0.026],
    ], 4, { radial: 6, scaleY: () => 0.66 }), rust);
    const nostril = painted(head, plaque([[-0.082, 0.03], [0, 0.053], [0.08, -0.022], [0.01, -0.04]], 0.025, 0.011), umber,
      [side * 0.27, 0.226, 0.811]);
    nostril.rotation.set(-0.56, side * 0.49, side * 0.09);
  }
  mergeStaticMeshes(head);

  const throat = mesh(head, new THREE.OctahedronGeometry(0.22), fire, [0, -0.136, 0.56]);
  const jaw = joint(head, 0, -0.105, -0.137);
  jaw.name = 'dragon_jaw';
  painted(jaw, sweep([[0, -0.01, 0.01], [0, -0.15, 0.42], [0, -0.15, 0.76], [0, -0.095, 1.02]], [
    [0, 0.29], [0.41, 0.405], [0.79, 0.37], [1, 0.23],
  ], 6, { radial: 8, scaleX: () => 1.2, scaleY: () => 0.46 }), biscuit);
  painted(jaw, sweep([[0, -0.03, 0.15], [0, -0.055, 0.55], [0, -0.04, 0.89]], [
    [0, 0.22], [0.49, 0.315], [1, 0.17],
  ], 4, { radial: 7, scaleY: () => 0.21 }), umber);
  for (const side of [-1, 1]) {
    painted(jaw, sweep([[side * 0.37, -0.085, 0.62], [side * 0.34, 0.06, 0.65], [side * 0.316, 0.111, 0.64]], [
      [0, 0.078], [0.56, 0.042], [1, 0.009],
    ], 3, { radial: 5 }), cream);
  }
  mergeStaticMeshes(jaw);

  const tailSegments: THREE.Group[] = [];
  const tailRadii = [0.47, 0.386, 0.297, 0.22, 0.15, 0.082];
  let tailParent = body;
  for (let i = 0; i < 5; i++) {
    const segment = i === 0 ? joint(body, 0, 1.37, -1.14) : joint(tailParent, i * 0.034, -0.085, -0.61);
    painted(segment, sweep([[0, 0.021, 0.15], [i * 0.014, -0.035, -0.3], [i * 0.035, -0.08, -0.655]], [
      [0, tailRadii[i]], [0.39, tailRadii[i] * 0.93], [1, tailRadii[i + 1]],
    ], 4, { radial: 6, scaleX: () => 0.91, capStart: false, capEnd: i === 4 }), i % 2 === 0 ? flame : rust);
    if (i === 4) {
      const fin = painted(segment, plaque([[0, -0.1], [-0.2, 0.009], [-0.14, 0.2], [0, 0.4], [0.14, 0.2], [0.2, 0.009]], 0.064, 0.021), peach,
        [0.157, -0.046, -0.66]);
      fin.rotation.x = -1.18;
    } else {
      painted(segment, sweep([[0, tailRadii[i] * 0.73, -0.2], [0, tailRadii[i] + 0.17, -0.36], [0, tailRadii[i] + 0.21, -0.51]], [
        [0, 0.13 - i * 0.014], [0.54, 0.071], [1, 0.013],
      ], 3, { radial: 4, scaleX: () => 0.73, capStart: false }), i % 2 === 0 ? biscuit : peach);
    }
    mergeStaticMeshes(segment);
    tailSegments.push(segment);
    tailParent = segment;
  }

  let jawOpen = poses.IDLE_GUARD.open;
  let tilt = 0;
  let heat = poses.IDLE_GUARD.heat;
  const elbow = v3(0, 0, 0);
  const end = v3(0, 0, 0);
  return {
    coreMesh, wingLeft, wingRight, neckSegments, tailSegments, orbitParts: [],
    animate(dt, { phase, time, slope, eyeClosure }) {
      const pose = poses[phase];
      jawOpen = approach(jawOpen, pose.open, 11, dt);
      tilt = approach(tilt, pose.tilt, 5, dt);
      heat = approach(heat, pose.heat, 6, dt);
      jaw.rotation.x = jawOpen;
      head.rotation.set(tilt + Math.sin(time * 1.2) * 0.04, Math.sin(time * 0.71) * 0.11, -Math.sin(time * 1.1) * 0.025);
      const blinkTime = THREE.MathUtils.euclideanModulo(time + .7, 4.3);
      const blink = 1 - THREE.MathUtils.smoothstep(Math.abs(blinkTime - .14), .016, .14);
      eyes.closure.value = THREE.MathUtils.clamp(eyeClosure ?? (phase === 'TELEGRAPH' ? 0 : blink), 0, 1);
      forelegs.forEach(({ upper, lower, shoulder, foot, bend }, i) => {
        shoulder.y = 1.53 + Math.sin(time * 2.7 + i * 0.5) * 0.033 - tilt * 0.14;
        solveTwoBoneArm(shoulder, foot, 0.79, 0.69, bend, elbow, end);
        alignSegmentDown(upper, shoulder, elbow);
        alignSegmentDown(lower, elbow, end);
      });
      throat.scale.setScalar(0.56 + jawOpen * 0.95);
      fire.emissiveIntensity = 0.4 + heat * 1.18 + slope * 0.013;
    },
  };
}
