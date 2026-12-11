import type { Flag, FlagValue } from '@zenmanage/sdk';
import type { WidenFlagValue } from './types';

/**
 * Reads a flag as the type of `defaultValue`. The accessors only read their own flag type, so a
 * flag of another type gives `false`, `0`, `''`, `{}` or `[]`, never a converted value.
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

  return asDefaultShape(flag.asJson(), defaultValue) as WidenFlagValue<T>;
}

/**
 * Reads a value from a bootstrap payload as `readFlag` reads the flag it came from. A payload
 * built from the flags' own values can hold a value of another type than `defaultValue`, and the
 * server read that flag as `false`, `0`, `''`, `{}` or `[]`.
 */
export function readPayloadValue<T extends FlagValue>(
  value: FlagValue,
  defaultValue: T
): WidenFlagValue<T> {
  if (typeof defaultValue === 'boolean') {
    return (value === true) as WidenFlagValue<T>;
  }

  if (typeof defaultValue === 'number') {
    return (typeof value === 'number' ? value : 0) as WidenFlagValue<T>;
  }

  if (typeof defaultValue === 'string') {
    return (typeof value === 'string' ? value : '') as WidenFlagValue<T>;
  }

  const json = typeof value === 'object' && value !== null ? value : {};
  return asDefaultShape(json, defaultValue) as WidenFlagValue<T>;
}

/**
 * `asJson()` gives `{}` for a flag without JSON, and a JSON flag may hold an object. Neither can
 * stand in for an array: the caller is typed to get one and may call `map` on it. Every other
 * value is returned as it is.
 */
function asDefaultShape(value: FlagValue, defaultValue: FlagValue): FlagValue {
  return Array.isArray(defaultValue) && !Array.isArray(value) ? [] : value;
}
