import { DEFAULT_CHAMPION_ID } from '@zoonexus/content';
import {
  MapDefinition,
  RELIC_INITIAL_SPAWN_SECONDS,
  RELIC_RESPAWN_SECONDS,
  HARVEST_VALLEY_OBJECTIVES,
  Vector2D,
} from '@zoonexus/shared';
import { MinimapCampTracker } from './minimap_camp_tracker';
import {
  computeMinimapProjection,
  fogMaskRowToWorldRow,
  worldToMinimap,
} from './minimap_projection';
import {
  MinimapCampMarkerState,
  MinimapEntityMarker,
  MinimapFogMaskData,
  MinimapFrameData,
  MinimapProjection,
} from './minimap_types';

interface ClickRipple {
  x: number;
  z: number;
  createdAtMs: number;
}

const TEAM_COLORS = {
  blue: { fill: '#3b82f6', stroke: '#93c5fd', glow: '#60a5fa' },
  red: { fill: '#ef4444', stroke: '#fca5a5', glow: '#f87171' },
  neutral: { fill: '#f59e0b', stroke: '#fde68a', glow: '#fbbf24' },
} as const;

const PLATFORM_FILL_BY_FLOOR: Record<number, string> = {
  1: '#1a2333',
  2: '#232f44',
  3: '#2c3b55',
};

/**
 * Pure Canvas2D 3-layer MOBA minimap renderer:
 * 1. Cached static map geometry (platforms, ramps, walls, bushes, fountains)
 * 2. Cached smoothed Fog of War mask synchronized with FogOfWarRenderer
 * 3. Live dynamic markers (camps, minions, objectives, portraits, camera trapezoid)
 */
export class MinimapRenderer {
  private readonly campTracker = new MinimapCampTracker();
  private readonly portraitCache = new Map<string, HTMLImageElement>();
  private readonly portraitBadgeCache = new Map<string, HTMLCanvasElement>();
  private readonly failedPortraits = new Set<string>();
  private readonly ripples: ClickRipple[] = [];
  private readonly scratchRelics: MinimapEntityMarker[] = [];
  private readonly scratchMinionsBlue: MinimapEntityMarker[] = [];
  private readonly scratchMinionsRed: MinimapEntityMarker[] = [];
  private readonly scratchMinionsNeutral: MinimapEntityMarker[] = [];
  private readonly scratchMonsters: MinimapEntityMarker[] = [];
  private readonly scratchObjectives: MinimapEntityMarker[] = [];
  private readonly scratchAltars: MinimapEntityMarker[] = [];
  private readonly scratchChampions: MinimapEntityMarker[] = [];

  private terrainCanvas: HTMLCanvasElement | null = null;
  private fogCanvas: HTMLCanvasElement | null = null;
  private fogImageData: ImageData | null = null;
  private cachedWidth = 0;
  private cachedHeight = 0;
  private cachedMapId = '';
  private lastFogVersion = -1;
  private lastFogUploadAtMs = 0;
  private projection: MinimapProjection | null = null;

  constructor(private map: MapDefinition | null = null) {}

  public setMap(map: MapDefinition): void {
    if (this.map === map && this.cachedMapId === map.id) return;
    this.map = map;
    this.cachedMapId = map.id;
    this.terrainCanvas = null;
    this.projection = null;
    this.campTracker.reset();
  }

  public getProjection(canvasWidth: number, canvasHeight: number): MinimapProjection | null {
    if (!this.map || canvasWidth <= 0 || canvasHeight <= 0) return null;
    if (
      !this.projection ||
      this.cachedWidth !== canvasWidth ||
      this.cachedHeight !== canvasHeight
    ) {
      this.ensureTerrainLayer(canvasWidth, canvasHeight);
    }
    return this.projection;
  }

  public triggerClickRipple(worldX: number, worldZ: number): void {
    this.ripples.push({ x: worldX, z: worldZ, createdAtMs: performance.now() });
    if (this.ripples.length > 6) {
      this.ripples.shift();
    }
  }

  public renderFrame(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number,
    frame: MinimapFrameData
  ): void {
    if (!this.map || canvasWidth <= 0 || canvasHeight <= 0) return;

    this.ensureTerrainLayer(canvasWidth, canvasHeight);
    const proj = this.projection;
    if (!proj || !this.terrainCanvas) return;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    // Clip dynamic overlays cleanly inside projected world bounds
    const topLeft = worldToMinimap(proj.worldBounds.min.x, proj.worldBounds.max.z, proj);
    const bottomRight = worldToMinimap(proj.worldBounds.max.x, proj.worldBounds.min.z, proj);
    const clipW = bottomRight.px - topLeft.px;
    const clipH = bottomRight.py - topLeft.py;

    ctx.save();
    ctx.beginPath();
    ctx.rect(topLeft.px, topLeft.py, clipW, clipH);
    ctx.clip();

    // 1. Static cached terrain, ramps, walls & bushes
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // 2. Fog of War cool-slate shadow mask
    if (frame.fogMask) {
      this.drawFogOverlay(ctx, proj, frame.fogMask);
    }

    // Partition entities in a single zero-allocation pass.
    const relics = this.scratchRelics;
    const minionsBlue = this.scratchMinionsBlue;
    const minionsRed = this.scratchMinionsRed;
    const minionsNeutral = this.scratchMinionsNeutral;
    const monsters = this.scratchMonsters;
    const objectives = this.scratchObjectives;
    const altars = this.scratchAltars;
    const champions = this.scratchChampions;
    relics.length = 0;
    minionsBlue.length = 0;
    minionsRed.length = 0;
    minionsNeutral.length = 0;
    monsters.length = 0;
    objectives.length = 0;
    altars.length = 0;
    champions.length = 0;

    for (let i = 0; i < frame.entities.length; i++) {
      const ent = frame.entities[i]!;
      if (ent.entityType === 'minion') {
        if (!ent.isDead) {
          if (ent.team === 'blue') minionsBlue.push(ent);
          else if (ent.team === 'red') minionsRed.push(ent);
          else minionsNeutral.push(ent);
        }
      } else if (ent.entityType === 'monster') monsters.push(ent);
      else if (ent.entityType === 'objective') objectives.push(ent);
      else if (ent.entityType === 'altar') altars.push(ent);
      else if (ent.entityType === 'champion') champions.push(ent);
      else if (ent.entityType === 'relic') relics.push(ent);
    }

    // 3. Health Relic indicator (dynamic entity state when available, static fallback otherwise)
    if (relics.length > 0) {
      for (let i = 0; i < relics.length; i++) {
        this.drawDynamicRelic(ctx, proj, relics[i]!, frame.gameTimeSeconds);
      }
    } else {
      this.drawRelicMarkers(ctx, proj);
    }

    // 4. Jungle camps (zero-leak client memory + visible monsters)
    const campStates = this.campTracker.update(
      frame.gameTimeSeconds,
      frame.entities,
      (x, z) => isMaskPointVisible(frame.fogMask, x, z)
    );
    this.drawCampMarkers(ctx, proj, campStates);

    // 5. Dynamic entities layered by tactical importance
    for (let i = 0; i < monsters.length; i++) {
      const monster = monsters[i]!;
      if (!monster.isDead) this.drawLiveMonster(ctx, proj, monster);
    }
    this.drawMinionBatch(ctx, proj, minionsBlue, TEAM_COLORS.blue.glow);
    this.drawMinionBatch(ctx, proj, minionsRed, TEAM_COLORS.red.glow);
    this.drawMinionBatch(ctx, proj, minionsNeutral, TEAM_COLORS.neutral.glow);
    for (let i = 0; i < altars.length; i++) {
      this.drawAltar(ctx, proj, altars[i]!);
    }
    for (let i = 0; i < objectives.length; i++) {
      const obj = objectives[i]!;
      if (!obj.isDead) this.drawObjective(ctx, proj, obj);
    }

    if (frame.plannedPath && frame.plannedPath.length >= 2) {
      this.drawPlannedPath(ctx, proj, frame.plannedPath);
    }

    // Draw remote champions first, then local player on top
    champions.sort((a, b) => Number(a.isLocal) - Number(b.isLocal));
    for (let i = 0; i < champions.length; i++) {
      this.drawChampionPortrait(ctx, proj, champions[i]!);
    }

    this.drawClickRipples(ctx, proj);
    this.drawCameraTrapezoid(ctx, proj, frame.cameraFootprint);

    ctx.restore();

    // Subtle crisp frame around map region
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(topLeft.px + 0.5, topLeft.py + 0.5, clipW - 1, clipH - 1);
  }

  private ensureTerrainLayer(width: number, height: number): void {
    if (!this.map) return;
    if (
      this.terrainCanvas &&
      this.cachedWidth === width &&
      this.cachedHeight === height
    ) {
      return;
    }

    this.cachedWidth = width;
    this.cachedHeight = height;
    this.projection = computeMinimapProjection(this.map.bounds, width, height, 6);

    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const octx = offscreen.getContext('2d');
    if (octx) {
      this.bakeStaticTerrain(octx, this.map, this.projection);
    }
    this.terrainCanvas = offscreen;
  }

  private bakeStaticTerrain(
    ctx: CanvasRenderingContext2D,
    map: MapDefinition,
    proj: MinimapProjection
  ): void {
    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, proj.canvasWidth, proj.canvasHeight);

    const topLeft = worldToMinimap(proj.worldBounds.min.x, proj.worldBounds.max.z, proj);
    const bottomRight = worldToMinimap(proj.worldBounds.max.x, proj.worldBounds.min.z, proj);
    const rectW = bottomRight.px - topLeft.px;
    const rectH = bottomRight.py - topLeft.py;

    ctx.save();
    ctx.beginPath();
    ctx.rect(topLeft.px, topLeft.py, rectW, rectH);
    ctx.clip();

    // Draw platforms ordered from lowest floor upward
    const sortedPlatforms = [...map.platforms].sort((a, b) => a.floor - b.floor);
    for (const plat of sortedPlatforms) {
      if (plat.polygon.length < 3) continue;
      tracePolygon(ctx, plat.polygon, proj);
      ctx.fillStyle = PLATFORM_FILL_BY_FLOOR[plat.floor] ?? '#1f293b';
      ctx.fill();
      if (plat.floor > 1) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Draw ramps between elevation layers
    for (const ramp of map.ramps) {
      if (ramp.polygon.length < 3) continue;
      tracePolygon(ctx, ramp.polygon, proj);
      ctx.fillStyle = '#293850';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Draw impassable jungle & boundary walls
    for (const wall of map.staticObstacles) {
      if (wall.length < 3) continue;
      tracePolygon(ctx, wall, proj);
      ctx.fillStyle = '#0c121e';
      ctx.fill();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw tactical bush regions from Blender landmarks
    for (const lm of map.landmarks) {
      if (lm.type !== 'bush') continue;
      if (lm.polygon && lm.polygon.length >= 3) {
        tracePolygon(ctx, lm.polygon, proj);
      } else {
        const pt = worldToMinimap(lm.position.x, lm.position.z, proj);
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, Math.max(3, lm.radius * proj.scale), 0, Math.PI * 2);
      }
      ctx.fillStyle = '#14532d';
      ctx.fill();
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Subtle fountain circles
    for (const lm of map.landmarks) {
      if (lm.type !== 'fountain' || lm.id.includes('shop')) continue;
      const pt = worldToMinimap(lm.position.x, lm.position.z, proj);
      const r = Math.max(4, lm.radius * proj.scale * 0.7);
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, r, 0, Math.PI * 2);
      ctx.fillStyle = lm.team === 'blue' ? 'rgba(59, 130, 246, 0.2)' : 'rgba(239, 68, 68, 0.2)';
      ctx.fill();
      ctx.strokeStyle = lm.team === 'blue' ? 'rgba(96, 165, 250, 0.45)' : 'rgba(248, 113, 113, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawFogOverlay(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    fogMask: MinimapFogMaskData
  ): void {
    const { cols, rows, data, version } = fogMask;
    if (cols <= 0 || rows <= 0) return;

    if (
      !this.fogCanvas ||
      this.fogCanvas.width !== cols ||
      this.fogCanvas.height !== rows
    ) {
      this.fogCanvas = document.createElement('canvas');
      this.fogCanvas.width = cols;
      this.fogCanvas.height = rows;
      this.fogImageData = new ImageData(cols, rows);
      const initPixels = this.fogImageData.data;
      for (let p = 0; p < initPixels.length; p += 4) {
        initPixels[p] = 10;
        initPixels[p + 1] = 15;
        initPixels[p + 2] = 28;
      }
      this.lastFogVersion = -1;
    }

    const fctx = this.fogCanvas.getContext('2d');
    if (!fctx || !this.fogImageData) return;

    const nowMs = performance.now();
    if (
      this.lastFogVersion === -1 ||
      (this.lastFogVersion !== version && nowMs - this.lastFogUploadAtMs >= 125)
    ) {
      const pixels = this.fogImageData.data;
      for (let py = 0; py < rows; py++) {
        const iz = fogMaskRowToWorldRow(py, rows);
        const maskRowOffset = iz * cols;
        const pixelRowOffset = py * cols * 4 + 3;

        for (let px = 0; px < cols; px++) {
          const v = data[maskRowOffset + px] ?? 0;
          pixels[pixelRowOffset + px * 4] = ((255 - v) * 98 + 127) >> 8;
        }
      }
      fctx.putImageData(this.fogImageData, 0, 0);
      this.lastFogVersion = version;
      this.lastFogUploadAtMs = nowMs;
    }

    const topWorldZ = fogMask.boundsMinZ + fogMask.gridDepthMeters;
    const dstTopLeft = worldToMinimap(fogMask.boundsMinX, topWorldZ, proj);
    const dstW = fogMask.gridWidthMeters * proj.scale;
    const dstH = fogMask.gridDepthMeters * proj.scale;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, dstTopLeft.px, dstTopLeft.py, dstW, dstH);
    ctx.restore();
  }

  private drawDynamicRelic(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    relic: MinimapEntityMarker,
    gameTimeSeconds: number
  ): void {
    const pt = worldToMinimap(relic.x, relic.z, proj);
    const isAvailable = relic.relicState === 'AVAILABLE';

    ctx.beginPath();
    ctx.arc(pt.px, pt.py, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = isAvailable ? '#10b981' : '#334155';
    ctx.fill();
    ctx.strokeStyle = isAvailable ? '#a7f3d0' : '#64748b';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (!isAvailable) {
      const total =
        relic.relicState === 'UNSPAWNED' ? RELIC_INITIAL_SPAWN_SECONDS : RELIC_RESPAWN_SECONDS;
      const remaining =
        relic.relicState === 'UNSPAWNED'
          ? Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - gameTimeSeconds)
          : (relic.relicRespawnSec ?? 0);
      const frac = Math.max(0, Math.min(1, 1 - remaining / Math.max(1, total)));
      if (frac > 0.02) {
        const startAngle = -Math.PI / 2;
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 6.2, startAngle, startAngle + frac * Math.PI * 2);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  private drawRelicMarkers(ctx: CanvasRenderingContext2D, proj: MinimapProjection): void {
    if (!this.map) return;
    for (const lm of this.map.landmarks) {
      if (lm.type !== 'relic') continue;
      const pt = worldToMinimap(lm.position.x, lm.position.z, proj);
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  private drawCampMarkers(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    camps: readonly MinimapCampMarkerState[]
  ): void {
    for (const camp of camps) {
      if (camp.status === 'cleared' || camp.hasVisibleMonsters) continue;
      const pt = worldToMinimap(camp.x, camp.z, proj);

      if (camp.status === 'unspawned') {
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, camp.isBoss ? 5.5 : 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        continue;
      }

      if (camp.isBoss) {
        drawDiamond(ctx, pt.px, pt.py, 6.8);
        ctx.fillStyle = '#9333ea';
        ctx.fill();
        ctx.strokeStyle = '#f3e8ff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 4.4, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
  }

  private drawLiveMonster(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    monster: MinimapEntityMarker
  ): void {
    const pt = worldToMinimap(monster.x, monster.z, proj);
    const isBoss = monster.monsterType === 'vilemaw';

    if (isBoss) {
      drawDiamond(ctx, pt.px, pt.py, 7.2);
      ctx.fillStyle = '#a855f7';
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      return;
    }

    ctx.beginPath();
    ctx.arc(pt.px, pt.py, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawMinionBatch(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    minions: readonly MinimapEntityMarker[],
    fillColor: string
  ): void {
    if (minions.length === 0) return;
    const radius = 3.2;
    const tau = Math.PI * 2;
    ctx.beginPath();
    for (let i = 0; i < minions.length; i++) {
      const m = minions[i]!;
      const pt = worldToMinimap(m.x, m.z, proj);
      ctx.moveTo(pt.px + radius, pt.py);
      ctx.arc(pt.px, pt.py, radius, 0, tau);
    }
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  private drawAltar(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    altar: MinimapEntityMarker
  ): void {
    const pt = worldToMinimap(altar.x, altar.z, proj);
    const teamKey = altar.controllingTeam ?? 'neutral';
    const colors = TEAM_COLORS[teamKey];
    const isLocked =
      altar.altarState === 'LOCKED_PRE_MATCH' || altar.altarState === 'LOCKED_POST_CAPTURE';

    drawDiamond(ctx, pt.px, pt.py, 6.2);
    ctx.fillStyle = isLocked ? '#334155' : colors.fill;
    ctx.fill();
    ctx.strokeStyle = colors.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const progress = altar.altarProgress;
    if (
      !isLocked &&
      progress !== undefined &&
      progress > 0.01 &&
      (altar.altarState === 'CAPTURING' || progress < 0.99)
    ) {
      const capKey = altar.altarCapturingTeam ?? teamKey;
      const capColor = TEAM_COLORS[capKey].fill;
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.min(1, progress) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 9.2, startAngle, endAngle);
      ctx.strokeStyle = capColor;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  }

  private drawObjective(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    obj: MinimapEntityMarker
  ): void {
    if (obj.isDead) return;
    const pt = worldToMinimap(obj.x, obj.z, proj);
    const colors = TEAM_COLORS[obj.team];
    const objDef = obj.objectiveId ? HARVEST_VALLEY_OBJECTIVES[obj.objectiveId] : undefined;
    const objType = objDef?.type ?? 'outer_turret';

    if (objType === 'nexus') {
      drawDiamond(ctx, pt.px, pt.py, 8.2);
      ctx.fillStyle = colors.fill;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else if (objType === 'inhibitor') {
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 5.8, 0, Math.PI * 2);
      ctx.fillStyle = colors.fill;
      ctx.fill();
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (objType === 'fountain_turret') {
      drawDiamond(ctx, pt.px, pt.py, 5.2);
      ctx.fillStyle = colors.fill;
      ctx.fill();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    } else {
      // Turret glyph
      const size = 8.4;
      ctx.fillStyle = colors.fill;
      ctx.fillRect(pt.px - size * 0.5, pt.py - size * 0.5, size, size);
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pt.px - size * 0.5, pt.py - size * 0.5, size, size);
    }
  }

  private drawChampionPortrait(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    champ: MinimapEntityMarker
  ): void {
    const pt = worldToMinimap(champ.x, champ.z, proj);
    const radius = champ.isLocal ? 13.5 : 12;
    const colors = TEAM_COLORS[champ.team];
    const champId = champ.championId ?? DEFAULT_CHAMPION_ID;
    const img = champId === 'dummy' ? null : this.getOrLoadPortrait(champId);

    ctx.save();
    if (champ.isDead) {
      ctx.globalAlpha = 0.35;
    } else if (champ.isHiddenInBush) {
      ctx.globalAlpha = 0.76;
    }

    const hasGoldRing = champ.isLocal && !champ.isDead;
    const padRadius = radius + 4;
    if (img && img.complete && img.naturalWidth > 0) {
      const badgeKey = `${champId}:${radius}:${champ.team}:${hasGoldRing ? 1 : 0}`;
      let badge = this.portraitBadgeCache.get(badgeKey);
      if (!badge) {
        const scale = 2;
        const size = Math.ceil(padRadius * 2 * scale);
        const cx = size * 0.5;
        const rScaled = radius * scale;
        badge = document.createElement('canvas');
        badge.width = size;
        badge.height = size;
        const bctx = badge.getContext('2d');
        if (bctx) {
          bctx.save();
          bctx.beginPath();
          bctx.arc(cx, cx, rScaled, 0, Math.PI * 2);
          bctx.clip();
          const srcSize = Math.min(img.naturalWidth, img.naturalHeight);
          const sx = (img.naturalWidth - srcSize) * 0.5;
          const sy = (img.naturalHeight - srcSize) * 0.5;
          bctx.drawImage(img, sx, sy, srcSize, srcSize, cx - rScaled, cx - rScaled, rScaled * 2, rScaled * 2);
          bctx.restore();

          bctx.beginPath();
          bctx.arc(cx, cx, rScaled, 0, Math.PI * 2);
          bctx.strokeStyle = colors.fill;
          bctx.lineWidth = 2.4 * scale;
          bctx.stroke();

          if (hasGoldRing) {
            bctx.beginPath();
            bctx.arc(cx, cx, (radius + 2.2) * scale, 0, Math.PI * 2);
            bctx.strokeStyle = '#facc15';
            bctx.lineWidth = 1.5 * scale;
            bctx.stroke();
          }
        }
        this.portraitBadgeCache.set(badgeKey, badge);
      }
      ctx.drawImage(badge, Math.round(pt.px - padRadius), Math.round(pt.py - padRadius), padRadius * 2, padRadius * 2);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(pt.px - radius, pt.py - radius, radius * 2, radius * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(champId.charAt(0).toUpperCase(), pt.px, pt.py + 0.5);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius, 0, Math.PI * 2);
      ctx.strokeStyle = colors.fill;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      if (hasGoldRing) {
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, radius + 2.2, 0, Math.PI * 2);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Stealth-in-bush indicator ring
    if (champ.isHiddenInBush && !champ.isDead) {
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, radius + 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#22c55e';
      ctx.setLineDash([3, 2]);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  private drawPlannedPath(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    waypoints: readonly Vector2D[]
  ): void {
    if (waypoints.length < 2) return;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < waypoints.length; i++) {
      const pt = worldToMinimap(waypoints[i]!.x, waypoints[i]!.z, proj);
      if (i === 0) ctx.moveTo(pt.px, pt.py);
      else ctx.lineTo(pt.px, pt.py);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Subtle dark backing for high contrast over both bright terrain and FoW
    ctx.strokeStyle = 'rgba(9, 13, 22, 0.72)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(103, 232, 249, 0.92)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Destination endpoint pip
    const dest = waypoints[waypoints.length - 1]!;
    const destPt = worldToMinimap(dest.x, dest.z, proj);
    ctx.beginPath();
    ctx.arc(destPt.px, destPt.py, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = '#67e8f9';
    ctx.fill();
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  private drawCameraTrapezoid(
    ctx: CanvasRenderingContext2D,
    proj: MinimapProjection,
    footprint: readonly Vector2D[]
  ): void {
    if (footprint.length < 3) return;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < footprint.length; i++) {
      const corner = footprint[i]!;
      const pt = worldToMinimap(corner.x, corner.z, proj);
      if (i === 0) ctx.moveTo(pt.px, pt.py);
      else ctx.lineTo(pt.px, pt.py);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.86)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  private drawClickRipples(ctx: CanvasRenderingContext2D, proj: MinimapProjection): void {
    const now = performance.now();
    const durationMs = 450;

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const ripple = this.ripples[i]!;
      const elapsed = now - ripple.createdAtMs;
      if (elapsed >= durationMs) {
        this.ripples.splice(i, 1);
        continue;
      }
      const progress = elapsed / durationMs;
      const pt = worldToMinimap(ripple.x, ripple.z, proj);
      ctx.beginPath();
      ctx.arc(pt.px, pt.py, 3 + progress * 10, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(34, 211, 238, ${(1 - progress).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  private getOrLoadPortrait(championId: string): HTMLImageElement | null {
    if (this.failedPortraits.has(championId)) return null;
    const cached = this.portraitCache.get(championId);
    if (cached) return cached;

    if (typeof Image === 'undefined') return null;
    const img = new Image();
    img.onerror = () => {
      this.failedPortraits.add(championId);
    };
    img.src = `/champion_icons/${championId}.png`;
    this.portraitCache.set(championId, img);
    return img;
  }
}

function tracePolygon(
  ctx: CanvasRenderingContext2D,
  polygon: readonly Vector2D[],
  proj: MinimapProjection
): void {
  ctx.beginPath();
  for (let i = 0; i < polygon.length; i++) {
    const pt = worldToMinimap(polygon[i]!.x, polygon[i]!.z, proj);
    if (i === 0) ctx.moveTo(pt.px, pt.py);
    else ctx.lineTo(pt.px, pt.py);
  }
  ctx.closePath();
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
}

export function isMaskPointVisible(
  fogMask: MinimapFogMaskData | null,
  worldX: number,
  worldZ: number
): boolean {
  if (!fogMask || fogMask.cols <= 0 || fogMask.rows <= 0) return false;
  const cellW = fogMask.gridWidthMeters / fogMask.cols;
  const cellH = fogMask.gridDepthMeters / fogMask.rows;
  const ix = Math.floor((worldX - fogMask.boundsMinX) / cellW);
  const iz = Math.floor((worldZ - fogMask.boundsMinZ) / cellH);
  if (ix < 0 || ix >= fogMask.cols || iz < 0 || iz >= fogMask.rows) return false;
  return (fogMask.data[iz * fogMask.cols + ix] ?? 0) >= 128;
}
