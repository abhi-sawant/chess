// Generates the PWA icon set next to public/favicon.svg. Run `npm run icons` after changing the logo.
import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// iOS and Android masks crop the edges, so those icons get padding on the brand's deep green (--hero).
const padded = { padding: 0.24, resizeOptions: { background: '#0F5C42' } };

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, ...padded },
    apple: { ...minimal2023Preset.apple, ...padded },
  },
  images: ['public/favicon.svg'],
});
