import { IMapProvider, LandmarkDefinition, LandmarkType, MapDefinition, SpawnPoint } from './types';
import harvestValleyData from './data/harvest_valley.json';

const LANDMARK_TYPES: ReadonlySet<string> = new Set<LandmarkType>([
  'fountain',
  'nexus',
  'inhibitor',
  'turret',
  'altar',
  'relic',
  'vilemaw',
  'monster_camp',
  'bush',
]);

function parseMapTeam(raw: string): 'blue' | 'red' | 'neutral' {
  if (raw === 'blue' || raw === 'red' || raw === 'neutral') return raw;
  throw new Error(`Invalid map team: ${raw}`);
}

function parseLandmarkType(raw: string): LandmarkType {
  if (LANDMARK_TYPES.has(raw)) return raw as LandmarkType;
  throw new Error(`Invalid landmark type: ${raw}`);
}

function parseHarvestValleyMap(raw: typeof harvestValleyData): MapDefinition {
  const spawns: SpawnPoint[] = raw.spawns.map((s) => ({
    ...s,
    team: parseMapTeam(s.team),
  }));
  const landmarks: LandmarkDefinition[] = raw.landmarks.map((l) => ({
    ...l,
    type: parseLandmarkType(l.type),
    team: parseMapTeam(l.team),
  }));
  return {
    ...raw,
    spawns,
    landmarks,
  };
}

export const HARVEST_VALLEY_MAP: MapDefinition = parseHarvestValleyMap(harvestValleyData);

export class HarvestValleyMapProvider implements IMapProvider {
  async loadMap(_mapId?: string): Promise<MapDefinition> {
    return HARVEST_VALLEY_MAP;
  }
}
