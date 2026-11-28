import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const assetNames = [
  'town/wall-wood', 'town/wall-wood-door', 'town/wall-wood-window-shutters', 'town/roof-gable',
  'town/roof-high-gable', 'town/fountain-round', 'town/lantern', 'town/stall-green', 'town/stall-red',
  'town/cart-high', 'town/hedge', 'town/tree-high-round', 'town/tree-crooked', 'town/chimney',
  'castle/wall', 'castle/tower-square-base-border', 'castle/tower-square-mid-windows',
  'castle/tower-square-top-roof-rounded', 'castle/tower-square-arch', 'castle/flag-wide',
  'castle/bridge-straight', 'castle/wall-pillar',
  'food/bread', 'food/apple', 'food/barrel', 'food/cheese',
  'forest/tree', 'forest/tree-high', 'forest/rocks-low', 'forest/tent', 'forest/plant', 'forest/stones',
  'nature/cliff_large_stone', 'nature/cliff_diagonal_stone', 'nature/rock_largeA',
  'nature/tree_oak', 'nature/tree_pineTallA', 'nature/flower_purpleA', 'nature/mushroom_redGroup', 'nature/plant_bushDetailed',
  'arena/column-damaged', 'arena/banner', 'arena/statue',
  'dungeon/column', 'dungeon/rocks', 'dungeon/barrel', 'dungeon/wall-opening',
  'cave/gate-rock', 'cave/template-detail', 'graveyard/urn-round', 'graveyard/pillar-obelisk',
  'people/character-knight', 'people/character-female-a', 'people/character-female-b',
  'people/character-male-a', 'people/character-male-b', 'people/character-male-c', 'people/character-male-d',
  'people/weapon-sword', 'people/weapon-bow', 'people/shield-round',
] as const;

export type StorybookAsset = (typeof assetNames)[number];

interface ArtModel {
  readonly scene: THREE.Group;
  readonly animations: THREE.AnimationClip[];
}

export interface StorybookAssets {
  get(name: StorybookAsset): ArtModel;
}

export async function loadStorybookArt(base = import.meta.env.BASE_URL, resolveAsset?: (url: string) => string): Promise<StorybookAssets> {
  const manager = new THREE.LoadingManager();
  if (resolveAsset) manager.setURLModifier(resolveAsset);
  const loader = new GLTFLoader(manager);
  const models = new Map(await Promise.all(assetNames.map(async (name) =>
    [name, await loader.loadAsync(base + 'models/' + name + '.glb')] as const,
  )));
  return {
    get(name) {
      const asset = models.get(name);
      if (!asset) throw new Error('Missing model ' + name);
      return asset;
    },
  };
}

const sourceBounds = new WeakMap<THREE.Object3D, THREE.Box3>();
export function modelBounds(source: THREE.Object3D): THREE.Box3 {
  let bounds = sourceBounds.get(source);
  if (!bounds) {
    source.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(source);
    sourceBounds.set(source, bounds);
  }
  return bounds;
}

export function fitScenery(bounds: THREE.Box3, x: number, y: number, z: number, yaw: number, footprint: number, height: number): THREE.Matrix4 {
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const cos = Math.abs(Math.cos(yaw));
  const sin = Math.abs(Math.sin(yaw));
  const scale = footprint / Math.max(cos * size.x + sin * size.z, sin * size.x + cos * size.z, 0.0001);
  return new THREE.Matrix4()
    .compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw),
      new THREE.Vector3(scale, height / Math.max(size.y, 0.0001), scale))
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z));
}

/** Assemble modular kits to exact wall, roof, and footing dimensions. */
export function panel(assets: StorybookAssets, name: StorybookAsset, x: number, y: number, z: number,
  width: number, height: number, depth: number, yaw = 0): THREE.Group {
  const source = assets.get(name).scene;
  const bounds = modelBounds(source);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const model = source.clone();
  model.scale.set(width / Math.max(size.x, 0.001), height / Math.max(size.y, 0.001), depth / Math.max(size.z, 0.001));
  model.position.set(-center.x * model.scale.x, -bounds.min.y * model.scale.y, -center.z * model.scale.z);
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  node.rotation.y = yaw;
  node.add(model);
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    part.castShadow = part.receiveShadow = true;
  });
  return node;
}

export interface LandmarkPlacement {
  asset: StorybookAsset;
  x: number;
  y: number;
  z: number;
  span: number;
  height: number;
  yaw?: number;
}

export function addBatches(group: THREE.Group, assets: StorybookAssets, placements: LandmarkPlacement[]): void {
  const batches = new Map<StorybookAsset, LandmarkPlacement[]>();
  for (const place of placements) {
    const batch = batches.get(place.asset);
    if (batch) batch.push(place);
    else batches.set(place.asset, [place]);
  }
  for (const [asset, positions] of batches) {
    const { scene } = assets.get(asset);
    const bounds = modelBounds(scene);
    const matrices = positions.map(({ x, y, z, yaw = 0, span, height }) =>
      fitScenery(bounds, x, y, z, yaw, span, height));
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const batch = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
      batch.name = asset;
      matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix.clone().multiply(part.matrixWorld)));
      batch.computeBoundingSphere();
      batch.castShadow = positions.some((place) => place.height >= 1);
      batch.receiveShadow = true;
      group.add(batch);
    });
  }
}

export interface Figure {
  readonly group: THREE.Group;
  readonly anatomy: THREE.Object3D;
  readonly scale: number;
  update(dt: number, pose: string): void;
}

export function createFigure(assets: StorybookAssets, name: StorybookAsset, height: number, tint: number): Figure {
  const model = assets.get(name);
  const anatomy = clone(model.scene);
  const bounds = new THREE.Box3().setFromObject(anatomy);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = height / Math.max(size.y, 0.0001);
  const middle = bounds.getCenter(new THREE.Vector3());
  anatomy.scale.setScalar(scale);
  anatomy.position.set(-middle.x * scale, -bounds.min.y * scale, -middle.z * scale);
  const wearableTint = new THREE.Color(tint);
  anatomy.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    if (part.name === 'body-mesh' && part.material instanceof THREE.MeshStandardMaterial) {
      const dyed = part.material.clone();
      dyed.color.lerp(wearableTint, 0.38);
      dyed.roughness = 0.8;
      part.material = dyed;
    }
    part.castShadow = true;
    part.receiveShadow = true;
  });
  const group = new THREE.Group();
  group.add(anatomy);
  const mixer = new THREE.AnimationMixer(anatomy);
  const clips = new Map(model.animations.map((clip) => [clip.name, clip]));
  let active: THREE.AnimationAction | undefined;
  return {
    group, anatomy, scale,
    update(dt, pose) {
      const clip = clips.get(pose) ?? clips.get('idle');
      if (!clip) return;
      const next = mixer.clipAction(clip);
      if (active !== next) {
        active?.fadeOut(0.12);
        next.reset();
        if (pose === 'attack-melee-right' || pose === 'holding-right-shoot') {
          next.setLoop(THREE.LoopOnce, 1).setDuration(0.25);
          next.clampWhenFinished = true;
        }
        next.fadeIn(0.1).play();
        active = next;
      }
      mixer.update(dt);
    },
  };
}
