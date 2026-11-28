import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { StorybookAssets } from '../src/engine/StorybookArt';
import { createStorybookArena, createStorybookHaven } from '../src/engine/StorybookWorld';
import { getTerrainHeight, LANDMARK_BY_ID, TOWN_GATES } from '../src/world/SunlitValley';

function fixtures(): StorybookAssets {
  const scene = new Group();
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  mesh.position.y = 0.5;
  scene.add(mesh);
  return { get: () => ({ scene, animations: [] }) };
}

describe('replaced Sunlit Valley scenery', () => {
  it('keeps the shrine and role interactions while using a new village scene', () => {
    const town = createStorybookHaven(fixtures());
    expect(town.group.name).toBe('sunlit-haven-village');
    expect(town.astrolabe.group.position.z).toBe(-13);
    expect(town.interactiveNpcs.map((npc) => npc.role)).toEqual(['aurelius', 'blacksmith', 'herbalist', 'scout']);
    for (const gate of Object.values(TOWN_GATES)) {
      expect(town.obstacles.some((o) => Math.hypot(o.x - gate.x, o.z - gate.z) < o.radius + 0.9)).toBe(false);
    }
    expect(town.group.getObjectByName('cottage_root')).toBeUndefined();
  });

  it('draws traversable terrain and keeps the four gameplay waypoints at the established locations', () => {
    const world = createStorybookArena(fixtures());
    expect(world.terrainMesh.name).toBe('sunlit-valley-ground');
    const bounds = new Box3().setFromObject(world.terrainMesh);
    expect(bounds.containsPoint(new Vector3(0, getTerrainHeight(0, 0), 0))).toBe(true);
    for (const item of world.waypoints) {
      const mark = LANDMARK_BY_ID[item.id];
      expect(Math.hypot(item.position.x - mark.x, item.position.z - mark.z)).toBeLessThan(12);
    }
    expect(world.waypoints.map((item) => item.id)).toEqual(['hub', 'witch', 'lich', 'dragon']);
  });
});
