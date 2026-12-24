// Vite resolves optional local inputs once at startup/build time. Direct imports
// outside Vite retain the existing asset-backed behavior.
export const localAssets = typeof __NITRO_LOCAL_ASSETS__ === 'undefined'
  ? { carModel: true, recordedAudio: true }
  : __NITRO_LOCAL_ASSETS__;
