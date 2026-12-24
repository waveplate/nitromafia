import { AdditiveBlending, DoubleSide, ShaderMaterial } from 'three';

export function makeSimpleJetMaterial(config) {
  return new ShaderMaterial({
    uniforms: {
      opacity: { value: 1 },
      time: { value: 0 },
      spacing: { value: config.spacing },
      diskGlow: { value: config.diskGlow },
      blueIntensity: { value: config.blueIntensity },
      orangeIntensity: { value: config.orangeIntensity },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    blending: AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal, vView;
      void main() {
        vUv = uv;
        vec4 viewPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vNormal = normalMatrix * transpose(inverse(mat3(instanceMatrix))) * normal;
        vView = -viewPosition.xyz;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform float opacity, time, spacing, diskGlow, blueIntensity, orangeIntensity;
      varying vec2 vUv;
      varying vec3 vNormal, vView;
      void main() {
        float axial = vUv.y;
        float tail = 1.0 - smoothstep(0.4, 1.0, axial);
        float cell = fract(axial / max(spacing, 0.01));
        float shock = exp(-pow((cell - 0.5) * 8.0, 2.0));
        float flutter = 0.93 + 0.07 * sin(axial * 24.0 - time * 30.0);
        vec3 blue = vec3(0.06, 0.32, 1.5) * max(0.5, blueIntensity);
        vec3 hot = vec3(0.8, 1.2, 1.8) * shock * min(diskGlow, 3.0) * 0.45;
        vec3 nozzle = vec3(2.0, 0.6, 0.06) * (1.0 - smoothstep(0.0, 0.07, axial)) * orangeIntensity;
        float softEdge = sqrt(abs(dot(normalize(vNormal), normalize(vView))));
        gl_FragColor = vec4((blue + hot + nozzle) * flutter, tail * opacity * softEdge * 0.5);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
