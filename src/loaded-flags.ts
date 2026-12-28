import { DefaultsCollection, type Flag, type FlagManager } from '@zenmanage/sdk';

/**
 * The flags in the manager's rules, evaluated for its context, and never its defaults. An empty
 * list means that no rules have loaded, or that they hold no flags.
 *
 * `manager.all()` can't be used for that: when the rules can't be loaded, it may answer with the
 * manager's defaults (versions of `@zenmanage/sdk` after 5.3.2 do), and here those include the
 * server's values. So this asks a copy that has no defaults. The copy shares the manager's
 * rules, so asking it makes no request of its own.
 */
export async function loadedFlags(manager: FlagManager): Promise<Flag[]> {
  return manager.withDefaults(new DefaultsCollection()).all();
}
