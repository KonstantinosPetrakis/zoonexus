import { scarecrow } from '../shared/scarecrow';
import type { DraftOptions } from '../shared/sculpt';

export function createScarecrowCaptainModel(options: DraftOptions = {}) {
  return scarecrow(true, options);
}
