import { BOOTS_AND_COMPONENTS_MECHANICS, PURE_STAT_ITEM_IDS } from './mechanics/boots_and_components';
import { CONSUMABLES_AND_JUNGLE_MECHANICS } from './mechanics/consumables_and_jungle';
import { MARKSMAN_AND_FIGHTER_MECHANICS } from './mechanics/marksman_and_fighter';
import { TANK_AND_SUPPORT_MECHANICS } from './mechanics/tank_and_support';
import { TEAR_AND_MAGE_MECHANICS } from './mechanics/tear_and_mage';
import { ItemMechanicsSpec } from './types';

export { PURE_STAT_ITEM_IDS };

const PURE_STAT_ENTRIES: Record<string, ItemMechanicsSpec> = Object.fromEntries(
  PURE_STAT_ITEM_IDS.map((itemId): [string, ItemMechanicsSpec] => [
    itemId,
    {
      itemId,
      category: 'pure_stat',
    },
  ])
);

export const ITEM_MECHANICS_BY_ID: Readonly<Record<string, ItemMechanicsSpec>> = {
  ...PURE_STAT_ENTRIES,
  ...BOOTS_AND_COMPONENTS_MECHANICS,
  ...CONSUMABLES_AND_JUNGLE_MECHANICS,
  ...TEAR_AND_MAGE_MECHANICS,
  ...MARKSMAN_AND_FIGHTER_MECHANICS,
  ...TANK_AND_SUPPORT_MECHANICS,
};

export const PASSIVE_ACTIVE_ITEM_IDS: readonly string[] = Object.keys(ITEM_MECHANICS_BY_ID)
  .filter((id) => !PURE_STAT_ITEM_IDS.includes(id))
  .sort();

export function getItemMechanics(itemId: string): ItemMechanicsSpec | undefined {
  return ITEM_MECHANICS_BY_ID[itemId];
}
