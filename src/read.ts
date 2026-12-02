import type { Flag, FlagValue } from '@zenmanage/sdk';
import type { WidenFlagValue } from './types';

/**
 * Reads a flag as the type of `defaultValue`. The accessors only read their own flag type, so a
 * flag of another type gives `false`, `0`, `''` or `{}`, never a converted value.
 */
export function readFlag<T extends FlagValue>(flag: Flag, defaultValue: T): WidenFlagValue<T> {
  if (typeof defaultValue === 'boolean') {
    // Not `asBool()`: it is `true` for every string, number and JSON flag, which would turn a
    // mistyped flag on.
    return flag.isEnabled() as WidenFlagValue<T>;
  }

  if (typeof defaultValue === 'number') {
    return flag.asNumber() as WidenFlagValue<T>;
  }

  if (typeof defaultValue === 'string') {
    return flag.asString() as WidenFlagValue<T>;
  }

  return flag.asJson() as WidenFlagValue<T>;
}
