import fs from 'node:fs/promises';
import path from 'node:path';

export const assetDirectory = 'tools/asset_generation';
export const assetGroups = ['props', 'characters', 'projectiles', 'accessories'] as const;
export type AssetGroup = (typeof assetGroups)[number];

export async function listAssetFolders(group: AssetGroup) {
  const directory = path.resolve(assetDirectory, group);
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'shared')
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name }) => ({ id: name, folder: path.join(directory, name), group }));
}
