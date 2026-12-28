import { FlagManager, type DefaultsCollection, type Flag } from '@zenmanage/sdk';
import { vi } from 'vitest';

/**
 * Makes `all()` serve the manager's defaults when the rules can't be loaded, as versions of
 * `@zenmanage/sdk` after 5.3.2 do, so these tests hold whichever version is installed. Lasts
 * until the mocks are restored, after each test.
 */
export function serveDefaultsFromAll(): void {
  const { all } = FlagManager.prototype;

  vi.spyOn(FlagManager.prototype, 'all').mockImplementation(async function (
    this: FlagManager
  ): Promise<Flag[]> {
    const flags = await all.call(this);

    if (flags.length > 0 || this.getLoadError() === null) {
      return flags;
    }

    const { defaults } = this as unknown as { defaults: DefaultsCollection };
    return Promise.all(defaults.keys().map((key) => this.single(key)));
  });
}
