/*
 * WebGL adaptation of aeronautic's plume field and radiative-transfer approach.
 * Copyright (c) 2026 Romain Le Gall. MIT; see /licenses/aeronautic.txt.
 * Source: packages/afterburner/src/tsl/plume.ts and afterburner-material.ts
 * https://github.com/Romainlg29/aeronautic/tree/db04669b94ce7aa81ccf1ab87dd229e18f78456f
 * Simplified field, elliptical burner stacks, bounded ray steps and artistic colours.
 */
import * as T from 'three';
import { getExhaustNoise } from './exhaust-noise.js';
import { EXHAUST_DEFAULTS } from './exhaust-config.js';

export function makeJetPlumeMaterial(config = EXHAUST_DEFAULTS) {
  return new T.ShaderMaterial({
    name: 'VolumetricJetExhaust',
    uniforms: {
      time: { value: 0 },
      boost: { value: 0 },
      detail: { value: 1 },
      noiseVolume: { value: getExhaustNoise() },
      spacing: { value: config.spacing },
      sharpness: { value: config.sharpness },
      orangeIntensity: { value: config.orangeIntensity },
      diskGlow: { value: config.diskGlow },
      blueIntensity: { value: config.blueIntensity },
      mantleTranslucency: { value: config.mantleTranslucency },
      turbulence: { value: config.turbulence },
      flutterFreq: { value: config.flutterFreq },
      flutterSpeed: { value: config.flutterSpeed },
      taperAmount: { value: config.taper },
      cornerFillet: { value: config.fillet },
      entryRadius: { value: config.entryRadius },
      entryFade: { value: config.entryFade },
      cavityGlow: { value: config.cavityGlow },
      isIndividual: { value: 1.0 }
    },
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    toneMapped: true,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.OneFactor,
    blendDstAlpha: T.OneMinusSrcAlphaFactor,
    vertexShader: `
      varying vec3 vPosition;
      varying vec3 vCamera;
      varying vec3 vSize;
      varying float vSeed;

      void main() {
        mat4 world = modelMatrix * instanceMatrix;
        vPosition = position;
        vCamera = (inverse(world) * vec4(cameraPosition, 1.0)).xyz;
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSeed = instanceMatrix[3].y * 0.13;
        gl_Position = projectionMatrix * viewMatrix * world * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform float boost;
      uniform float detail;
      uniform highp sampler3D noiseVolume;

      uniform float spacing;
      uniform float sharpness;
      uniform float orangeIntensity;
      uniform float diskGlow;
      uniform float blueIntensity;
      uniform float mantleTranslucency;
      uniform float turbulence;
      uniform float flutterFreq;
      uniform float flutterSpeed;
      uniform float taperAmount;
      uniform float cornerFillet;
      uniform float entryRadius;
      uniform float entryFade;
      uniform float cavityGlow;
      uniform float isIndividual;

      varying vec3 vPosition;
      varying vec3 vCamera;
      varying vec3 vSize;
      varying float vSeed;

      vec2 span(vec3 origin, vec3 direction) {
        vec3 inv = 1.0 / (direction + vec3(0.000001));
        vec3 a = (vec3(-1.0, -1.0, -1.0) - origin) * inv;
        vec3 b = (vec3(0.0, 1.0, 1.0) - origin) * inv;
        vec3 near = min(a, b);
        vec3 far = max(a, b);
        return vec2(max(0.0, max(max(near.x, near.y), near.z)), min(min(far.x, far.y), far.z));
      }

      void field(vec3 p, out float density, out vec3 source) {
        float x = -p.x; // 0.0 at nozzle, 1.0 at tail

        // 1. Aerodynamic plume taper
        float shape = 1.0 - taperAmount * smoothstep(0.04, 1.0, x);
        vec2 across = p.yz / shape;

        // Turbulence & flutter with dynamic frequency and speed
        float flutter = x * x * turbulence * 0.12;
        across += vec2(
          sin(x * flutterFreq - time * flutterSpeed + vSeed),
          cos(x * (flutterFreq * 1.13) - time * (flutterSpeed * 1.1) - vSeed)
        ) * flutter;

        float r = length(across);

        // Cylindrical envelope
        float envelope = exp2(-r * r * 3.0) * (1.0 - smoothstep(0.85, 1.0, r));

        // Corner fillet & nozzle throat flare
        float flare = 1.0;
        if (cornerFillet > 0.001 && x < cornerFillet) {
          float u = x / cornerFillet;
          flare = entryRadius + (1.0 - entryRadius) * sqrt(max(0.0, 1.0 - pow(1.0 - u, 2.0)));
        }
        float cornerMask = (cornerFillet > 0.001) ? (1.0 - smoothstep(flare * 0.85, flare, r)) : 1.0;

        // Soft axial fade-in at nozzle face
        float axialFade = (entryFade > 0.001) ? smoothstep(0.0, entryFade, x) : 1.0;

        float outlets;
        if (isIndividual > 0.5) {
          outlets = exp2(-r * r * 2.8);
        } else {
          vec2 lateral = p.yz * vSize.yz;
          float row = clamp(floor(lateral.y / 4.67 + 0.5), -2.0, 2.0) * 4.67;
          float outletDistance = length(vec2(lateral.x, lateral.y - row)) / 2.2;
          outlets = exp2(-outletDistance * outletDistance * 2.5);
        }
        float merge = smoothstep(0.0, 0.12, x);

        // Soft dissipation towards tail
        float window = 1.0 - smoothstep(0.55, 1.0, x);

        // Procedural noise
        float noise = texture(noiseVolume, vec3(x * 0.8 - time * 0.7, p.y * 0.25 + vSeed, p.z * 0.25 + 0.37)).r;
        density = mix(outlets, envelope, merge) * window * (0.80 + noise * 0.20) * (0.5 + 0.5 * mantleTranslucency) * cornerMask * axialFade;

        // 2. Aeronautic Shock Train (Mach Diamonds)
        float cells = x / max(spacing, 0.005) - 0.25;
        float u = fract(cells);

        float inviscid = max(0.30, 0.45 * (1.0 - x * 0.22));
        float rCore = r / inviscid;

        float axialDiamond = abs(u - 0.5) * 2.0;
        float diamondDist = axialDiamond + (rCore / max(0.85 * sharpness, 0.01));

        float diamondFill = smoothstep(1.05, 0.70, diamondDist);
        float shockSheet = exp(-pow((diamondDist - 0.92) / max(0.10 / sharpness, 0.01), 2.0)) * 1.4;

        float nodeCenter = 1.0 - smoothstep(0.0, 0.15, abs(u - 0.5));
        float machDisk = nodeCenter * exp(-rCore * rCore * 12.0);

        float started = smoothstep(-0.10, 0.05, cells);
        float downstream = max(cells, 0.0) * spacing;
        float decay = exp(-downstream * 2.2);

        float diamondPattern = max(diamondFill * 0.85, shockSheet) * started * decay * smoothstep(0.05, 0.4, boost);
        float diskPattern = machDisk * started * decay * smoothstep(0.05, 0.4, boost);

        // 3. Spatially-Separated Blue & Orange Colors
        float blueSleeve = exp(-pow((r - 0.50) / 0.28, 2.0)) * (0.7 + 0.3 * noise);
        float blueShear = exp(-pow((r - 0.72) / 0.16, 2.0)) * 0.8;
        vec3 blueMantle = (vec3(0.02, 0.18, 1.6) * blueSleeve + vec3(0.05, 0.50, 1.8) * blueShear) * blueIntensity * window * cornerMask * axialFade;

        vec3 amberShock = vec3(4.5, 1.25, 0.04) * diamondPattern * orangeIntensity;
        vec3 goldDiamond = vec3(5.2, 3.4, 0.25) * pow(diamondPattern, 2.2) * (orangeIntensity * 0.85);
        vec3 whiteHotDisk = vec3(5.8, 5.0, 3.2) * diskPattern * diskGlow;

        vec3 incandescentDiamonds = amberShock + goldDiamond + whiteHotDisk;

        // Deep cavity glow strictly localized inside nozzle hole
        float cavityPoint = (1.0 - smoothstep(0.0, 0.025, x)) * exp(-r * r * 35.0);
        vec3 cavityOrange = vec3(3.5, 1.25, 0.1) * cavityPoint * cavityGlow * (orangeIntensity * 0.5);

        source = blueMantle + incandescentDiamonds + cavityOrange;
      }

      void main() {
        // Reject most fragments before ray marching during the near-camera fade.
        if (detail < 0.999) {
          float coverage = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
          if (coverage > detail) discard;
        }
        vec3 ray = normalize(vPosition - vCamera);
        vec2 hit = span(vCamera, ray);
        if (hit.y <= hit.x) discard;

        vec3 physicalRay = normalize(ray * vSize);
        float steps = ceil(mix(6.0, mix(18.0, 36.0, abs(physicalRay.x)), detail));
        float stepSize = (hit.y - hit.x) / steps;
        float physicalStep = length(ray * vSize) * stepSize;

        vec3 light = vec3(0.0);
        float transmittance = 1.0;

        for (int i = 0; i < 36; i++) {
          if (float(i) >= steps) break;
          vec3 p = vCamera + ray * (hit.x + (float(i) + 0.5) * stepSize);
          float density;
          vec3 source;
          field(p, density, source);
          float alpha = 1.0 - exp(-density * physicalStep * 0.045);
          light += transmittance * source * alpha;
          transmittance *= 1.0 - alpha;
          if (transmittance < 0.015) break;
        }

        float alpha = 1.0 - transmittance;
        if (alpha < 0.001) discard;

        gl_FragColor = vec4(light / max(alpha, 0.0001), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }
    `
  });
}
