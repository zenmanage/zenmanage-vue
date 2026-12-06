import { defineComponent } from 'vue';
import { useGateFlag } from './composables';

/**
 * Renders its default slot while the flag is on. Without a `defaultValue`, a missing flag takes
 * the plugin's `defaults` entry, else `false`. Slots:
 *
 * - `default`: the flag is on (or off, with `invert`)
 * - `disabled`: the flag is off
 * - `loading`: the flag hasn't resolved yet
 */
export const FlagGate = defineComponent({
  name: 'FlagGate',
  props: {
    flagKey: { type: String, required: true },
    // `undefined`, not `false`: Vue casts an absent Boolean prop to `false`, which would hide
    // "no default named" from the plugin's `defaults`.
    defaultValue: { type: Boolean, default: undefined },
    invert: { type: Boolean, default: false },
  },
  setup(props, { slots }) {
    const { value, isLoading } = useGateFlag(
      () => props.flagKey,
      () => props.defaultValue
    );

    return () => {
      if (isLoading.value) {
        return slots.loading ? slots.loading() : null;
      }

      const enabled = props.invert ? !value.value : value.value;

      if (!enabled) {
        return slots.disabled ? slots.disabled() : null;
      }

      return slots.default ? slots.default() : null;
    };
  },
});
