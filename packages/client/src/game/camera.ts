import { ArcRotateCamera, Scene, Vector3 } from '@babylonjs/core';
import { Box2D, Vector2D } from '@zoonexus/shared';

const MIN_CAMERA_RADIUS = 10;
const DEFAULT_CAMERA_RADIUS = 32;
const MAX_CAMERA_RADIUS = 32;
const WHEEL_ZOOM_SENSITIVITY = 0.025;
const KEY_ZOOM_STEP = 3.5;
const LEAGUE_FOV_RAD = (40 * Math.PI) / 180;
const COMBAT_BETA_RAD = (34 * Math.PI) / 180;
const CLOSEUP_BETA_RAD = (48 * Math.PI) / 180;
const CLOSEUP_TILT_START_RADIUS = 18;

function computeBetaForRadius(radius: number, baseBeta: number): number {
  if (radius >= CLOSEUP_TILT_START_RADIUS) return baseBeta;
  const raw = Math.max(
    0,
    Math.min(1, (CLOSEUP_TILT_START_RADIUS - radius) / (CLOSEUP_TILT_START_RADIUS - MIN_CAMERA_RADIUS))
  );
  const smooth = raw * raw * (3 - 2 * raw);
  return baseBeta + (CLOSEUP_BETA_RAD - baseBeta) * smooth;
}

export interface CameraControllerOptions {
  panSpeed?: number;
  edgeThreshold?: number;
  initialLocked?: boolean;
  onLockToggle?: (locked: boolean) => void;
  beta?: number;
  radius?: number;
  cameraLockCode?: string;
  centerCameraCode?: string;
}

export class MobaCameraController {
  public readonly camera: ArcRotateCamera;
  public isLocked: boolean;

  private isSpaceHeld = false;
  private isMiddleDragging = false;
  private inputBlocked = false;
  private lastMiddlePos = { x: 0, y: 0 };
  private panSpeed: number;
  private edgeThreshold: number;
  private cameraLockCode: string;
  private centerCameraCode: string;
  private baseBeta: number;
  private targetRadius: number;
  private mousePos = { x: -1, y: -1 };
  private isMouseInWindow = false;
  private keysHeld = new Set<string>();
  private bounds: Box2D | null = null;
  private onLockToggle?: (locked: boolean) => void;
  private forcedTarget: { x: number; y: number; z: number } | null = null;
  private minimapPeekTarget: { x: number; z: number } | null = null;
  private isMinimapDragging = false;
  private shakeIntensity = 0;
  private shakeTimer = 0;
  private readonly cachedFootprint: Vector2D[] = [];
  private readonly footprintMatrix = new Float32Array(16);
  private footprintW = 0;
  private footprintH = 0;
  private footprintGroundY = Number.NaN;
  private hasFootprintCache = false;

  private boundOnKeyDown: (e: KeyboardEvent) => void;
  private boundOnKeyUp: (e: KeyboardEvent) => void;
  private boundOnMouseMove: (e: MouseEvent) => void;
  private boundOnMouseLeave: (e: MouseEvent) => void;
  private boundOnBlur: () => void;
  private boundOnWheel: (e: WheelEvent) => void;
  private boundOnPointerDown: (e: PointerEvent) => void;
  private boundOnPointerUp: (e: PointerEvent) => void;
  private boundOnAuxClick: (e: MouseEvent) => void;
  private canvas: HTMLCanvasElement;

  constructor(scene: Scene, canvas: HTMLCanvasElement, options: CameraControllerOptions = {}) {
    this.canvas = canvas;
    this.panSpeed = options.panSpeed ?? 45; // meters/sec
    this.edgeThreshold = options.edgeThreshold ?? 50; // Generous 50px threshold to avoid hitting OS edge
    this.isLocked = options.initialLocked ?? false;
    this.onLockToggle = options.onLockToggle;
    this.cameraLockCode = options.cameraLockCode ?? 'KeyY';
    this.centerCameraCode = options.centerCameraCode ?? 'Space';

    // Top-Down MOBA Camera:
    // Alpha: 270 degrees (Math.PI * 1.5) - looking North (+Z) with East (+X) to the right
    // Beta: ~34 degrees from vertical (Math.PI * 34 / 180 ≈ 0.593 rad, ~56° pitch above horizontal ground, matching League of Legends)
    // Radius: 40 units - authentic MOBA view capturing standard League framing with ~9.9m attack reach
    const initialBeta = options.beta ?? COMBAT_BETA_RAD;
    this.baseBeta = initialBeta;
    const initialRadius = Math.max(
      MIN_CAMERA_RADIUS,
      Math.min(MAX_CAMERA_RADIUS, options.radius ?? DEFAULT_CAMERA_RADIUS)
    );
    this.targetRadius = initialRadius;
    const effectiveBeta = computeBetaForRadius(initialRadius, this.baseBeta);

    this.camera = new ArcRotateCamera(
      'mobaCamera',
      Math.PI * 1.5,
      effectiveBeta,
      initialRadius,
      new Vector3(0, 0, 0),
      scene
    );
    this.camera.fov = LEAGUE_FOV_RAD;
    this.camera.minZ = 0.5;

    // Lock pitch & yaw angles to prevent drift while allowing smooth zoom-in tilt
    this.camera.lowerBetaLimit = effectiveBeta;
    this.camera.upperBetaLimit = effectiveBeta;
    this.camera.lowerAlphaLimit = this.camera.alpha;
    this.camera.upperAlphaLimit = this.camera.alpha;
    this.camera.lowerRadiusLimit = MIN_CAMERA_RADIUS;
    this.camera.upperRadiusLimit = MAX_CAMERA_RADIUS;

    // Disable default mouse rotation to lock standard MOBA perspective
    this.camera.inputs.clear();
    this.camera.inertia = 0.85;

    // Zoom listener (smooth targetRadius interpolation in update)
    this.boundOnWheel = (evt: WheelEvent) => {
      this.adjustZoom(evt.deltaY * WHEEL_ZOOM_SENSITIVITY);
    };
    canvas.addEventListener('wheel', this.boundOnWheel, { passive: true });

    // Middle Mouse Button Drag (League / Dota style drag-panning)
    this.boundOnPointerDown = (evt: PointerEvent) => {
      if (evt.button === 1) {
        // Middle button
        this.isMiddleDragging = true;
        this.lastMiddlePos = { x: evt.clientX, y: evt.clientY };
        evt.preventDefault();
      }
    };

    this.boundOnPointerUp = (evt: PointerEvent) => {
      if (evt.button === 1) {
        this.isMiddleDragging = false;
      }
    };

    // Suppress middle click autoscroll circle in browsers
    this.boundOnAuxClick = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
      }
    };

    canvas.addEventListener('pointerdown', this.boundOnPointerDown);
    window.addEventListener('pointerup', this.boundOnPointerUp);
    canvas.addEventListener('auxclick', this.boundOnAuxClick);

    // Keyboard controls
    this.boundOnKeyDown = (e: KeyboardEvent) => {
      if (this.inputBlocked) return;
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT'
      ) {
        return;
      }

      if (this.cameraLockCode && e.code === this.cameraLockCode && !e.ctrlKey && !e.altKey) {
        this.isLocked = !this.isLocked;
        this.onLockToggle?.(this.isLocked);
      } else if (e.code === 'Equal' || e.code === 'NumpadAdd') {
        this.adjustZoom(-KEY_ZOOM_STEP);
        e.preventDefault();
      } else if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
        this.adjustZoom(KEY_ZOOM_STEP);
        e.preventDefault();
      } else if (this.centerCameraCode && e.code === this.centerCameraCode) {
        this.isSpaceHeld = true;
        e.preventDefault();
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        this.keysHeld.add(e.code);
        e.preventDefault();
      }
    };

    this.boundOnKeyUp = (e: KeyboardEvent) => {
      if (this.centerCameraCode && e.code === this.centerCameraCode) {
        this.isSpaceHeld = false;
      } else {
        this.keysHeld.delete(e.code);
      }
    };

    this.boundOnMouseMove = (e: MouseEvent) => {
      this.mousePos.x = e.clientX;
      this.mousePos.y = e.clientY;
      this.isMouseInWindow = true;

      // Middle-click drag pan
      if (this.isMiddleDragging && !this.isLocked && !this.inputBlocked) {
        const deltaX = e.clientX - this.lastMiddlePos.x;
        const deltaY = e.clientY - this.lastMiddlePos.y;

        // Move camera proportional to zoom and configured pan speed
        const scale = (this.camera.radius / DEFAULT_CAMERA_RADIUS) * 0.05 * (this.panSpeed / 45);
        this.camera.target.x -= deltaX * scale;
        this.camera.target.z += deltaY * scale;

        this.lastMiddlePos = { x: e.clientX, y: e.clientY };
        this.clampToBounds();
      }
    };

    this.boundOnMouseLeave = (e: MouseEvent) => {
      // If cursor exited through an edge, keep edge coordinate active so scrolling continues
      const nearEdge =
        e.clientX <= 30 ||
        e.clientX >= window.innerWidth - 30 ||
        e.clientY <= 30 ||
        e.clientY >= window.innerHeight - 30;

      if (nearEdge) {
        this.mousePos.x = Math.max(0, Math.min(window.innerWidth, e.clientX));
        this.mousePos.y = Math.max(0, Math.min(window.innerHeight, e.clientY));
      } else {
        this.isMouseInWindow = false;
      }
    };

    this.boundOnBlur = () => {
      this.keysHeld.clear();
      this.isSpaceHeld = false;
      this.isMiddleDragging = false;
      this.isMouseInWindow = false;
    };

    window.addEventListener('keydown', this.boundOnKeyDown);
    window.addEventListener('keyup', this.boundOnKeyUp);
    window.addEventListener('mousemove', this.boundOnMouseMove);
    document.addEventListener('mouseleave', this.boundOnMouseLeave);
    window.addEventListener('blur', this.boundOnBlur);
  }

  public setBounds(bounds: Box2D): void {
    this.bounds = bounds;
  }

  public setPanSpeed(panSpeed: number): void {
    if (Number.isFinite(panSpeed) && panSpeed > 0) {
      this.panSpeed = panSpeed;
    }
  }

  public setKeybinds(binds: { cameraLock: string; centerCamera: string }): void {
    this.cameraLockCode = binds.cameraLock;
    this.centerCameraCode = binds.centerCamera;
  }

  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.keysHeld.clear();
      this.isSpaceHeld = false;
      this.isMiddleDragging = false;
    }
  }

  public snapToPlayer(pos: { x: number; y: number; z: number }): void {
    this.camera.target.x = pos.x;
    this.camera.target.y = pos.y;
    this.camera.target.z = pos.z;
  }

  public focusTarget(pos: { x: number; y: number; z: number }, lock = true): void {
    this.forcedTarget = { ...pos };
    if (lock) {
      this.isLocked = false;
    }
  }

  public triggerShake(intensity = 1.2, durationSec = 1.0): void {
    this.shakeIntensity = intensity;
    this.shakeTimer = durationSec;
  }

  public setMinimapDragging(active: boolean): void {
    this.isMinimapDragging = active;
  }

  public setMinimapPeek(target: { x: number; z: number } | null): void {
    this.minimapPeekTarget = target ? { x: target.x, z: target.z } : null;
  }

  public panToXZ(x: number, z: number): void {
    this.camera.target.x = x;
    this.camera.target.z = z;
    this.clampToBounds();
  }

  public getGroundFootprintXZ(scene: Scene): Vector2D[] {
    const engine = scene.getEngine();
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    if (w <= 0 || h <= 0) {
      this.cachedFootprint.length = 0;
      return this.cachedFootprint;
    }

    const groundY = this.camera.target.y;
    const m = scene.getTransformMatrix().m;
    let same =
      this.hasFootprintCache &&
      w === this.footprintW &&
      h === this.footprintH &&
      Math.abs(groundY - this.footprintGroundY) < 1e-4;
    if (same) {
      for (let i = 0; i < 16; i++) {
        if (Math.abs(m[i]! - this.footprintMatrix[i]!) > 1e-5) {
          same = false;
          break;
        }
      }
    }
    if (same) return this.cachedFootprint;

    for (let i = 0; i < 16; i++) this.footprintMatrix[i] = m[i]!;
    this.footprintW = w;
    this.footprintH = h;
    this.footprintGroundY = groundY;
    this.hasFootprintCache = true;

    let count = 0;
    for (let c = 0; c < 4; c++) {
      const sx = c === 1 || c === 2 ? w : 0;
      const sy = c === 2 || c === 3 ? h : 0;
      const ray = scene.createPickingRay(sx, sy, null, this.camera);
      if (Math.abs(ray.direction.y) < 1e-4) continue;
      const t = (groundY - ray.origin.y) / ray.direction.y;
      if (t <= 0) continue;
      const x = ray.origin.x + t * ray.direction.x;
      const z = ray.origin.z + t * ray.direction.z;
      const slot = this.cachedFootprint[count];
      if (slot) {
        slot.x = x;
        slot.z = z;
      } else {
        this.cachedFootprint.push({ x, z });
      }
      count++;
    }
    this.cachedFootprint.length = count;
    return this.cachedFootprint;
  }

  private clampToBounds(): void {
    if (!this.bounds) return;
    const margin = 20;
    const minX = this.bounds.min.x - margin;
    const maxX = this.bounds.max.x + margin;
    const minZ = this.bounds.min.z - margin;
    const maxZ = this.bounds.max.z + margin;

    this.camera.target.x = Math.max(minX, Math.min(maxX, this.camera.target.x));
    this.camera.target.z = Math.max(minZ, Math.min(maxZ, this.camera.target.z));
  }

  private adjustZoom(deltaRadius: number): void {
    this.targetRadius = Math.max(
      MIN_CAMERA_RADIUS,
      Math.min(MAX_CAMERA_RADIUS, this.targetRadius + deltaRadius)
    );
  }

  public update(dt: number, playerPos?: { x: number; y: number; z: number }): void {
    const radiusDiff = this.targetRadius - this.camera.radius;
    if (Math.abs(radiusDiff) > 0.01) {
      this.camera.radius += radiusDiff * Math.min(1, 1 - Math.exp(-16 * dt));
    } else if (radiusDiff !== 0) {
      this.camera.radius = this.targetRadius;
    }

    const nextBeta = computeBetaForRadius(this.camera.radius, this.baseBeta);
    if (Math.abs(this.camera.beta - nextBeta) > 1e-4) {
      this.camera.lowerBetaLimit = nextBeta;
      this.camera.upperBetaLimit = nextBeta;
      this.camera.beta = nextBeta;
    }

    // When a forced target (e.g. dying Nexus) is active, lock and frame it
    if (this.forcedTarget) {
      const lerp = Math.min(1, dt * 6);
      this.camera.target.x += (this.forcedTarget.x - this.camera.target.x) * lerp;
      this.camera.target.y += (this.forcedTarget.y - this.camera.target.y) * lerp;
      this.camera.target.z += (this.forcedTarget.z - this.camera.target.z) * lerp;

      if (this.shakeTimer > 0) {
        this.shakeTimer -= dt;
        const progress = Math.max(0, this.shakeTimer);
        const currentIntensity = this.shakeIntensity * progress;
        this.camera.target.x += (Math.random() - 0.5) * currentIntensity;
        this.camera.target.z += (Math.random() - 0.5) * currentIntensity;
      }
      return;
    }
    if (this.minimapPeekTarget) {
      this.camera.target.x = this.minimapPeekTarget.x;
      this.camera.target.z = this.minimapPeekTarget.z;
      this.clampToBounds();
      return;
    }
    // When Space key is held down, smoothly center on player
    if (this.isSpaceHeld && playerPos) {
      const snapLerp = Math.min(1, dt * 14);
      this.camera.target.x += (playerPos.x - this.camera.target.x) * snapLerp;
      this.camera.target.y += (playerPos.y - this.camera.target.y) * snapLerp;
      this.camera.target.z += (playerPos.z - this.camera.target.z) * snapLerp;
      return;
    }

    // When Camera is Locked, strictly follow player
    if (this.isLocked && playerPos) {
      this.camera.target.x = playerPos.x;
      this.camera.target.y = playerPos.y;
      this.camera.target.z = playerPos.z;
      return;
    }

    // In Unlocked Mode: Arrow keys and Mouse Edge Panning
    if (this.inputBlocked) return;
    let dx = 0;
    let dz = 0;

    // 1. Arrow keys
    if (this.keysHeld.has('ArrowLeft')) dx -= 1;
    if (this.keysHeld.has('ArrowRight')) dx += 1;
    if (this.keysHeld.has('ArrowUp')) dz += 1;
    if (this.keysHeld.has('ArrowDown')) dz -= 1;

    // 2. Mouse Edge Panning with smooth ramp-up (50px buffer)
    if (this.isMouseInWindow && !this.isMiddleDragging && !this.isMinimapDragging) {
      if (this.mousePos.x <= this.edgeThreshold) {
        const factor = Math.min(1, Math.max(0.2, (this.edgeThreshold - this.mousePos.x) / this.edgeThreshold));
        dx -= factor;
      }
      if (this.mousePos.x >= window.innerWidth - this.edgeThreshold) {
        const factor = Math.min(1, Math.max(0.2, (this.mousePos.x - (window.innerWidth - this.edgeThreshold)) / this.edgeThreshold));
        dx += factor;
      }
      if (this.mousePos.y <= this.edgeThreshold) {
        const factor = Math.min(1, Math.max(0.2, (this.edgeThreshold - this.mousePos.y) / this.edgeThreshold));
        dz += factor;
      }
      if (this.mousePos.y >= window.innerHeight - this.edgeThreshold) {
        const factor = Math.min(1, Math.max(0.2, (this.mousePos.y - (window.innerHeight - this.edgeThreshold)) / this.edgeThreshold));
        dz -= factor;
      }
    }

    if (dx !== 0 || dz !== 0) {
      const len = Math.hypot(dx, dz);
      dx /= len;
      dz /= len;

      this.camera.target.x += dx * this.panSpeed * dt;
      this.camera.target.z += dz * this.panSpeed * dt;

      this.clampToBounds();
    }
  }

  public dispose(): void {
    this.canvas.removeEventListener('wheel', this.boundOnWheel);
    this.canvas.removeEventListener('pointerdown', this.boundOnPointerDown);
    window.removeEventListener('pointerup', this.boundOnPointerUp);
    this.canvas.removeEventListener('auxclick', this.boundOnAuxClick);
    window.removeEventListener('keydown', this.boundOnKeyDown);
    window.removeEventListener('keyup', this.boundOnKeyUp);
    window.removeEventListener('mousemove', this.boundOnMouseMove);
    document.removeEventListener('mouseleave', this.boundOnMouseLeave);
    window.removeEventListener('blur', this.boundOnBlur);
  }
}

// Backwards compatibility helper
export function createMobaCamera(scene: Scene, canvas: HTMLCanvasElement): ArcRotateCamera {
  const controller = new MobaCameraController(scene, canvas);
  return controller.camera;
}
