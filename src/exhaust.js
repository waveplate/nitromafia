import * as T from 'three';
import { makeJetPlumeMaterial } from './jet-plume-material.js';
import { loadExhaustConfig, EXHAUST_DEFAULTS } from './exhaust-config.js';
import { makeSimpleJetMaterial } from './simple-jet-material.js';

const STACKS = [-9.005, 9.005];
const HOLE_OFFSETS = [-2, -1, 0, 1, 2].map(i => i * 4.67);
const pitchAxis = new T.Vector3(0, 1, 0);

export class Exhaust {
  constructor(parent, config = null) {
    this.config = config ? { ...config } : loadExhaustConfig();
    this.group = new T.Group();
    this.group.name = 'JetExhaust';
    parent.add(this.group);
    this.level = 0;
    this.previewing = false;

    this.matrix = new T.Matrix4();
    this.scale = new T.Vector3();
    this.position = new T.Vector3();
    this.rotation = new T.Quaternion();
    this.localCamera = new T.Vector3();
    this.corner = new T.Vector3();
    this.viewProjection = new T.Matrix4();
    this.volumeMix = 1;

    // Unit bounding box translated so x is in [-1, 0]
    const geometry = new T.BoxGeometry(1, 2, 2);
    geometry.translate(-0.5, 0, 0);

    // 10 plumes: 5 stacked nozzles per burner output
    this.plumes = new T.InstancedMesh(geometry, makeJetPlumeMaterial(this.config), 10);
    this.plumes.frustumCulled = false;
    this.plumes.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.group.add(this.plumes);
    const simpleGeometry=new T.ConeGeometry(1,1,12,1,true);simpleGeometry.rotateZ(Math.PI/2);simpleGeometry.translate(-.5,0,0);
    this.simple=new T.InstancedMesh(simpleGeometry,makeSimpleJetMaterial(this.config),10);
    this.simple.frustumCulled=false;this.simple.instanceMatrix.setUsage(T.DynamicDrawUsage);this.group.add(this.simple);

    // Cavity glow texture for localized burner ports
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, '#ffe5c888');
    gradient.addColorStop(0.2, '#ff983d44');
    gradient.addColorStop(0.55, '#ff5a0b10');
    gradient.addColorStop(1, '#ff5a0b00');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;

    const haloMaterial = new T.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending
    });

    this.halos = [];
    for (const y of STACKS) {
      for (const off of HOLE_OFFSETS) {
        const sprite = new T.Sprite(haloMaterial);
        sprite.position.set(-50.8, y, this.config.vertical + off);
        this.group.add(sprite);
        this.halos.push(sprite);
      }
    }

    this.group.visible = false;
  }

  configure(newConfig) {
    Object.assign(this.config, newConfig);
    for (const key of ['spacing','diskGlow','blueIntensity','orangeIntensity']) {
      if (newConfig[key] !== undefined) this.simple.material.uniforms[key].value = newConfig[key];
    }
    const u = this.plumes.material.uniforms;
    if (newConfig.spacing !== undefined) u.spacing.value = newConfig.spacing;
    if (newConfig.sharpness !== undefined) u.sharpness.value = newConfig.sharpness;
    if (newConfig.orangeIntensity !== undefined) u.orangeIntensity.value = newConfig.orangeIntensity;
    if (newConfig.diskGlow !== undefined) u.diskGlow.value = newConfig.diskGlow;
    if (newConfig.blueIntensity !== undefined) u.blueIntensity.value = newConfig.blueIntensity;
    if (newConfig.mantleTranslucency !== undefined) u.mantleTranslucency.value = newConfig.mantleTranslucency;
    if (newConfig.turbulence !== undefined) u.turbulence.value = newConfig.turbulence;
    if (newConfig.flutterFreq !== undefined) u.flutterFreq.value = newConfig.flutterFreq;
    if (newConfig.flutterSpeed !== undefined) u.flutterSpeed.value = newConfig.flutterSpeed;
    if (newConfig.taper !== undefined) u.taperAmount.value = newConfig.taper;
    if (newConfig.fillet !== undefined) u.cornerFillet.value = newConfig.fillet;
    if (newConfig.entryRadius !== undefined) u.entryRadius.value = newConfig.entryRadius;
    if (newConfig.entryFade !== undefined) u.entryFade.value = newConfig.entryFade;
    if (newConfig.cavityGlow !== undefined) u.cavityGlow.value = newConfig.cavityGlow;

    if (newConfig.vertical !== undefined) {
      let idx = 0;
      for (const y of STACKS) {
        for (const off of HOLE_OFFSETS) {
          this.halos[idx++].position.set(-50.8, y, this.config.vertical + off);
        }
      }
    }
  }

  preview(enabled) {
    this.previewing = !!enabled;
  }

  update(time, boosting, enabled, dt) {
    this.effectsEnabled = !!enabled;
    const target = boosting || this.previewing ? 1 : 0;
    const step = Math.max(0, Math.min(0.1, dt)) / (target ? 0.09 : 0.12);
    this.level = T.MathUtils.clamp(this.level + Math.sign(target - this.level) * step, Math.min(target, this.level), Math.max(target, this.level));

    this.group.visible = this.level > 0;
    this.plumes.visible=!!enabled;this.simple.visible=!enabled;
    for(const halo of this.halos)halo.visible=!!enabled;
    if (!this.group.visible) return;

    const flicker = 0.985 + 0.01 * Math.sin(time * 28.0) + 0.005 * Math.sin(time * 48.0);
    const length = this.config.length * this.level * flicker;
    const radius = (this.config.radius * 0.4 + this.config.radius * 0.6 * this.level);

    const uniforms = this.plumes.material.uniforms;
    uniforms.time.value = time;
    uniforms.boost.value = this.level;
    this.simple.material.uniforms.time.value = time;
    this.plumeLength = length;
    this.plumeRadius = radius;

    this.scale.set(length, radius, radius);

    let idx = 0;
    for (const y of STACKS) {
      for (let k = 0; k < HOLE_OFFSETS.length; k++) {
        const offset = HOLE_OFFSETS[k];

        // Inward convergence angle toward center line
        const pitch = - (offset / 9.34) * (this.config.convergence * 0.12);
        this.rotation.setFromAxisAngle(pitchAxis, pitch);

        this.position.set(-50.6, y, this.config.vertical + offset);
        this.matrix.compose(this.position, this.rotation, this.scale);
        this.plumes.setMatrixAt(idx, this.matrix);
        this.simple.setMatrixAt(idx,this.matrix);

        this.halos[idx].position.set(-50.8, y, this.config.vertical + offset);
        this.halos[idx].scale.set(4 + 1.2 * this.level, 4 + 1.2 * this.level, 1);
        this.halos[idx].material.opacity = (0.2 + 0.3 * this.level) * (this.level > 0.05 ? 1 : 0);
        idx++;
      }
    }
    this.plumes.instanceMatrix.needsUpdate = true;
    this.simple.instanceMatrix.needsUpdate = true;
  }

  updateView(camera, dt) {
    if (!this.group.visible) return;
    this.group.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.localCamera);
    this.group.worldToLocal(this.localCamera);
    const length = this.plumeLength;
    const radius = this.plumeRadius;
    const dx = this.localCamera.x - T.MathUtils.clamp(this.localCamera.x, -50.6 - length, -50.6);
    const dy = Math.min(Math.abs(this.localCamera.y - 9.005), Math.abs(this.localCamera.y + 9.005));
    const dz = Math.max(0, Math.abs(this.localCamera.z - this.config.vertical) - 9.34);
    const surfaceDistance = Math.max(0, Math.hypot(dx, dy, dz) - radius);
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.group.matrixWorld);
    const projection = this.viewProjection.elements;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, inFront = 0;
    for (const x of [-50.6 - length, -50.6]) {
      for (const y of [-9.005 - radius, 9.005 + radius]) {
        for (const z of [this.config.vertical - 9.34 - radius, this.config.vertical + 9.34 + radius]) {
          const depth = projection[3] * x + projection[7] * y + projection[11] * z + projection[15];
          if (depth <= camera.near) continue;
          this.corner.set(x, y, z).applyMatrix4(this.viewProjection);
          inFront++;
          minX = Math.min(minX, this.corner.x);
          maxX = Math.max(maxX, this.corner.x);
          minY = Math.min(minY, this.corner.y);
          maxY = Math.max(maxY, this.corner.y);
        }
      }
    }
    const width = Math.max(0, Math.min(1, maxX) - Math.max(-1, minX)) * 0.5;
    const height = Math.max(0, Math.min(1, maxY) - Math.max(-1, minY)) * 0.5;
    const area = inFront === 0 ? 0 : inFront < 8 ? 1 : width * height;
    const fadeDistance = Math.max(0, this.config.nearDistance);
    const coverageLimit = T.MathUtils.clamp(this.config.screenCoverage / 100, 0.05, 1);
    const distanceDetail = fadeDistance === 0 ? 1 : T.MathUtils.smoothstep(surfaceDistance, fadeDistance * 0.25, fadeDistance);
    const coverageDetail = 1 - T.MathUtils.smoothstep(area, coverageLimit * 0.6, coverageLimit);
    let target = Math.min(distanceDetail, coverageDetail);
    if (this.config.quality === 'full') target = 1;
    if (this.config.quality === 'simple' || !this.effectsEnabled) target = 0;
    // Cut ray cost immediately on entering a plume, then restore detail gradually.
    this.volumeMix = Math.min(this.volumeMix, target + 0.1);
    this.volumeMix = T.MathUtils.damp(this.volumeMix, target, 14, Math.min(dt, 0.1));
    if (this.volumeMix < 0.015) this.volumeMix = 0;
    this.plumes.visible = this.effectsEnabled && this.volumeMix > 0;
    this.plumes.material.uniforms.detail.value = this.volumeMix;
    this.simple.visible = this.volumeMix < 0.999;
    this.simple.material.uniforms.opacity.value = (1 - this.volumeMix) * this.level;
    this.halos[0].material.opacity *= T.MathUtils.smoothstep(surfaceDistance, 5, 25);
  }
}
