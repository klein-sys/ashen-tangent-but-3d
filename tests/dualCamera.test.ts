import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DualCameraController, type CameraObstacle } from '../src/camera/DualCameraController';

const player = new Vector3(0, 0, 4);

function settle(controller: DualCameraController, camera: PerspectiveCamera, obstacles: CameraObstacle[] = [],
  target: Vector3 | null = null, largeTarget = false): void {
  for (let i = 0; i < 90; i++) controller.update(camera, player, target, 1 / 60, 1 / 60, 0, obstacles, largeTarget);
}

describe('third-person camera clearance and dragon framing', () => {
  it('brings the camera in around walls and extends again when the view clears', () => {
    const controller = new DualCameraController();
    const camera = new PerspectiveCamera(60);
    controller.resetSmoothing(player, 0);
    const wall = { x: 0, z: 7.5, radius: 1.1, height: 4 };
    settle(controller, camera, [wall]);
    expect(camera.position.z).toBeLessThan(wall.z - wall.radius);
    settle(controller, camera);
    expect(camera.position.z).toBeGreaterThan(10);
  });

  it('looks over low props and keeps the close first-person view intact', () => {
    const controller = new DualCameraController();
    const camera = new PerspectiveCamera(60);
    const low = { x: 0, z: 7.5, radius: 1.1, height: 1.28 };
    settle(controller, camera, [low]);
    expect(camera.position.z).toBeGreaterThan(10);
    controller.togglePov();
    settle(controller, camera, [low]);
    expect(camera.position.z).toBeCloseTo(player.z, 2);
    expect(camera.fov).toBeCloseTo(60, 1);
  });

  it('widens lock-on framing for a dragon on a narrow screen', () => {
    const controller = new DualCameraController();
    const camera = new PerspectiveCamera(60, .55);
    controller.lockedOn = true;
    const target = new Vector3(0, 6, -8);
    settle(controller, camera, [], target, true);
    expect(camera.fov).toBeGreaterThan(72);
    expect(camera.position.z).toBeGreaterThan(13);
    expect(target.clone().project(camera).y).toBeLessThan(.65);
  });
});
