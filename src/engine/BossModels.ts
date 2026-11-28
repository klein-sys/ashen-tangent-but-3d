import * as THREE from 'three';
import type { BossPhase } from '../bosses/bossAI';
import { BOSS_CONFIGS, type BossId } from '../bosses/bossDefinitions';
import { buildDragon, buildLich, buildWitch } from './GuardianSculpts';
import { createWardShellMaterial } from './Shaders';

export interface BossAnimContext {
  /** Monotonic seconds. */
  readonly time: number;
  readonly phase: BossPhase;
  readonly theta: number;
  /** |f′(θ)| of the active wave, used to intensify effects. */
  readonly slope: number;
  /** Optional eye closure for authored dragon shots, from open (0) to shut (1). */
  readonly eyeClosure?: number;
}

export interface BossRig {
  readonly root: THREE.Group;
  readonly bodyGroup: THREE.Group;
  readonly wardMesh: THREE.Mesh;
  readonly wardMat: THREE.ShaderMaterial;
  readonly orbitParts: THREE.Object3D[];
  readonly wingLeft?: THREE.Object3D;
  readonly wingRight?: THREE.Object3D;
  readonly tailSegments?: THREE.Object3D[];
  readonly neckSegments?: THREE.Object3D[];
  readonly veilRibbons?: THREE.Object3D[];
  readonly coreMesh: THREE.Mesh;
  /** Phase-driven secondary animation; call every frame after the engine drives the rig. */
  readonly animate: (dt: number, ctx: BossAnimContext) => void;
}

export interface BossBuild {
  readonly coreMesh: THREE.Mesh;
  readonly orbitParts: THREE.Object3D[];
  readonly veilRibbons?: THREE.Object3D[];
  readonly wingLeft?: THREE.Object3D;
  readonly wingRight?: THREE.Object3D;
  readonly tailSegments?: THREE.Object3D[];
  readonly neckSegments?: THREE.Object3D[];
  readonly animate: (dt: number, ctx: BossAnimContext) => void;
}

const guardianBuilders = {
  witch: buildWitch,
  lich: buildLich,
  dragon: buildDragon,
};

export function createBossModel(id: BossId): BossRig {
  const cfg = BOSS_CONFIGS[id];
  const root = new THREE.Group();
  root.name = `boss_${id}`;
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const build = guardianBuilders[id](bodyGroup);
  build.coreMesh.name = `${id}_core`;

  // Crystalline Phase Ward Barrier
  const wardMat = createWardShellMaterial(cfg.accentColor);
  const wardMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 2), wardMat);
  wardMesh.position.y = 2.25;
  wardMesh.visible = false;
  root.add(wardMesh);

  // Pose once so the rig never renders in its unposed bind state.
  build.animate(0, { time: 0, phase: 'IDLE_GUARD', theta: 0, slope: 0 });

  return {
    root,
    bodyGroup,
    wardMesh,
    wardMat,
    orbitParts: build.orbitParts,
    wingLeft: build.wingLeft,
    wingRight: build.wingRight,
    tailSegments: build.tailSegments ?? [],
    neckSegments: build.neckSegments ?? [],
    veilRibbons: build.veilRibbons ?? [],
    coreMesh: build.coreMesh,
    // Sanitise frame time once here so every boss's smoothing stays finite on hitches or bad input.
    animate: (dt, ctx) => {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
      build.animate(step, {
        time: Number.isFinite(ctx.time) ? ctx.time : 0,
        phase: ctx.phase,
        theta: Number.isFinite(ctx.theta) ? ctx.theta : 0,
        slope: Number.isFinite(ctx.slope) ? Math.min(ctx.slope, 50) : 0,
        eyeClosure: Number.isFinite(ctx.eyeClosure) ? ctx.eyeClosure : undefined,
      });
    },
  };
}
