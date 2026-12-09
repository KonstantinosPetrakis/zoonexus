import { crow } from '../shared/crow';
import type { DraftOptions } from '../shared/sculpt';

export function createOrchardBriarCrowModel(options: DraftOptions = {}) {
  return crow(false, options);
}
