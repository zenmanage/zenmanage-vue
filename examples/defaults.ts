import { createApp, defineComponent, h } from 'vue';
import { DefaultsCollection } from '@zenmanage/sdk';
import { createZenmanagePlugin, useConfig, useVariant } from '@zenmanage/vue';

// Used by reads that name no default of their own.
const defaults = DefaultsCollection.fromObject({
  'checkout-flow': 'one-page',
});

const App = defineComponent({
  setup() {
    // No default here, so a missing flag gives the collection's 'one-page'.
    const checkout = useVariant('checkout-flow');
    // `useConfig` always takes its own default, which wins over the collection.
    const apiVersion = useConfig('api-version', 'v1');

    return () =>
      h('div', `checkout-flow=${checkout.variant.value} api-version=${apiVersion.value.value}`);
  },
});

const app = createApp(App);
app.use(
  createZenmanagePlugin({
    environmentToken: 'cli_your_client_key_here',
    defaults,
  })
);
app.mount('#app');
