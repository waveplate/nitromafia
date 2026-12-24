import { defineConfig } from 'vite';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { optionalAssets } from './scripts/asset-files.mjs';

const proxy={'/api':{target:process.env.NITRO_DISCOVERY_URL||'http://127.0.0.1:4434',changeOrigin:false}};
export default defineConfig(({ mode }) => {
  const basic = mode === 'basic';
  let output;
  return {
    server: { proxy }, preview: { proxy },
    define: { __NITRO_LOCAL_ASSETS__: JSON.stringify(basic ? { carModel: false, recordedAudio: false } : optionalAssets()) },
    plugins: [{
      name: 'omit-optional-game-assets',
      configResolved(config) { output = resolve(config.root, config.build.outDir); },
      writeBundle() {
        if (!basic) return;
        for (const path of ['models', 'audio/rocket-league']) rmSync(resolve(output, path), { recursive: true, force: true });
      },
    }],
  };
});
