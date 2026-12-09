import React, { useEffect, useRef } from 'react';
import { MultiplayerEngineHandle } from '../game/multiplayer_engine';
import { minimapToWorld } from '../game/minimap_projection';
import { MinimapRenderer } from '../game/minimap_renderer';

interface MinimapProps {
  engineHandle: MultiplayerEngineHandle | null;
  cameraLocked: boolean;
}

const MINIMAP_WIDTH = 420;
const MINIMAP_HEIGHT = 192;

export const Minimap: React.FC<MinimapProps> = React.memo(({ engineHandle, cameraLocked }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MinimapRenderer | null>(null);
  const cameraLockedRef = useRef(cameraLocked);

  useEffect(() => {
    cameraLockedRef.current = cameraLocked;
  }, [cameraLocked]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !engineHandle?.subscribeMinimapFrame) return;

    const mapData = engineHandle.getMapData?.() ?? null;
    if (!rendererRef.current) {
      rendererRef.current = new MinimapRenderer(mapData);
    } else if (mapData) {
      rendererRef.current.setMap(mapData);
    }

    const renderer = rendererRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(MINIMAP_WIDTH * dpr);
    canvas.height = Math.round(MINIMAP_HEIGHT * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const unsubscribe = engineHandle.subscribeMinimapFrame((frame) => {
      if (!mapData && !frame.fogMask) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.renderFrame(ctx, MINIMAP_WIDTH, MINIMAP_HEIGHT, frame);
    });

    return () => {
      unsubscribe();
    };
  }, [engineHandle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !engineHandle) return;

    let isPanning = false;

    const resolveWorldCoords = (clientX: number, clientY: number) => {
      const renderer = rendererRef.current;
      if (!renderer) return null;
      const proj = renderer.getProjection(MINIMAP_WIDTH, MINIMAP_HEIGHT);
      if (!proj) return null;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const px = ((clientX - rect.left) / rect.width) * MINIMAP_WIDTH;
      const py = ((clientY - rect.top) / rect.height) * MINIMAP_HEIGHT;
      return minimapToWorld(px, py, proj);
    };

    const applyPan = (clientX: number, clientY: number) => {
      const worldPos = resolveWorldCoords(clientX, clientY);
      if (!worldPos) return;

      if (cameraLockedRef.current) {
        engineHandle.setMinimapCameraPeek?.(worldPos);
      } else {
        engineHandle.panCameraTo?.(worldPos.x, worldPos.z);
      }
    };

    const stopPanning = () => {
      if (!isPanning) return;
      isPanning = false;
      engineHandle.setMinimapDragging?.(false);
      engineHandle.setMinimapCameraPeek?.(null);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
        isPanning = true;
        engineHandle.setMinimapDragging?.(true);
        applyPan(e.clientX, e.clientY);
        return;
      }

      if (e.button === 2) {
        e.preventDefault();
        e.stopPropagation();
        const worldPos = resolveWorldCoords(e.clientX, e.clientY);
        if (!worldPos) return;
        engineHandle.issueMinimapMove?.(worldPos.x, worldPos.z);
        rendererRef.current?.triggerClickRipple(worldPos.x, worldPos.z);
      }
    };

    const onWindowPointerMove = (e: PointerEvent) => {
      if (!isPanning) return;
      applyPan(e.clientX, e.clientY);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', stopPanning);
    window.addEventListener('blur', stopPanning);

    return () => {
      stopPanning();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', stopPanning);
      window.removeEventListener('blur', stopPanning);
    };
  }, [engineHandle]);

  return (
    <div
      className="minimap-card"
      onContextMenu={(e) => e.preventDefault()}
      title="Left-click/drag: Pan camera • Right-click: Move champion"
    >
      <div className="minimap-viewport">
        <canvas
          ref={canvasRef}
          className="minimap-canvas"
        />
      </div>
      <img
        src="/hud/hud_minimap_frame.png"
        alt=""
        aria-hidden="true"
        className="minimap-frame-overlay"
      />
    </div>
  );
});
