import { DERIVATIVE_SIGILS, type DerivativeSigilId } from '../math/trigDerivatives';
import { ActionBuffer, applyRadialDeadzone, type GameAction } from './inputMath';

export interface InputCallbacks {
  onSelectSigil: (sigil: DerivativeSigilId) => void;
  onToggleSigils: () => void;
  onToggleDev: () => void;
  onTogglePause: () => void;
  onToggleMap?: () => void;
  onFirstUserGesture: () => void;
  onCameraInputChange?: () => void;
}

export class InputManager {
  public readonly buffer = new ActionBuffer(0.15);
  public isTouchDevice = false;

  private readonly keys = new Set<string>();
  private readonly callbacks: InputCallbacks;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private sigilIndex = 0;
  private mouseDrag: { id: number; x: number; y: number; moved: boolean; canStrike: boolean } | null = null;
  private lookTouchId: number | null = null;
  private lastLookTouchX = 0;
  private lastLookTouchY = 0;
  private readonly canvas: HTMLCanvasElement;
  private uiBlocked = false;
  private pointerLockAllowed = true;
  private pointerLockFailed = false;
  private pointerLockTimeout: number | undefined;

  constructor(canvas: HTMLCanvasElement, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.isTouchDevice = navigator.maxTouchPoints > 0 && !window.matchMedia('(any-pointer: fine)').matches;
    this.bindEvents();
  }

  public setPointerLockAllowed(allowed: boolean): void {
    this.pointerLockAllowed = allowed;
    if (!allowed) {
      this.cancelMouseDrag();
      this.exitPointerLock();
    }
  }

  public isPointerLocked(): boolean {
    return typeof document !== 'undefined' && document.pointerLockElement === this.canvas;
  }

  public exitPointerLock(): void {
    if (typeof document !== 'undefined' && document.pointerLockElement === this.canvas) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore browser exitPointerLock errors
      }
    }
  }

  public get usesDragLook(): boolean {
    return this.pointerLockFailed || !this.canvas.requestPointerLock;
  }

  private failPointerLock(): void {
    if (this.pointerLockTimeout === undefined) return;
    window.clearTimeout(this.pointerLockTimeout);
    this.pointerLockTimeout = undefined;
    this.pointerLockFailed = true;
    this.callbacks.onCameraInputChange?.();
  }

  private requestPointerLock(): void {
    if (this.usesDragLook || this.pointerLockTimeout !== undefined) return;
    this.pointerLockTimeout = window.setTimeout(() => this.failPointerLock(), 1500);
    try {
      void this.canvas.requestPointerLock()?.catch(() => this.failPointerLock());
    } catch {
      this.failPointerLock();
    }
  }

  private cancelMouseDrag(): void {
    const drag = this.mouseDrag;
    this.mouseDrag = null;
    this.canvas.classList.remove('dragging-camera');
    if (drag && this.canvas.hasPointerCapture(drag.id)) this.canvas.releasePointerCapture(drag.id);
  }

  public setUiBlocked(blocked: boolean): void {
    this.uiBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.buffer.clear();
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.cancelMouseDrag();
      this.lookTouchId = null;
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      this.exitPointerLock();
    }
  }

  public isSprinting(): boolean {
    if (this.uiBlocked) return false;
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  public setCurrentSigilIndex(index: number): void {
    this.sigilIndex = ((index % DERIVATIVE_SIGILS.length) + DERIVATIVE_SIGILS.length) % DERIVATIVE_SIGILS.length;
  }

  public setTouchStick(normX: number, normY: number): void {
    if (this.uiBlocked) return;
    const stick = applyRadialDeadzone(normX, normY, 0.16, 1.15);
    this.touchMoveX = stick.x;
    this.touchMoveY = stick.y;
  }

  public triggerAction(action: GameAction, nowSec: number): void {
    if (this.uiBlocked) return;
    this.callbacks.onFirstUserGesture();
    this.buffer.press(action, nowSec);
  }

  public getMoveVector(): { x: number; y: number } {
    let x = this.touchMoveX;
    let y = this.touchMoveY;
    if (!this.uiBlocked) {
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  public consumeLookDelta(dt = 0): { dx: number; dy: number } {
    const keyboard = (axis: string, opposite: string) => Number(this.keys.has(axis)) - Number(this.keys.has(opposite));
    const step = this.uiBlocked ? 0 : dt * 610;
    const out = {
      dx: this.lookDeltaX + keyboard('KeyL', 'KeyJ') * step,
      dy: this.lookDeltaY + keyboard('KeyK', 'KeyI') * step,
    };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return out;
  }

  private nowSec(): number {
    return performance.now() / 1000;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', (e) => {
      this.callbacks.onFirstUserGesture();
      if (e.code === 'F9' || e.code === 'Backquote') {
        e.preventDefault();
        this.callbacks.onToggleDev();
        return;
      }
      if (e.code === 'KeyM') {
        e.preventDefault();
        if (this.callbacks.onToggleMap) {
          this.callbacks.onToggleMap();
        } else {
          this.callbacks.onTogglePause();
        }
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        this.callbacks.onTogglePause();
        return;
      }
      if (e.code === 'KeyQ' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleSigils();
        return;
      }
      if (this.uiBlocked) return;

      this.keys.add(e.code);

      if (!e.repeat) {
        if (e.code === 'Space') {
          e.preventDefault();
          this.buffer.press('jump', this.nowSec());
        } else if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyC') {
          e.preventDefault();
          this.buffer.press('dodge', this.nowSec());
        } else if (e.code === 'KeyE') {
          this.buffer.press('castSigil', this.nowSec());
        } else if (e.code === 'KeyR') {
          this.buffer.press('heal', this.nowSec());
        } else if (e.code === 'KeyF') {
          this.buffer.press('interact', this.nowSec());
        } else if (e.code === 'KeyV') {
          this.buffer.press('togglePov', this.nowSec());
        } else if (e.code === 'Tab') {
          e.preventDefault();
          this.buffer.press('lockOn', this.nowSec());
        } else if (e.code.startsWith('Digit')) {
          const idx = Number(e.code.replace('Digit', '')) - 1;
          if (idx >= 0 && idx < DERIVATIVE_SIGILS.length) {
            this.callbacks.onSelectSigil(DERIVATIVE_SIGILS[idx].id);
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.buffer.clear();
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      this.cancelMouseDrag();
    });

    document.addEventListener('pointerlockchange', () => {
      window.clearTimeout(this.pointerLockTimeout);
      this.pointerLockTimeout = undefined;
      this.cancelMouseDrag();
      if (this.isPointerLocked() && (!this.pointerLockAllowed || this.uiBlocked)) this.exitPointerLock();
      this.callbacks.onCameraInputChange?.();
    });
    document.addEventListener('pointerlockerror', () => this.failPointerLock());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.callbacks.onFirstUserGesture();
      if (this.isTouchDevice) {
        this.isTouchDevice = false;
        this.callbacks.onCameraInputChange?.();
      }
      if (this.uiBlocked || !this.pointerLockAllowed) return;

      if (this.isPointerLocked()) {
        if (e.button === 0) {
          this.buffer.press('attack', this.nowSec());
        } else if (e.button === 2) {
          this.buffer.press('castSigil', this.nowSec());
        }
        return;
      }

      if (e.button === 0) {
        this.mouseDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, canStrike: this.usesDragLook };
        this.canvas.setPointerCapture(e.pointerId);
        this.requestPointerLock();
      } else if (e.button === 2) {
        this.buffer.press('castSigil', this.nowSec());
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      const drag = this.mouseDrag;
      if (!drag || drag.id !== e.pointerId || e.button !== 0) return;
      this.cancelMouseDrag();
      if (!this.uiBlocked && drag.canStrike && !drag.moved) this.buffer.press('attack', this.nowSec());
    });
    this.canvas.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId === this.mouseDrag?.id) this.cancelMouseDrag();
    });

    window.addEventListener('mousemove', (e) => {
      if (this.uiBlocked || !this.isPointerLocked()) return;
      this.lookDeltaX += e.movementX;
      this.lookDeltaY += e.movementY;
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const drag = this.mouseDrag;
      if (this.uiBlocked || this.isPointerLocked() || !drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) this.canvas.classList.add('dragging-camera');
      drag.moved = true;
      this.lookDeltaX += dx;
      this.lookDeltaY += dy;
      drag.x = e.clientX;
      drag.y = e.clientY;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.uiBlocked) return;
        const dir = e.deltaY > 0 ? 1 : -1;
        const next = (this.sigilIndex + dir + DERIVATIVE_SIGILS.length) % DERIVATIVE_SIGILS.length;
        this.callbacks.onSelectSigil(DERIVATIVE_SIGILS[next].id);
      },
      { passive: true },
    );

    // Touch camera look on canvas (for mobile right-side drag)
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        this.callbacks.onFirstUserGesture();
        if (!this.isTouchDevice) {
          this.isTouchDevice = true;
          this.callbacks.onCameraInputChange?.();
        }
        if (this.uiBlocked) return;
        for (const t of Array.from(e.changedTouches)) {
          if (this.lookTouchId === null) {
            this.lookTouchId = t.identifier;
            this.lastLookTouchX = t.clientX;
            this.lastLookTouchY = t.clientY;
            break;
          }
        }
      },
      { passive: true },
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.uiBlocked || this.lookTouchId === null) return;
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.lookTouchId) {
            this.lookDeltaX += (t.clientX - this.lastLookTouchX) * 1.35;
            this.lookDeltaY += (t.clientY - this.lastLookTouchY) * 1.35;
            this.lastLookTouchX = t.clientX;
            this.lastLookTouchY = t.clientY;
          }
        }
      },
      { passive: true },
    );

    const endTouch = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
      }
    };
    this.canvas.addEventListener('touchend', endTouch, { passive: true });
    this.canvas.addEventListener('touchcancel', endTouch, { passive: true });
  }
}
