export const EXHAUST_DEFAULTS = {
  quality: 'automatic',
  nearDistance: 50,
  screenCoverage: 35,
  vertical: 10.00,
  length: 123,
  radius: 16.8,
  taper: 0.00,
  convergence: 0.50,
  fillet: 0.250,
  entryRadius: 0.10,
  entryFade: 0.000,
  cavityGlow: 600.00,
  spacing: 0.190,
  sharpness: 1.45,
  orangeIntensity: 0.11,
  diskGlow: 1.65,
  blueIntensity: 1.65,
  mantleTranslucency: 0.10,
  turbulence: 1.55,
  flutterFreq: 1.0,
  flutterSpeed: 200.0
};

export const EXHAUST_FIELDS = [
  ['nearDistance', 'Close-up fade distance (cm)', 0, 200, 5],
  ['screenCoverage', 'Screen coverage limit (%)', 5, 100, 5],
  ['vertical', 'Vertical center (Z)', 0, 25, 0.1],
  ['length', 'Plume length', 20, 500, 1],
  ['radius', 'Plume radius', 1, 30, 0.1],
  ['taper', 'Plume taper', 0, 1, 0.01],
  ['convergence', 'Stack convergence', -0.5, 0.5, 0.01],
  ['fillet', 'Corner fillet (radius)', 0, 0.5, 0.005],
  ['entryRadius', 'Nozzle throat radius', 0.05, 1, 0.01],
  ['entryFade', 'Entrance fade length', 0, 0.2, 0.005],
  ['cavityGlow', 'Plume cavity glow', 0, 600, 1],
  ['spacing', 'Shock spacing (count)', 0.01, 0.4, 0.005],
  ['sharpness', 'Diamond sharpness', 0.1, 5, 0.01],
  ['orangeIntensity', 'Orange core intensity', 0, 10, 0.01],
  ['diskGlow', 'Hot Mach disk glow', 0, 10, 0.05],
  ['blueIntensity', 'Blue mantle intensity', 0, 10, 0.01],
  ['mantleTranslucency', 'Mantle translucency', 0.1, 10, 0.05],
  ['turbulence', 'Turbulence strength', 0, 10, 0.05],
  ['flutterFreq', 'Flutter frequency', 0, 200, 0.5],
  ['flutterSpeed', 'Flutter speed', 0, 200, 0.5]
];

export function exhaustValue(config, key) {
  return config?.[key] ?? EXHAUST_DEFAULTS[key];
}

export function setExhaustValue(config, key, value) {
  config[key] = value;
}

export function sanitizeExhaustConfig(saved = {}) {
  const config = { ...EXHAUST_DEFAULTS };
  if (!saved || typeof saved !== 'object') return config;
  if (['automatic', 'full', 'simple'].includes(saved.quality)) config.quality = saved.quality;
  for (const [key,, min, max, step] of EXHAUST_FIELDS) {
    const value = saved[key];
    if (value !== undefined && Number.isFinite(Number(value))) {
      config[key] = Number(Number(value).toFixed(step < 0.01 ? 3 : 2));
    }
  }
  return config;
}

export function loadExhaustConfig() {
  try {
    return sanitizeExhaustConfig(JSON.parse(localStorage.getItem('nitromafia-exhaust') || '{}') || {});
  } catch {
    return sanitizeExhaustConfig();
  }
}
