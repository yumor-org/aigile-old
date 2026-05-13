import type { ILabelGateway, LabelDefinition } from '../../application/ports/ILabelGateway.js';
import { bashExec } from '../shell/BashRunner.js';

export class GhCliLabelGateway implements ILabelGateway {
  async createLabel(label: LabelDefinition): Promise<boolean> {
    try {
      await bashExec('gh', [
        'label',
        'create',
        label.name,
        '--color',
        label.color,
        '--description',
        label.description,
      ]);
      return true;
    } catch {
      return false;
    }
  }
}
