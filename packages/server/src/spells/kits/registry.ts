import { ChampionSpellKit } from '../champion_kit';
import { IGNATIUS_KIT } from './ignatius_kit';
import { KIKICHA_KIT } from './kikicha_kit';
import { LILY_KIT } from './lily_kit';

export const CHAMPION_KIT_REGISTRY: Readonly<Record<string, ChampionSpellKit>> = {
  [KIKICHA_KIT.championId]: KIKICHA_KIT,
  [IGNATIUS_KIT.championId]: IGNATIUS_KIT,
  [LILY_KIT.championId]: LILY_KIT,
};

export function getChampionKit(championId?: string): ChampionSpellKit | undefined {
  return championId ? CHAMPION_KIT_REGISTRY[championId] : undefined;
}
