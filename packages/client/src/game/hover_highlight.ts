import { Color3, Mesh, Scene } from '@babylonjs/core';

const DEFAULT_HOVER_COLOR = new Color3(1.0, 0.15, 0.15);
const WORLD_OUTLINE_WIDTH_METERS = 0.045;
const MIN_LOCAL_OUTLINE_WIDTH = 0.008;
const MAX_LOCAL_OUTLINE_WIDTH = 0.35;

function computeLocalOutlineWidth(mesh: Mesh): number {
  const wm = mesh.getWorldMatrix().m;
  const sx = Math.hypot(wm[0]!, wm[1]!, wm[2]!);
  if (sx <= 1e-4) return WORLD_OUTLINE_WIDTH_METERS;
  return Math.max(MIN_LOCAL_OUTLINE_WIDTH, Math.min(MAX_LOCAL_OUTLINE_WIDTH, WORLD_OUTLINE_WIDTH_METERS / sx));
}

/**
 * Zero-RTT, single-pass hover silhouette highlight using Babylon's OutlineRenderer.
 * Eliminates the full-resolution HighlightLayer render target, Gaussian blurs, and stencil buffer.
 */
export class HoverHighlightSystem {
  private currentMeshes: Mesh[] = [];

  constructor(_scene: Scene) {}

  public setHoveredMesh(target: Mesh | Mesh[] | null, color: Color3 = DEFAULT_HOVER_COLOR): void {
    const newLen = !target ? 0 : Array.isArray(target) ? target.length : 1;
    if (newLen === 0 && this.currentMeshes.length === 0) return;

    if (newLen === this.currentMeshes.length) {
      let same = true;
      if (Array.isArray(target)) {
        for (let i = 0; i < newLen; i++) {
          if (this.currentMeshes[i] !== target[i]) {
            same = false;
            break;
          }
        }
      } else if (this.currentMeshes[0] !== target) {
        same = false;
      }
      if (same) {
        const first = this.currentMeshes[0];
        if (first && first.outlineColor.equals(color)) return;
      }
    }

    this.clear();
    if (!target) return;

    if (Array.isArray(target)) {
      for (let i = 0; i < target.length; i++) {
        this.applyOutline(target[i]!, color);
      }
    } else {
      this.applyOutline(target, color);
    }
  }

  private applyOutline(mesh: Mesh, color: Color3): void {
    if (mesh.isDisposed()) return;
    mesh.outlineColor.copyFrom(color);
    mesh.outlineWidth = computeLocalOutlineWidth(mesh);
    mesh.renderOutline = true;
    this.currentMeshes.push(mesh);
  }

  public clear(): void {
    for (let i = 0; i < this.currentMeshes.length; i++) {
      const mesh = this.currentMeshes[i]!;
      if (!mesh.isDisposed()) {
        mesh.renderOutline = false;
      }
    }
    this.currentMeshes.length = 0;
  }

  public dispose(): void {
    this.clear();
  }
}
