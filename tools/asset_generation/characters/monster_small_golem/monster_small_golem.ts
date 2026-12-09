import { scarecrow } from '../shared/scarecrow';
import type { DraftOptions } from '../shared/sculpt';

export function createScarecrowBanditModel(options: DraftOptions = {}) {
  return scarecrow(false, options);
}
