import * as THREE from 'three';
import { getTerrainHeight, WORLD_PLAYABLE_RADIUS } from '../world/SunlitValley';

export type CameraPOV = 'third' | 'first';

export interface CameraObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height?: number;
}

export class DualCameraController {
  public pov: CameraPOV = 'third';
  public yaw = 0; // radians around Y
  public pitch = 0.22; // radians looking slightly down in 3rd POV
  public lockedOn = false;

  private povBlend = 0; // 0 = 3rd person, 1 = 1st person
  private trauma = 0;
  private shakeClock = 0;
  private readonly smoothedPos = new THREE.Vector3(0, 3.5, 16);
  private readonly smoothedLook = new THREE.Vector3(0, 1.5, 4);
  private readonly shakeOffset = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();
  private orbitLimit = 1;

  public togglePov(): CameraPOV {
    this.pov = this.pov === 'third' ? 'first' : 'third';
    return this.pov;
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  public resetSmoothing(playerPos: THREE.Vector3, yaw: number): void {
    this.yaw = yaw;
    this.orbitLimit = 1;
    const backX = Math.sin(yaw);
    const backZ = Math.cos(yaw);
    this.smoothedPos.set(playerPos.x + backX * 6.5, playerPos.y + 3.2, playerPos.z + backZ * 6.5);
    this.smoothedLook.set(playerPos.x - backX * 4, playerPos.y + 1.5, playerPos.z - backZ * 4);
  }

  private clearArmFraction(cameraEnd: THREE.Vector3, obstacles: readonly CameraObstacle[]): number {
    const arm = this.arm.subVectors(cameraEnd, this.pivot);
    const flatLength = Math.hypot(arm.x, arm.z);
    if (flatLength < .01) return 1;
    const ux = arm.x / flatLength, uz = arm.z / flatLength;
    let limit = 1;
    for (const obstacle of obstacles) {
      if (obstacle.height === undefined) continue;
      const dx = obstacle.x - this.pivot.x, dz = obstacle.z - this.pivot.z;
      const d = dx * ux + dz * uz;
      const side = dx * uz - dz * ux;
      const radius = obstacle.radius + .24;
      if (d < 0 || d - radius >= flatLength * limit || Math.abs(side) >= radius) continue;
      const inset = Math.sqrt(radius * radius - side * side);
      const enter = Math.max(0, (d - inset) / flatLength);
      const exit = Math.min(limit, (d + inset) / flatLength);
      if (exit <= enter || (enter === 0 && d < inset * .6)) continue;
      const top = getTerrainHeight(obstacle.x, obstacle.z) + obstacle.height + .18;
      if (this.pivot.y + arm.y * enter <= top) limit = enter;
      else if (arm.y < 0 && this.pivot.y + arm.y * exit <= top) limit = (top - this.pivot.y) / arm.y;
    }
    return limit;
  }

  public applyLookDelta(dx: number, dy: number, sensitivity: number): void {
    const scale = 0.0028 * sensitivity;
    this.yaw -= dx * scale;
    const minPitch = this.pov === 'first' ? -1.3 : -0.42;
    const maxPitch = this.pov === 'first' ? 1.3 : 1.05;
    this.pitch = Math.max(minPitch, Math.min(maxPitch, this.pitch + dy * scale));
  }

  public getForwardXZ(out: THREE.Vector2): void {
    out.set(-Math.sin(this.yaw), -Math.cos(this.yaw)).normalize();
  }

  public getRightXZ(out: THREE.Vector2): void {
    out.set(Math.cos(this.yaw), -Math.sin(this.yaw)).normalize();
  }

  public update(
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    lockTarget: THREE.Vector3 | null,
    dt: number,
    realDt: number,
    shakeStrength: number,
    obstacles: readonly CameraObstacle[] = [],
    largeTarget = false,
  ): void {
    const framing = this.lockedOn && lockTarget ? lockTarget : null;
    if (framing) {
      const toX = framing.x - playerPos.x;
      const toZ = framing.z - playerPos.z;
      const targetYaw = Math.atan2(-toX, -toZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const steer = 1 - Math.exp(-9 * dt);
      this.yaw += diff * steer;
    }

    const targetBlend = this.pov === 'first' ? 1 : 0;
    this.povBlend += (targetBlend - this.povBlend) * (1 - Math.exp(-14 * dt));

    const wideFraming = !!framing && largeTarget;
    const orbitDist = wideFraming ? (camera.aspect < 1 ? 10.0 : 8.4) : 6.5;
    const shoulderOffset = 0.72;
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);

    const backX = Math.sin(this.yaw) * cosPitch;
    const backY = sinPitch;
    const backZ = Math.cos(this.yaw) * cosPitch;

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const thirdPos = new THREE.Vector3(
      playerPos.x + backX * orbitDist + rightX * shoulderOffset,
      playerPos.y + 1.9 + backY * orbitDist + (wideFraming ? .88 : 0),
      playerPos.z + backZ * orbitDist + rightZ * shoulderOffset,
    );

    // Soft open-world valley edge clamp
    const radialDist = Math.hypot(thirdPos.x, thirdPos.z);
    const maxCamR = WORLD_PLAYABLE_RADIUS + 4;
    if (radialDist > maxCamR) {
      const s = maxCamR / radialDist;
      thirdPos.x *= s;
      thirdPos.z *= s;
    }

    // Never dip camera below rolling meadow terrain
    const groundUnderCam = getTerrainHeight(thirdPos.x, thirdPos.z);
    if (thirdPos.y < groundUnderCam + 0.85) {
      thirdPos.y = groundUnderCam + 0.85;
    }

    const thirdLook =
      framing
        ? new THREE.Vector3(
            THREE.MathUtils.lerp(playerPos.x, framing.x, wideFraming ? .66 : .5),
            THREE.MathUtils.lerp(playerPos.y + 1.7, Math.max(playerPos.y + 1.7, framing.y), wideFraming ? .66 : .5),
            THREE.MathUtils.lerp(playerPos.z, framing.z, wideFraming ? .66 : .5),
          )
        : new THREE.Vector3(
            playerPos.x - Math.sin(this.yaw) * 4.5 + rightX * 0.35,
            playerPos.y + 1.48 - sinPitch * 2.2,
            playerPos.z - Math.cos(this.yaw) * 4.5 + rightZ * 0.35,
          );

    const firstPos = new THREE.Vector3(playerPos.x, playerPos.y + 1.66, playerPos.z);
    const firstLook = new THREE.Vector3(
      firstPos.x - Math.sin(this.yaw) * cosPitch * 10,
      firstPos.y - sinPitch * 10,
      firstPos.z - Math.cos(this.yaw) * cosPitch * 10,
    );

    this.pivot.copy(firstPos);
    const clear = this.clearArmFraction(thirdPos, obstacles);
    this.orbitLimit = Math.min(clear, THREE.MathUtils.lerp(this.orbitLimit, clear, 1 - Math.exp(-5 * dt)));
    thirdPos.lerp(this.pivot, 1 - this.orbitLimit);
    const desiredPos = thirdPos.lerp(firstPos, this.povBlend);
    const desiredLook = thirdLook.lerp(firstLook, this.povBlend);

    const rate = 12 + this.povBlend * 22;
    const alpha = 1 - Math.exp(-rate * dt);
    this.smoothedPos.lerp(desiredPos, alpha);
    this.smoothedLook.lerp(desiredLook, alpha);
    const fov = THREE.MathUtils.lerp(60, camera.aspect < 1 ? 75 : 69, wideFraming ? 1 - this.povBlend : 0);
    if (Math.abs(camera.fov - fov) > .05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, fov, alpha);
      camera.updateProjectionMatrix();
    }

    // Trauma-based screen shake decaying in real time (survives hit-stop)
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 1.5 * realDt);
      this.shakeClock += realDt * 34;
      const mag = this.trauma * this.trauma * 0.28 * shakeStrength;
      this.shakeOffset.set(
        Math.sin(this.shakeClock * 1.7) * mag,
        Math.cos(this.shakeClock * 2.3) * mag * 0.75,
        Math.sin(this.shakeClock * 1.1) * mag * 0.5,
      );
    } else {
      this.shakeOffset.set(0, 0, 0);
    }

    camera.position.copy(this.smoothedPos).add(this.shakeOffset);
    const safe = this.clearArmFraction(camera.position, obstacles);
    if (safe < 1) camera.position.lerp(this.pivot, 1 - safe);
    camera.lookAt(this.smoothedLook);
  }
}
