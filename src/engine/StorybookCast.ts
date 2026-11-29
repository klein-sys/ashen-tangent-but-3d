import * as THREE from 'three';
import { createFigure, panel, type Figure, type StorybookAsset, type StorybookAssets } from './StorybookArt';
import { sweepGeometry, v3 } from './SculptKit';
import { evaluateExactDerivative, evaluateTrig } from '../math/trigDerivatives';
import type { TangentArcVisual } from './ProceduralModels';

type Villager = 'aurelius' | 'blacksmith' | 'herbalist' | 'scout' | 'villagerMale' | 'villagerFemale';
const wardrobes: Record<Villager, readonly [StorybookAsset, number, number]> = {
  aurelius: ['people/character-male-a', 1.84, 0x467bb3],
  blacksmith: ['people/character-male-b', 1.85, 0x99634f],
  herbalist: ['people/character-female-b', 1.69, 0x8ca26b],
  scout: ['people/character-male-d', 1.78, 0x578b71],
  villagerMale: ['people/character-male-c', 1.73, 0xbf8e5c],
  villagerFemale: ['people/character-female-a', 1.67, 0xab6087],
};

function craft(geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const product = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: .81 }));
  product.castShadow = true;
  product.receiveShadow = true;
  return product;
}

function narrowShaft(color: number, length: number, bend: number): THREE.Mesh {
  return craft(sweepGeometry([v3(0,0,0), v3(bend, length * .62, 0), v3(0,length,0)], 7, {
    radial: 5, radius: (t) => .012 - .003 * t, capStart: true, capEnd: true,
  }), color);
}

export function createTownActor(assets: StorybookAssets, role: Villager): Figure {
  const [model, height, tint] = wardrobes[role];
  const figure = createFigure(assets, model, height, tint);
  figure.group.name = 'storybook-' + role;
  const head = figure.anatomy.getObjectByName('head');
  const torso = figure.anatomy.getObjectByName('torso');
  const hand = figure.anatomy.getObjectByName('arm-right');

  if (role === 'aurelius' && head && hand) {
    const crown = craft(sweepGeometry([v3(0,.303,0), v3(-.018,.382,0), v3(.028,.466,-.038), v3(.106,.516,-.074)], 10, {
      radial: 9, radius: (t) => .198 * ((1 - t)**1.15) + .006, capEnd: true,
    }), 0x274d85);
    const brim = craft(new THREE.CylinderGeometry(.246,.24,.026,15), 0xbd9241);
    brim.position.y = .299;
    const beard = craft(sweepGeometry([v3(0,.074,.153), v3(.005,.022,.175), v3(.021,-.061,.127)], 8, {
      radial: 8, radius: (t) => .09 * (1 - .88*t), scaleY: () => .53, capEnd: true,
    }), 0xece3d0);
    head.add(crown, brim, beard);
    const wand = narrowShaft(0x8b5c40, .64, .022);
    wand.position.set(-.073,-.28,.099);
    const tip = craft(new THREE.OctahedronGeometry(.039), 0x8bd3dc);
    tip.position.y = .65;
    wand.add(tip);
    hand.add(wand);
  }
  if (torso && role !== 'villagerFemale' && role !== 'villagerMale') {
    const shapes = {
      aurelius: [0x376298, 0xe8bc61],
      blacksmith: [0x724331, 0xead2b4],
      herbalist: [0x6d8760, 0xf0dea8],
      scout: [0x355c51, 0xdeac59],
    }[role];
    const wrap = craft(sweepGeometry([v3(-.069,.132,.05), v3(-.03,.082,.09), v3(.042,.054,.095),
      v3(.075,.012,.056)], 9, { radial: 6, radius: (t) => .023 - .015 * t, scaleY: () => .37 }), shapes[0]);
    torso.add(wrap);
    const pin = craft(new THREE.OctahedronGeometry(.017), shapes[1]);
    pin.position.set(.035,.067,.099);
    torso.add(pin);
  }
  if (hand && role === 'blacksmith') {
    const handle = narrowShaft(0x884f38, .22, .005);
    handle.position.set(-.008,-.1,.066);
    handle.rotation.z = -.52;
    const metal = craft(new THREE.DodecahedronGeometry(.048, 0), 0x667d88);
    metal.scale.set(1.35,.58,.71);
    metal.position.y = .208;
    handle.add(metal);
    hand.add(handle);
  }
  if (hand && role === 'scout') {
    hand.add(panel(assets, 'people/weapon-bow', 0, -.22, .047, .10, .26, .04, Math.PI / 2));
  }
  if (hand && role === 'herbalist') {
    const bloom = craft(new THREE.IcosahedronGeometry(.032), 0xf4a9c7);
    bloom.position.set(.008,-.072,.085);
    bloom.scale.set(1.25,.72,1);
    hand.add(bloom);
  }
  return figure;
}

export function createStorybookPlayer(assets: StorybookAssets) {
  const figure = createFigure(assets, 'people/character-knight', 1.82, 0x386686);
  const root = new THREE.Group();
  const bodyMeshGroup = figure.group;
  bodyMeshGroup.name = 'sunlit-spellblade';
  root.add(bodyMeshGroup);

  const cloth = craft(sweepGeometry([
    v3(0,.14,-.058), v3(0,.077,-.081), v3(.014,-.027,-.102), v3(.035,-.074,-.128),
  ], 9, { radial: 7, radius: (t) => .037 + .04 * t, scaleY: () => .29, up: v3(0,0,1), capEnd: true }), 0x3a7e9c);
  figure.anatomy.getObjectByName('torso')?.add(cloth);
  const forgeLight = new THREE.MeshStandardMaterial({ color: 0x8de2dc, emissive: 0x87d8dd, emissiveIntensity: .8, roughness: .52 });
  const bladePivot = new THREE.Group();
  const hand = figure.anatomy.getObjectByName('arm-right') ?? figure.anatomy;
  const grip = new THREE.Group();
  grip.name = 'spellblade-right-hand';
  // The Kenney arm joint is at the shoulder. The glove sits outboard in bind pose.
  grip.position.set(-.228, -.032, .065);
  grip.rotation.set(.83, -.12, .23);
  grip.scale.setScalar(1/figure.scale);
  hand.add(grip);
  grip.add(bladePivot);
  const sword = assets.get('people/weapon-sword').scene.clone();
  const swordScale = 2.45;
  // The handle occupies y=-.078 to 0 in the source model, with the blade along +Y.
  sword.position.y = .038 * swordScale;
  sword.scale.setScalar(swordScale);
  sword.traverse((part) => {
    if (part instanceof THREE.Mesh) part.castShadow = part.receiveShadow = true;
  });
  bladePivot.add(sword);
  const medallion = new THREE.Group();
  medallion.name = 'spellblade-back-sigil';
  medallion.position.set(0, .067, -.151);
  medallion.rotation.y = Math.PI;
  const wheel = craft(new THREE.TorusGeometry(.077, .009, 5, 8), 0xc3964f);
  const needle = new THREE.Mesh(new THREE.OctahedronGeometry(.031), forgeLight);
  needle.scale.set(.72,1.8,.35);
  needle.position.z = .012;
  const backing = craft(new THREE.CircleGeometry(.078, 8), 0x263b58);
  medallion.add(backing, wheel, needle);
  figure.anatomy.getObjectByName('torso')?.add(medallion);

  const firstPersonBlade = new THREE.Group();
  firstPersonBlade.name = 'sunlit-first-person-gear';
  const blade = panel(assets, 'people/weapon-sword', 0.34,-.50,-.66,.22,.99,.11);
  blade.rotation.set(-.54,.21,.30);
  firstPersonBlade.add(blade);
  const offhand = panel(assets, 'people/shield-round', -.37,-.35,-.58,.30,.30,.135);
  offhand.rotation.y = -.4;
  firstPersonBlade.add(offhand);
  const mark = new THREE.Mesh(new THREE.TorusGeometry(.1,.012,6,8),forgeLight);
  mark.position.set(-.37,-.2,-.498);
  firstPersonBlade.add(mark);
  firstPersonBlade.visible = false;
  let time = 0;
  return {
    root, bodyMeshGroup, bladePivot, firstPersonBlade,
    setFirstPersonHidden(first: boolean) { bodyMeshGroup.visible = !first; firstPersonBlade.visible = first; },
    setSigilAccent(color: string) { forgeLight.color.set(color); forgeLight.emissive.set(color); },
    update(dt: number, pose: string) {
      time += dt;
      figure.update(dt, pose);
      needle.rotation.z = time * 1.15;
      mark.rotation.z = -time * 1.62;
      cloth.rotation.x = Math.sin(time * 2.2) * 0.15 + (pose === 'sprint' ? -.26 : 0);
    },
  };
}

export function createStorybookTangent(): TangentArcVisual {
  const group = new THREE.Group();
  const vertices = new THREE.BufferAttribute(new Float32Array(120 * 3), 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', vertices);
  const wave = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x8dcddd }));
  wave.frustumCulled = false;
  group.add(wave);
  const pointer = new THREE.Mesh(new THREE.CylinderGeometry(.051,.051,1,6), new THREE.MeshBasicMaterial({ color: 0xffcd75 }));
  group.add(pointer);
  const charm = new THREE.Mesh(new THREE.TorusGeometry(.24,.042,5,7),new THREE.MeshBasicMaterial({ color: 0xffe6b0 }));
  group.add(charm);
  const yAxis = new THREE.Vector3(0,1,0);
  return {
    group,
    updateCurve(fn, theta, origin, accent, segments) {
      const count = THREE.MathUtils.clamp(segments,20,120);
      const sample = (t: number) => THREE.MathUtils.clamp(evaluateTrig(fn, theta + t).value * .34,-2.6,2.6);
      for (let i = 0; i < count; i++) {
        const t = (i / (count - 1) - .5) * Math.PI * 1.5;
        vertices.setXYZ(i,origin.x+t*1.85,origin.y+4.85+sample(t),origin.z);
      }
      vertices.needsUpdate = true;
      geometry.setDrawRange(0,count);
      wave.material.color.setHex(accent);
      charm.position.set(origin.x,origin.y+4.85+sample(0),origin.z);
      charm.rotation.z += .045;
      const slope = THREE.MathUtils.clamp(evaluateExactDerivative(fn, theta).value,-4,4);
      const direction = new THREE.Vector3(2.3,slope*.68*(1.15/1.85),0);
      pointer.position.copy(charm.position);
      pointer.scale.y = direction.length();
      pointer.quaternion.setFromUnitVectors(yAxis,direction.normalize());
    },
  };
}
