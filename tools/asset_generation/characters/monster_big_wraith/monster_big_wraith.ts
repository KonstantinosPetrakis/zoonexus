import { crow } from '../shared/crow';
import type { DraftOptions } from '../shared/sculpt';

export function createElderBriarCrowModel(options: DraftOptions = {}) {
  return crow(true, options);
}
