import {
  BIOME_LANDMARKS,
  getBrookCenterZ,
  TOWN_GATES,
  VALLEY_ROADS,
  WORLD_PLAYABLE_RADIUS,
  type BiomeLandmark,
} from '../world/SunlitValley';
import type { ProgressionState } from '../rpg/progressionSystem';
import { BOSS_RELIC_NAMES } from '../rpg/bossRelics';
import { folioIcon, LANDMARK_ICONS } from './FolioArt';

export interface MapPoint {
  x: number;
  y: number; // 2D map y corresponds to world z
}

/**
 * Converts world coordinates (x, z) in [-WORLD_PLAYABLE_RADIUS, WORLD_PLAYABLE_RADIUS]
 * into normalized 2D map coordinates in [0, 1].
 */
export function worldToMapNormalized(worldX: number, worldZ: number): { u: number; v: number } {
  const maxR = WORLD_PLAYABLE_RADIUS + 12; // slight padding for margin
  const u = (worldX + maxR) / (maxR * 2);
  const v = (worldZ + maxR) / (maxR * 2);
  return {
    u: Math.max(0, Math.min(1, u)),
    v: Math.max(0, Math.min(1, v)),
  };
}

/**
 * Converts normalized map coordinates [0, 1] back into world coordinates (x, z).
 */
export function mapNormalizedToWorld(u: number, v: number): { x: number; z: number } {
  const maxR = WORLD_PLAYABLE_RADIUS + 12;
  return {
    x: u * (maxR * 2) - maxR,
    z: v * (maxR * 2) - maxR,
  };
}

function toSvgPoints(points: readonly { x: number; z: number }[]): string {
  return points.map(({ x, z }) => {
    const { u, v } = worldToMapNormalized(x, z);
    return `${(u * 1000).toFixed(2)},${(v * 1000).toFixed(2)}`;
  }).join(' ');
}

const brookPoints = toSvgPoints(Array.from({ length: 14 }, (_, i) => {
  const x = -26 + i * 4;
  return { x, z: getBrookCenterZ(x) };
}));
const townRadius = (worldToMapNormalized(0, TOWN_GATES.south.z).v - 0.5) * 1000;
const roadShapes = VALLEY_ROADS.map((road) =>
  `<polyline points="${toSvgPoints(road)}" class="atlas-road" />`,
).join('');

const ATLAS_VIGNETTES = {
  hub: '<path fill="#f4d184" d="M-42 24v-38L0-43l42 29v38Zm30 0V0h24v24Z"/><path d="M-48-11 0-47l48 36M-47 25h94M-26-7v17m52-17v17"/>',
  witch: '<path fill="#96b897" d="M-72 15-48-33l22 48h-46Zm41-12L-3-58 25 3H-31Zm42 13 22-48 23 48H11Z"/><path d="M-48 15v15M-3 3v27m36-14v14"/>',
  lich: '<path fill="#dac393" d="M-55 20h110v9H-55zm8-33v32h19v-32Zm41-10v42h17v-42Zm34 3v39h17v-39Z"/><path d="m-49-13 6-7 12 3m23-8h19m17 4 8 2 8-4"/>',
  dragon: '<path fill="#a9bbc1" d="m-70 23 42-66L-8-9l23-50 58 82Z"/><path fill="#fff3d7" d="m-40-24 12-19 14 25-10-4-7 5Zm45-13 10-22 23 32-15-8-10 5Z"/>',
};

const landmarkIllustrations = BIOME_LANDMARKS.map(({ id, x, z }) => {
  const { u, v } = worldToMapNormalized(x, z);
  return `<g transform="translate(${(u * 1000).toFixed(1)} ${(v * 1000 - 54).toFixed(1)})" class="atlas-engraving">${ATLAS_VIGNETTES[id]}</g>`;
}).join('');

export interface AtlasHandlers {
  onWarp: (landmarkId: 'hub' | 'witch' | 'lich' | 'dragon') => void;
  onClose: () => void;
}

/**
 * InteractiveAtlas: Manages the full-screen fantasy cartographic map of Sunlit Valley.
 */
export class InteractiveAtlas {
  private root: HTMLElement;
  private handlers: AtlasHandlers;
  private selectedLandmark: BiomeLandmark | null = null;
  private isOpen = false;
  private opener: HTMLElement | null = null;

  constructor(handlers: AtlasHandlers, parent?: HTMLElement) {
    this.handlers = handlers;
    this.root = document.createElement('div');
    this.root.id = 'atlas-modal';
    this.root.className = 'modal-backdrop hidden atlas-backdrop';
    this.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const buttons = this.root.querySelectorAll<HTMLButtonElement>('button');
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (document.activeElement !== (event.shiftKey ? first : last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    });
    const mountTarget = parent ?? (typeof document !== 'undefined' && document.body ? document.body : null);
    if (mountTarget && typeof mountTarget.appendChild === 'function') {
      mountTarget.appendChild(this.root);
    }
  }

  public get visible(): boolean {
    return this.isOpen;
  }

  public open(
    playerPos: { x: number; z: number },
    playerYaw: number,
    progression?: ProgressionState,
  ): void {
    if (this.isOpen) return;
    const focused = document.activeElement as HTMLElement | null;
    this.opener = focused !== document.body ? focused : null;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    this.render(playerPos, playerYaw, progression);
    this.root.querySelector<HTMLButtonElement>('#atlas-close-btn')?.focus({ preventScroll: true });
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.add('hidden');
    this.opener?.focus({ preventScroll: true });
    this.opener = null;
    this.handlers.onClose();
  }

  public updatePlayerLive(playerPos: { x: number; z: number }, playerYaw: number): void {
    if (!this.isOpen) return;
    const pin = this.root.querySelector('#atlas-player-pin') as HTMLElement;
    if (!pin) return;
    const { u, v } = worldToMapNormalized(playerPos.x, playerPos.z);
    pin.style.left = `${(u * 100).toFixed(2)}%`;
    pin.style.top = `${(v * 100).toFixed(2)}%`;
    // Rotate heading pointer (yaw in 3D: Math.PI is facing -Z in world)
    const deg = ((playerYaw * 180) / Math.PI + 180) % 360;
    const cone = pin.querySelector('.player-heading-cone') as HTMLElement;
    if (cone) {
      cone.style.transform = `rotate(${deg}deg)`;
    }
  }

  public render(
    playerPos: { x: number; z: number },
    playerYaw: number,
    progression?: ProgressionState,
  ): void {
    const { u: playerU, v: playerV } = worldToMapNormalized(playerPos.x, playerPos.z);
    const headingDeg = ((playerYaw * 180) / Math.PI + 180) % 360;
    const relicAt = (landmark: BiomeLandmark) =>
      landmark.id === 'hub' ? undefined : progression?.bossRelics[landmark.id];

    const landmarkCardsHtml = BIOME_LANDMARKS.map((lm) => {
      const relic = relicAt(lm);
      const pin = relic && !relic.collected ? relic : lm;
      const { u, v } = worldToMapNormalized(pin.x, pin.z);
      const isDefeated = lm.id !== 'hub' && progression?.defeatedBosses.includes(lm.id);
      const pinStatus = relic?.collected ? 'Relic recovered' : relic ? 'Relic to inspect'
        : isDefeated ? 'Vanquished' : '';
      const isSelected = this.selectedLandmark?.id === lm.id;

      return `
        <div class="atlas-pin-wrapper ${isSelected ? 'selected' : ''}"
             data-landmark-id="${lm.id}" data-waypoint="${lm.id}"
             style="left: ${(u * 100).toFixed(2)}%; top: ${(v * 100).toFixed(2)}%;">
          <button class="atlas-pin-btn" aria-label="${lm.name}" aria-pressed="${isSelected}">
            <div class="atlas-pin-icon">
              ${folioIcon(relic && !relic.collected ? 'star' : LANDMARK_ICONS[lm.id])}
            </div>
          </button>
          <div class="atlas-pin-label">
            <span class="pin-title">${lm.name}</span>
            ${pinStatus ? `<span class="pin-status ${relic && !relic.collected ? 'relic-awaiting' : 'vanquished'}">${pinStatus}</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const selected = this.selectedLandmark;
    const selectedRelic = selected && relicAt(selected);
    const coordinates = selectedRelic && !selectedRelic.collected ? selectedRelic : selected;
    const selectedInfoHtml = selected && coordinates
      ? `
        <div class="atlas-detail-card" data-waypoint="${selected.id}">
          <div class="detail-top">
            <span class="detail-crest">${folioIcon(LANDMARK_ICONS[selected.id])}</span>
            <h3 class="detail-name">${selected.name}</h3>
            <span class="detail-subtitle">${selected.id === 'hub' ? 'Celestial Astrolabe gazebo · North terrace'
              : selectedRelic ? `${BOSS_RELIC_NAMES[selected.id]} · ${selectedRelic.collected ? 'Recovered' : 'Ready to inspect'}`
              : selected.subtitle}</span>
          </div>
          <div class="detail-meta">
            <div class="meta-pill">Coordinates: <strong>${Math.round(coordinates.x)}, ${Math.round(coordinates.z)}</strong></div>
            <div class="meta-pill">Elevation: <strong>+${selected.baseHeight.toFixed(1)}m</strong></div>
          </div>
          <div class="detail-actions">
            <button id="atlas-warp-btn" class="adv-btn primary atlas-btn">
              ${folioIcon('arrow')} Fast Travel to ${selected.name}
            </button>
          </div>
        </div>
      `
      : `
        <div class="atlas-detail-card empty">
          <span class="detail-hint">Choose a landmark to see its details and travel there.</span>
        </div>
      `;

    this.root.innerHTML = `
      <div class="atlas-window adventure-modal" role="dialog" aria-modal="true" aria-labelledby="atlas-title">
        <div class="atlas-header">
          <div class="atlas-title-group">
            ${folioIcon('compass')}
            <h2 id="atlas-title" class="atlas-heading">Sunlit Valley Atlas</h2>
          </div>
          <button id="atlas-close-btn" class="circle-btn close-atlas-btn" aria-label="Close Map" title="Close Map (Esc / M)">
            ${folioIcon('close')}
          </button>
        </div>

        <div class="atlas-map-canvas-container">
          <svg class="atlas-svg-backdrop" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <pattern id="atlas-grid" width="50" height="50" patternUnits="userSpaceOnUse">
                <path d="M50 0H0V50" fill="none" stroke="#456479" stroke-width="1" opacity=".24"/>
              </pattern>
              <pattern id="atlas-hatch" width="12" height="12" patternUnits="userSpaceOnUse">
                <path d="m0 12 12-12" stroke="#385968" stroke-width="1" opacity=".24"/>
              </pattern>
            </defs>

            <rect width="1000" height="1000" fill="#f3e4bc"/>
            <rect width="1000" height="1000" fill="url(#atlas-grid)"/>
            <path fill="#d9dcb3" stroke="#7c9381" stroke-width="3"
              d="M500 42C676 39 777 105 867 186c63 58 94 153 92 306 4 165-33 273-116 361-84 89-212 108-350 107-151 2-285-28-361-116C64 760 38 648 39 507 35 330 76 206 164 139 253 70 359 44 500 42Z"/>
            <path fill="url(#atlas-hatch)" stroke="#77928a" stroke-width="2"
              d="M86 352c55-128 128-161 226-171 73-7 84 59 27 105-70 55-91 129-200 135-45 2-74-21-53-69Zm589-131c38-39 95-36 135 17 29 40 72 98 47 155-23 49-110 31-150-16-47-56-94-97-32-156ZM129 678c44-44 105-19 149 39 45 60 105 55 155 128s-14 81-93 75c-112-10-187-79-216-161-13-32-17-58 5-81Zm562 159c40-72 107-169 171-136 51 26 14 96-58 156-53 44-160 64-113-20Z"/>
            <rect x="19" y="19" width="962" height="962" rx="14" fill="none" stroke="#a77e4a" stroke-width="3"/>
            <circle cx="500" cy="500" r="${townRadius}" fill="#e8cca0" stroke="#aa784d" stroke-width="5" stroke-dasharray="15 5"/>
            ${roadShapes}
            <polyline points="${brookPoints}" fill="none" stroke="#57918f" stroke-width="9" stroke-linecap="round"/>
            <polyline points="${brookPoints}" fill="none" stroke="#e4f3da" stroke-width="2" stroke-linecap="round"/>
            ${landmarkIllustrations}
            <g class="atlas-compass-rose" transform="translate(110 125)">
              <circle r="50" fill="#f9ebc3" stroke="#52696c" stroke-width="2"/>
              <circle r="41" fill="none" stroke="#52696c" stroke-width="1" stroke-dasharray="2 6"/>
              <path d="M0-40 9-9l31 9-31 9-9 31-9-31-31-9 31-9Z" fill="#395b69" stroke="#385968"/>
              <path d="M0-40v40l9-9ZM40 0H0l9 9ZM0 40V0l-9 9ZM-40 0H0l-9-9Z" fill="#c5974a"/>
              <text x="0" y="-58" text-anchor="middle">N</text>
            </g>
          </svg>

          <!-- Interactive Landmark Pins -->
          <div class="atlas-pins-layer">
            ${landmarkCardsHtml}
          </div>

          <!-- Real-Time Player GPS Beacon Pin -->
          <div id="atlas-player-pin" class="atlas-player-pin" style="left: ${(playerU * 100).toFixed(2)}%; top: ${(playerV * 100).toFixed(2)}%;">
            <div class="player-heading-cone" style="transform: rotate(${headingDeg}deg);"></div>
            <div class="player-beacon-core"></div>
            <span class="player-beacon-label">YOU</span>
          </div>
        </div>

        <div class="atlas-footer-panel">
          ${selectedInfoHtml}
        </div>
      </div>
    `;

    // Event Bindings
    this.root.querySelector('#atlas-close-btn')?.addEventListener('click', () => {
      this.close();
    });

    this.root.querySelectorAll('[data-landmark-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-landmark-id');
        this.selectedLandmark = BIOME_LANDMARKS.find((lm) => lm.id === id) ?? null;
        const scrollTop = this.root.querySelector('.atlas-window')?.scrollTop ?? 0;
        this.render(playerPos, playerYaw, progression);
        const panel = this.root.querySelector<HTMLElement>('.atlas-window');
        if (panel) panel.scrollTop = scrollTop;
        this.root.querySelector<HTMLButtonElement>('.atlas-pin-wrapper.selected .atlas-pin-btn')?.focus({ preventScroll: true });
      });
    });

    this.root.querySelector('#atlas-warp-btn')?.addEventListener('click', () => {
      if (this.selectedLandmark) {
        const targetId = this.selectedLandmark.id;
        this.close();
        this.handlers.onWarp(targetId);
      }
    });
  }
}
