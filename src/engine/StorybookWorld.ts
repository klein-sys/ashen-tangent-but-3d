import * as THREE from 'three';
import type { BossId } from '../bosses/bossDefinitions';
import { BIOME_LANDMARKS, getBrookCenterZ, getTerrainHeight, getTrailBlend, LANDMARK_BY_ID, TOWN_GATES, WORLD_SIZE } from '../world/SunlitValley';
import type { VillageObstacle, InteractiveNpcEntity, WaypointCrystal } from './ProceduralModels';
import { addBatches, panel, type LandmarkPlacement, type StorybookAsset, type StorybookAssets } from './StorybookArt';
import { createTownActor } from './StorybookCast';
import { sweepGeometry, v3, valueNoise } from './SculptKit';

export interface StorybookArena {
  readonly group: THREE.Group;
  readonly terrainMesh: THREE.Mesh;
  readonly waypoints: WaypointCrystal[];
  readonly obstacles: VillageObstacle[];
  setEmberCount(count: number): void;
  update(time: number, wave?: 'sin' | 'cos', theta?: number): void;
}

export interface StorybookHaven {
  readonly group: THREE.Group;
  readonly astrolabe: ReturnType<typeof createSunObservatory>;
  readonly obstacles: VillageObstacle[];
  readonly interactiveNpcs: InteractiveNpcEntity[];
  update(dt: number): void;
}

const parchment = new THREE.Color(0xe0c898);
const courtStone = 0xf0d6aa;
const deepTeal = 0x29677b;
const sunGold = 0xc79036;
const regionalGround: Record<BossId, THREE.Color> = {
  witch: new THREE.Color(0x4b8471),
  lich: new THREE.Color(0xab9275),
  dragon: new THREE.Color(0x8e9bab),
};
const regionalStone: Record<BossId, number> = { witch: 0x87b8a8, lich: 0xc5a378, dragon: 0x869bb0 };

function surface(color: number, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness });
}

function artMesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function random(seed: number): number {
  const value = Math.sin(seed * 57.71 + 7.31) * 12617.381;
  return value - Math.floor(value);
}

function place(asset: StorybookAsset, x: number, z: number, span: number, height: number, yaw = 0, lift = 0): LandmarkPlacement {
  return { asset, x, y: getTerrainHeight(x, z) + lift, z, span, height, yaw };
}

function makeTerrain(): THREE.Mesh {
  const flat = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 126, 126);
  flat.rotateX(-Math.PI / 2);
  const ground = flat.toNonIndexed();
  flat.dispose();
  const positions = ground.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const tint = new THREE.Color();
  const low = new THREE.Color(0x8eae70), high = new THREE.Color(0xbdc47e);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const y = getTerrainHeight(x, z);
    positions.setY(i, y);
    tint.copy(low).lerp(high, valueNoise(x * 0.053, z * 0.053, 18));
    for (const id of ['witch', 'lich', 'dragon'] as const) {
      const marker = LANDMARK_BY_ID[id];
      const fade = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - marker.x, z - marker.z), 16, 43);
      if (fade > 0) tint.lerp(regionalGround[id], fade * 0.86);
    }
    const town = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 13, 23);
    tint.lerp(parchment, town * 0.33);
    const trail = getTrailBlend(x, z);
    tint.lerp(parchment, trail * 0.91);
    tint.multiplyScalar(0.965 + random(Math.floor(i / 3)) * 0.074);
    tint.toArray(colors, i * 3);
  }
  ground.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const mesh = new THREE.Mesh(ground, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.98 }));
  mesh.name = 'sunlit-valley-ground';
  mesh.receiveShadow = true;
  return mesh;
}

export function addPaintedSky(group: THREE.Object3D): void {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(220, 28, 15), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec3 direction;
      void main(){direction=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
    `,
    fragmentShader: `
      varying vec3 direction;
      void main(){
        vec3 p=normalize(direction);
        float elevation=smoothstep(-.08,.82,p.y);
        vec3 sky=mix(vec3(.77,.88,.76),vec3(.17,.46,.78),elevation);
        vec3 sun=normalize(vec3(.52,.33,-.78));
        float d=max(0.,dot(p,sun));
        sky+=vec3(1.,.59,.21)*pow(d,12.)*.24;
        sky=mix(sky,vec3(1.,.91,.66),smoothstep(.999,.9994,d));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.name = 'painted-sunlit-sky';
  sky.renderOrder = -10;
  group.add(sky);
}

function drawBrook(group: THREE.Group): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(53, 6.4, 40, 6);
  geometry.rotateX(-Math.PI / 2);
  const a = geometry.getAttribute('position');
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i);
    a.setXYZ(i, x, -0.32, getBrookCenterZ(x) + a.getZ(i));
  }
  const water = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 creek;
      void main(){creek=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 creek;
      void main(){
        float wave=sin(creek.y*8.+creek.x*.36-time*1.6+sin(creek.x*.59+time*.66));
        float ripple=smoothstep(.8,.995,wave)*(.48+.25*sin(creek.x*.29+time));
        vec3 color=mix(vec3(.055,.38,.45),vec3(.57,.91,.85),ripple);
        gl_FragColor=vec4(color,.83);
        #include <colorspace_fragment>
      }
    `,
  }));
  water.name = 'willow-brook';
  group.add(water);
  return water;
}

function edgeClear(x: number, z: number, radius: number): boolean {
  return Math.hypot(x, z) < 104 && getTrailBlend(x, z) < 0.06
    && getTrailBlend(x - radius, z) < 0.22 && getTrailBlend(x + radius, z) < 0.22
    && getTrailBlend(x, z - radius) < 0.22 && getTrailBlend(x, z + radius) < 0.22;
}

function gatherTrees(assets: StorybookAssets, group: THREE.Group): void {
  const trees: LandmarkPlacement[] = [];
  const picks: StorybookAsset[] = ['town/tree-crooked', 'nature/tree_oak', 'nature/tree_pineTallA', 'forest/tree-high'];
  for (let i = 0; i < 390; i++) {
    const x = (random(i * 5) - 0.5) * 194, z = (random(i * 5 + 1) - 0.5) * 194;
    if (Math.hypot(x, z) < 30 || !edgeClear(x, z, 2.5)) continue;
    if (BIOME_LANDMARKS.some((area) => Math.hypot(x - area.x, z - area.z) < 24)) continue;
    const height = 3.1 + random(i * 5 + 2) * 4.8;
    trees.push(place(picks[i % picks.length], x, z, height * 0.77, height, random(i * 5 + 3) * 6.28));
    if (i % 3 === 0) trees.push(place('nature/plant_bushDetailed', x + 2.4, z - 0.9, 1.5, 1.1));
  }
  const cliffNames: StorybookAsset[] = ['nature/cliff_large_stone', 'nature/cliff_diagonal_stone'];
  for (let i = 0; i < 32; i++) {
    const phase = i * Math.PI / 16;
    const distance = 97 + 4.2 * random(i + 390);
    const x = Math.cos(phase) * distance, z = Math.sin(phase) * distance;
    const cliff = place(cliffNames[i % cliffNames.length], x, z, 12 + 8 * random(i + 2), 8 + 9 * random(i + 81), phase);
    const halfSpan = cliff.span * .5;
    const base = Math.min(cliff.y, getTerrainHeight(x - halfSpan, z), getTerrainHeight(x + halfSpan, z),
      getTerrainHeight(x, z - halfSpan), getTerrainHeight(x, z + halfSpan));
    trees.push({ ...cliff, y: base - 1.5 });
  }
  addBatches(group, assets, trees);
}

function compassFace(radius: number, color: number, edge: number): THREE.Group {
  const group = new THREE.Group();
  const floor = artMesh(new THREE.CircleGeometry(radius, 12), surface(color));
  floor.rotation.x = -Math.PI * 0.5;
  floor.castShadow = false;
  group.add(floor);
  const bevel = artMesh(new THREE.RingGeometry(radius - 0.19, radius - 0.06, 12), surface(edge));
  bevel.rotation.x = -Math.PI * 0.5;
  bevel.position.y = 0.006;
  bevel.castShadow = false;
  group.add(bevel);
  const north = new THREE.Shape([
    new THREE.Vector2(0, radius * 0.68), new THREE.Vector2(0.40, 0.48),
    new THREE.Vector2(radius * 0.68, 0), new THREE.Vector2(0.40, -0.48),
    new THREE.Vector2(0, -radius * 0.68), new THREE.Vector2(-0.40, -0.48),
    new THREE.Vector2(-radius * 0.68, 0), new THREE.Vector2(-0.40, 0.48),
  ]);
  const rose = new THREE.Mesh(new THREE.ShapeGeometry(north), new THREE.MeshBasicMaterial({ color: edge, transparent: true, opacity: .63 }));
  rose.rotation.x = -Math.PI / 2;
  rose.position.y = .012;
  group.add(rose);
  return group;
}

const around: Record<BossId, readonly (readonly [StorybookAsset, number, number])[]> = {
  witch: [['forest/tree-high', 6.1, 7.6], ['forest/tree', 5.6, 5.7], ['forest/tent', 4.4, 3.1],
    ['forest/rocks-low', 3.5, 1.2], ['forest/plant', 2.1, 1.44], ['nature/mushroom_redGroup', 2.45, 1.36]],
  lich: [['arena/column-damaged', 2.5, 5.2], ['dungeon/column', 2.5, 6.4], ['arena/banner', 1.6, 3.4],
    ['dungeon/wall-opening', 5.7, 4.2], ['graveyard/urn-round', 1.3, 1.3], ['dungeon/rocks', 3.9, 1.4],
    ['graveyard/pillar-obelisk', 2.55, 5.3], ['arena/statue', 3.5, 5.7], ['dungeon/barrel', 1.4, 1.2]],
  dragon: [['nature/cliff_large_stone', 6.4, 6.8], ['cave/template-detail', 5.8, 3.3], ['nature/rock_largeA', 4.2, 4.2],
    ['cave/gate-rock', 6.7, 5.8], ['nature/cliff_diagonal_stone', 7, 8], ['forest/stones', 4.5, 1.4]],
};

function placeWaypoint(group: THREE.Group, id: 'hub' | BossId): WaypointCrystal {
  const landmark = LANDMARK_BY_ID[id];
  const x = id === 'hub' ? 7.7 : landmark.x + 4;
  const z = id === 'hub' ? 9.2 : landmark.z + 4;
  const position = new THREE.Vector3(x, getTerrainHeight(x, z), z);
  const shrine = new THREE.Group();
  shrine.position.copy(position);
  const slab = artMesh(new THREE.CylinderGeometry(0.92, 1.12, .28, 6), surface(courtStone));
  slab.position.y = 0.14;
  shrine.add(slab);
  const glyph = new THREE.Group();
  const shine = new THREE.MeshStandardMaterial({ color: landmark.accentColor, emissive: landmark.accentColor, emissiveIntensity: 0.45, roughness: 0.5 });
  const diamond = artMesh(new THREE.IcosahedronGeometry(0.28, 0), shine);
  diamond.scale.y = 1.5;
  glyph.add(diamond);
  const ring = artMesh(new THREE.TorusGeometry(0.47, 0.037, 5, 7), surface(sunGold));
  glyph.add(ring);
  shrine.add(glyph);
  group.add(shrine);
  return { id, mesh: glyph, position };
}

export function dressGuardianGround(assets: StorybookAssets, group: THREE.Object3D, id: BossId): VillageObstacle[] {
  const anchor = LANDMARK_BY_ID[id];
  const area = new THREE.Group();
  area.name = 'sunlit-' + id + '-arena';
  const pad = compassFace(id === 'witch' ? 10.5 : 11.7, regionalStone[id], id === 'lich' ? 0x766454 : 0x566d79);
  pad.position.set(anchor.x, anchor.baseHeight + 0.033, anchor.z);
  area.add(pad);
  const props: LandmarkPlacement[] = [];
  const obstacles: VillageObstacle[] = [];
  const kit = around[id];
  for (let i = 0; i < 32; i++) {
    const theta = i * Math.PI / 16;
    const distance = 15.4 + (i % 3) * 3.3;
    const x = anchor.x + Math.cos(theta) * distance, z = anchor.z + Math.sin(theta) * distance;
    const [asset, span, height] = kit[i % kit.length];
    if (!edgeClear(x, z, span * 0.46)) continue;
    props.push(place(asset, x, z, span, height, theta + Math.PI / 2));
    if (height > 2.5) obstacles.push({ x, z, radius: span * 0.31 });
  }
  addBatches(area, assets, props);
  group.add(area);
  return obstacles;
}

export function createStorybookArena(assets: StorybookAssets): StorybookArena {
  const group = new THREE.Group();
  group.name = 'sunlit-valley-world';
  const terrainMesh = makeTerrain();
  const obstacles: VillageObstacle[] = [];
  addPaintedSky(group);
  group.add(terrainMesh);
  gatherTrees(assets, group);
  const water = drawBrook(group);
  const bridge = panel(assets, 'castle/bridge-straight', 0, -0.41, getBrookCenterZ(0), 5.55, 1.18, 9.74);
  group.add(bridge);
  const waypoints = BIOME_LANDMARKS.map(({ id }) => placeWaypoint(group, id));
  for (const id of ['witch', 'lich', 'dragon'] as const) obstacles.push(...dressGuardianGround(assets, group, id));

  const sparkCoords = new Float32Array(90 * 3);
  const seed = Array.from({ length: 90 }, (_, i) => new THREE.Vector3(
    (random(i * 3) - 0.5) * 160, random(i * 3 + 1) * 5, (random(i * 3 + 2) - 0.5) * 165,
  ));
  const particles = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(sparkCoords, 3);
  particles.setAttribute('position', attr);
  const dust = new THREE.Points(particles, new THREE.PointsMaterial({ size: 0.12, color: 0xfff2c4, transparent: true, opacity: 0.73 }));
  dust.frustumCulled = false;
  group.add(dust);

  const glade = LANDMARK_BY_ID.witch;
  const wavePosts = Array.from({ length: 11 }, (_, i) => {
    const theta = i * Math.PI * 2 / 11;
    const blossom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.31, 0),
      new THREE.MeshStandardMaterial({ color: 0x99d8b9, emissive: 0x35a078, emissiveIntensity: 0.22 }));
    const x = glade.x + Math.cos(theta) * 12.4, z = glade.z + Math.sin(theta) * 12.4;
    blossom.position.set(x, getTerrainHeight(x, z) + 0.38, z);
    group.add(blossom);
    return blossom;
  });
  return {
    group, terrainMesh, waypoints, obstacles,
    setEmberCount(count) { particles.setDrawRange(0, Math.min(seed.length, count)); },
    update(time, wave, theta = 0) {
      (water.material as THREE.ShaderMaterial).uniforms.time.value = time;
      waypoints.forEach(({ mesh }, i) => {
        mesh.position.y = 1.03 + Math.sin(time * 2.3 + i * 1.2) * 0.13;
        mesh.rotation.y = time * 0.6 + i;
      });
      wavePosts.forEach((blossom, i) => {
        const value = wave === 'cos' ? Math.cos(theta + i * 0.47) : Math.sin((wave ? theta : time * 0.7) + i * 0.47);
        blossom.scale.setScalar((wave ? 1.2 : 0.83) + value * 0.23);
        blossom.rotation.y = i + time * 0.55;
      });
      for (let i = 0; i < seed.length; i++) {
        const position = seed[i];
        attr.setXYZ(i, position.x + Math.sin(time * 0.55 + i) * 0.47,
          getTerrainHeight(position.x, position.z) + 0.35 + (position.y + time * 0.49) % 5.3,
          position.z + Math.cos(time * 0.49 + i) * 0.43);
      }
      attr.needsUpdate = true;
    },
  };
}

export function createSunObservatory(): { group: THREE.Group; update(dt: number): void; setRestored(restored: boolean, celebrate?: boolean): void } {
  const group = new THREE.Group();
  group.name = 'solar-observatory';
  const terrazzo = surface(courtStone);
  const teal = surface(deepTeal);
  const brass = surface(sunGold, 0.37);
  const dais = artMesh(new THREE.CylinderGeometry(3.48, 3.7, 0.16, 10), terrazzo);
  dais.position.y = 0.08;
  group.add(dais);
  const paving = compassFace(3.36, courtStone, 0xb07a40);
  paving.position.y = 0.168;
  group.add(paving);

  // Curved paired ribs keep the orrery visible from the plaza and the trail.
  for (const heading of [-1.06, 1.06]) {
    const rib = new THREE.Group();
    rib.rotation.y = heading;
    const outer = artMesh(sweepGeometry([
      v3(-2.95, .17, 0), v3(-2.5, 2.30, 0), v3(-1.37, 4.64, 0),
      v3(0, 5.58, 0), v3(1.37, 4.64, 0), v3(2.5, 2.30, 0), v3(2.95, .17, 0),
    ], 18, { radial: 7, radius: (t) => 0.24 - Math.sin(t * Math.PI) * 0.104, scaleY: () => 0.75, capStart: true, capEnd: true }), teal);
    const inside = artMesh(sweepGeometry([
      v3(-2.75, .35, .09), v3(-2.34, 2.31, .09), v3(-1.25, 4.56, .09),
      v3(0, 5.40, .09), v3(1.25, 4.56, .09), v3(2.34, 2.31, .09), v3(2.75, .35, .09),
    ], 18, { radial: 5, radius: () => .037 }), brass);
    rib.add(outer, inside);
    group.add(rib);
  }
  const support = artMesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.89, 0.16), new THREE.Vector2(0.96, .23), new THREE.Vector2(.94,.42),
    new THREE.Vector2(.46,.57), new THREE.Vector2(.38,1.15), new THREE.Vector2(.58,1.34),
    new THREE.Vector2(.76,1.38), new THREE.Vector2(.76,1.47), new THREE.Vector2(0,1.47),
  ], 10), terrazzo);
  group.add(support);
  const orrery = new THREE.Group();
  orrery.name = 'gazebo_orrery';
  orrery.position.y = 2.69;
  const rings = [0.92, 1.13, 1.42].map((radius, i) => {
    const ring = artMesh(new THREE.TorusGeometry(radius, 0.045 + 0.017 * i, 6, 26), brass);
    ring.rotation.set(0.52 + i * 0.68, 0.38 - i * 0.49, 0.26);
    orrery.add(ring);
    return ring;
  });
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x4ec2ed, emissive: 0x39a6ce, emissiveIntensity: 0.75, roughness: 0.33 });
  const core = artMesh(new THREE.IcosahedronGeometry(0.51, 0), coreMat);
  core.name = 'astrolabe_core';
  core.scale.y = 1.49;
  orrery.add(core);
  group.add(orrery);

  const finial = artMesh(new THREE.OctahedronGeometry(.28, 0), brass);
  finial.scale.y = 1.54;
  finial.position.y = 5.6;
  group.add(finial);
  let restored = false, flash = 0;
  return {
    group,
    setRestored(next, celebrate = false) {
      restored = next;
      flash = celebrate ? 2 : 0;
      coreMat.color.setHex(restored ? 0xffdda4 : 0x4ec2ed);
      coreMat.emissive.setHex(restored ? 0xf6b659 : 0x39a6ce);
      coreMat.emissiveIntensity = restored ? 1.6 : 0.75;
    },
    update(dt) {
      flash = Math.max(0, flash - dt);
      if (restored) coreMat.emissiveIntensity = 1.6 + flash;
      rings.forEach((ring, i) => {
        ring.rotation.y += dt * (0.45 + i * 0.13);
        ring.rotation.x += dt * (0.17 - i * 0.12);
      });
      core.rotation.y += dt * 0.84;
      finial.rotation.y -= dt * 0.4;
    },
  };
}

function buildCottage(assets: StorybookAssets, variant: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kit-built-cottage';
  const wide = variant === 2 ? 5.7 : 5.05;
  const depth = variant === 1 ? 4.4 : 3.91;
  const height = variant === 0 ? 2.9 : 2.65;
  const front = depth / 2 - 0.1;
  const step = wide / 3;
  // The walls, roof sections, and openings are the downloaded Fantasy Town modules.
  for (let i = -1; i <= 1; i++) {
    group.add(panel(assets, i === 0 ? 'town/wall-wood-door' : 'town/wall-wood-window-shutters',
      i * step, 0, front, step + .025, height, .23));
    group.add(panel(assets, 'town/wall-wood', i * step, 0, -front, step + .025, height, .24, Math.PI));
  }
  for (const side of [-1, 1]) {
    group.add(panel(assets, 'town/wall-wood-window-shutters', side * (wide / 2 - .07), 0, 0, depth, height, .22, side * Math.PI / 2));
  }
  const roofAsset = variant % 2 === 0 ? 'town/roof-high-gable' : 'town/roof-gable';
  group.add(panel(assets, roofAsset, 0, height - .08, 0, wide + .72, 2.0, depth + .73));
  group.add(panel(assets, 'town/chimney', wide * .29, height + .91, -depth * .17, .52, 1.37, .55));
  return group;
}

function assembleWall(group: THREE.Group, assets: StorybookAssets, obstacles: VillageObstacle[]): void {
  const corners = [{ x: 15, z: -21.8 }, { x: 24, z: -11.8 }, { x: 24, z: 11.8 }, { x: 15, z: 21.8 }];
  for (const sign of [-1, 1]) {
    const edge = corners.map(({ x, z }) => ({ x: x * sign, z }));
    const chain = [{ x: sign * 3.65, z: -22.5 }, ...edge, { x: sign * 3.65, z: 22.5 }];
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1], b = chain[i];
      const distance = Math.hypot(b.x - a.x, b.z - a.z);
      const pieces = Math.ceil(distance / 4.4);
      const yaw = Math.atan2(a.z - b.z, b.x - a.x);
      for (let j = 0; j < pieces; j++) {
        const t = (j + .5) / pieces;
        const x = THREE.MathUtils.lerp(a.x, b.x, t), z = THREE.MathUtils.lerp(a.z, b.z, t);
        group.add(panel(assets, 'castle/wall', x, getTerrainHeight(x, z) - .42, z, distance / pieces + .13, 3.45, .82, yaw));
        for (const offset of [-.25, .25]) {
          const u = (j + .5 + offset) / pieces;
          obstacles.push({ x: THREE.MathUtils.lerp(a.x, b.x, u), z: THREE.MathUtils.lerp(a.z, b.z, u), radius: 1.15 });
        }
      }
    }
    for (const { x, z } of [edge[1], edge[2], { x: sign * 4.4, z: -22.5 }, { x: sign * 4.4, z: 22.5 }]) {
      const y = getTerrainHeight(x, z) - .35;
      group.add(panel(assets, 'castle/tower-square-base-border', x, y, z, 3.5, 2.46, 3.6));
      group.add(panel(assets, 'castle/tower-square-mid-windows', x, y + 2.41, z, 3.01, 2.07, 3.11));
      group.add(panel(assets, 'castle/tower-square-top-roof-rounded', x, y + 4.42, z, 3.76, 2.72, 3.76));
      obstacles.push({ x, z, radius: 1.80 });
    }
  }
  for (const { x, z } of Object.values(TOWN_GATES)) {
    group.add(panel(assets, 'castle/tower-square-arch', x, getTerrainHeight(x, z) - .03, z, 5.71, 5.65, 2.05));
    group.add(panel(assets, 'castle/flag-wide', x, getTerrainHeight(x, z) + 5.18, z, 2.52, 1.38, .34, Math.PI / 8));
  }
}

export function createStorybookHaven(assets: StorybookAssets): StorybookHaven {
  const group = new THREE.Group();
  group.name = 'sunlit-haven-village';
  const obstacles: VillageObstacle[] = [];
  const interactiveNpcs: InteractiveNpcEntity[] = [];
  const updates: ((dt: number) => void)[] = [];
  const court = compassFace(11.6, courtStone, 0xc69045);
  court.position.y = 0.052;
  group.add(court);
  const fountain = panel(assets, 'town/fountain-round', 0, 0.075, 0, 4.3, 1.13, 4.3);
  const basin = new THREE.Mesh(new THREE.CircleGeometry(1.57, 20), new THREE.MeshStandardMaterial({
    color: 0x62bbc9, emissive: 0x195869, emissiveIntensity: 0.22, roughness: 0.32,
  }));
  basin.rotation.x = -Math.PI * .5;
  basin.position.y = .56;
  const ribbons = new THREE.Group();
  const ribbonMat = new THREE.MeshBasicMaterial({ color: 0xc9eaf1, transparent: true, opacity: 0.75 });
  for (let i = 0; i < 5; i++) {
    const bend = new THREE.Mesh(sweepGeometry([v3(0,.52,0), v3(.21,1.2,0), v3(.69,1.42,0), v3(1.17,.57,0)],
      11, { radial: 3, radius: (t) => .032 - .017*t }), ribbonMat);
    bend.rotation.y = i * Math.PI * 2 / 5;
    ribbons.add(bend);
  }
  group.add(fountain, basin, ribbons);
  obstacles.push({ x: 0, z: 0, radius: 2.4 });
  updates.push((dt) => { ribbons.rotation.y += dt * .49; });

  assembleWall(group, assets, obstacles);
  const houses = [{ x: -15, z: -7.4, yaw: .45 }, { x: 15.4, z: -7.2, yaw: -.52 },
    { x: -15.8, z: 10.9, yaw: 2.05 }, { x: 15.5, z: 11.5, yaw: -2.18 }];
  houses.forEach(({ x, z, yaw }, index) => {
    const house = buildCottage(assets, index);
    house.position.set(x, getTerrainHeight(x, z) - .12, z);
    house.rotation.y = yaw;
    group.add(house);
    obstacles.push({ x, z, radius: 3.05 });
  });

  const decor: LandmarkPlacement[] = [
    place('town/stall-red', -10.1, -4.2, 3.85, 3.12, .5), place('town/stall-green', 10.3, -4.05, 3.85, 3.12, -.43),
    place('town/cart-high', -11.4, 6.3, 2.8, 1.66, .45), place('dungeon/barrel', -9.95, 6.9, 0.91, 1.04),
    place('food/cheese', -11.32, 6.32, .39, .26, .13, 1.07),
    place('food/apple', -11.69, 6.10, .31, .31, 0, 1.07), place('food/bread', -11.08, 6.59, .55, .23, 0, 1.07),
    place('food/barrel', 11.9, 6.55, .84, .93), place('castle/wall-pillar', 8.85, 3.9, .97, 1.22),
    place('town/tree-high-round', -16.4, -15.2, 5.8, 6.2), place('town/tree-crooked', 15.1, -15.4, 4.9, 5.9, .8),
    place('town/tree-high-round', -16.3, 3.9, 4.8, 5.2, 1.2), place('town/tree-crooked', 17.9, 4.0, 5.9, 5.7, 1.1),
    place('town/hedge', -8.6, -13.9, 4.0, 1.16, 1.55), place('town/hedge', 8.6, -13.9, 4.0, 1.16, 1.55),
  ];
  for (const direction of [-1, 1]) {
    for (const z of [-9, 2.8, 11.2]) {
      decor.push(place('town/lantern', direction * (z < -2 ? 6.4 : 6.1), z, .69, 1.03, 0, 1.12));
      decor.push(place('castle/wall-pillar', direction * (z < -2 ? 6.4 : 6.1), z, .52, 1.22));
    }
    for (let i = 0; i < 12; i++) {
      decor.push(place('nature/flower_purpleA', direction * (11.5 + random(i) * 1.7), -10.7 + 0.32 * i, .56, .47, i));
    }
  }
  addBatches(group, assets, decor);
  for (const { asset, x, z, span } of decor) {
    if (asset.includes('stall') || asset.includes('cart') || asset.includes('tree')) obstacles.push({ x, z, radius: span * .40 });
  }

  const astrolabe = createSunObservatory();
  astrolabe.group.position.set(0, getTerrainHeight(0, -13), -13);
  group.add(astrolabe.group);
  updates.push(astrolabe.update);
  obstacles.push({ x: 0, z: -13, radius: 3.8 });

  const cast = [
    { role: 'aurelius', name: 'Archmage Aurelius', title: 'Guardian of the Astrolabe & Guide Wizard', x: 0, z: -9.3, yaw: 0, radius: 4.8 },
    { role: 'blacksmith', name: 'Theron the Smith', title: 'Weaponsmith & Ward Refiner', x: -8.0, z: -5.4, yaw: .59, radius: 3.8 },
    { role: 'herbalist', name: 'Lyra the Herbalist', title: 'Flora Botanist & Potion Brewer', x: 8.2, z: -5.2, yaw: -.62, radius: 3.8 },
    { role: 'scout', name: 'Eldrin the Scout', title: 'Frontier Ranger & Valley Trailhead Guide', x: 5.55, z: 7.45, yaw: 2.6, radius: 3.8 },
  ] as const;
  for (const member of cast) {
    const actor = createTownActor(assets, member.role);
    const position = new THREE.Vector3(member.x, getTerrainHeight(member.x, member.z) + 0.05, member.z);
    actor.group.position.copy(position);
    actor.group.rotation.y = member.yaw;
    group.add(actor.group);
    interactiveNpcs.push({ id: member.role, name: member.name, title: member.title, role: member.role, position,
      interactionRadius: member.radius, meshGroup: actor.group });
    updates.push((dt) => actor.update(dt, 'idle'));
  }

  for (let i = 0; i < 4; i++) {
    const extra = createTownActor(assets, i % 2 === 0 ? 'villagerMale' : 'villagerFemale');
    const distance = 7.1 + i % 2 * 2;
    let phase = i * Math.PI * .5;
    const patrol = (dt: number) => {
      phase += dt * (.14 + .012 * i);
      const x = Math.cos(phase) * distance, z = Math.sin(phase) * distance;
      extra.group.position.set(x, getTerrainHeight(x, z) + 0.065, z);
      extra.group.rotation.y = -phase;
      extra.update(dt, 'walk');
    };
    patrol(0);
    group.add(extra.group);
    updates.push(patrol);
  }
  return { group, astrolabe, interactiveNpcs, obstacles, update: (dt) => updates.forEach((update) => update(dt)) };
}
