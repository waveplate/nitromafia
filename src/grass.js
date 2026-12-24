import * as T from 'three';

const CELL_SIZE = 28;
const PATCH_RADIUS = 40;
const BLADES_PER_CELL = 3;

export class Grass {
  constructor(scene, turfTexture) {
    this.enabled = true;
    this.origin = new T.Vector2();
    this.viewer = new T.Vector2();
    this.heightFade = { value: 1 };

    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute([-.6, 0, 0, .6, 0, 0, 0, .18, 1], 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, .5, 1], 2));
    const cells = [], blades = [];
    for (let y = -PATCH_RADIUS; y <= PATCH_RADIUS; y++) {
      for (let x = -PATCH_RADIUS; x <= PATCH_RADIUS; x++) {
        for (let blade = 0; blade < BLADES_PER_CELL; blade++) {
          cells.push(x, y);
          blades.push(blade);
        }
      }
    }
    geometry.setAttribute('grassCell', new T.InstancedBufferAttribute(new Float32Array(cells), 2));
    geometry.setAttribute('grassBlade', new T.InstancedBufferAttribute(new Float32Array(blades), 1));
    geometry.instanceCount = blades.length;

    const material = new T.MeshLambertMaterial({ map: turfTexture, side: T.DoubleSide });
    material.onBeforeCompile = shader => {
      shader.uniforms.grassOrigin = { value: this.origin };
      shader.uniforms.grassViewer = { value: this.viewer };
      shader.uniforms.grassHeightFade = this.heightFade;
      shader.vertexShader = `
        attribute vec2 grassCell;
        attribute float grassBlade;
        uniform vec2 grassOrigin, grassViewer;
        uniform float grassHeightFade;
        varying float vGrassShade, vGrassPaint;
        float grassHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * .1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
      ` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
        vec2 cell = grassCell + grassOrigin;
        float seed = grassHash(cell + grassBlade * 7.39);
        float second = grassHash(cell.yx + grassBlade * 13.71 + 23.4);
        vec2 root = (cell + vec2(seed, second) - .5) * ${CELL_SIZE}.0;
        float distanceFade = 1.0 - smoothstep(650.0, 1080.0, distance(root, grassViewer));
        float inside = step(abs(root.x), 4050.0) * step(abs(root.y), 5100.0);
        float bladeHeight = (2.0 + second * 3.5) * distanceFade * grassHeightFade * inside;
        vec2 bladeSide = vec2(cos(seed * 6.283185), sin(seed * 6.283185));
        vGrassShade = mix(.67, 1.18, position.z) * (.9 + seed * .2);
        float centerLine = (1.0 - smoothstep(4.0, 9.0, abs(root.y))) * step(abs(root.x), 3780.0);
        float radius = length(root);
        float circle = 1.0 - smoothstep(5.0, 11.0, min(abs(radius - 920.0), abs(radius - 100.0)));
        float boxSide = (1.0 - smoothstep(4.0, 9.0, abs(abs(root.x) - 1500.0))) * step(3850.0, abs(root.y));
        float boxFront = (1.0 - smoothstep(4.0, 9.0, abs(abs(root.y) - 3850.0))) * step(abs(root.x), 1500.0);
        vGrassPaint = max(max(centerLine, circle), max(boxSide, boxFront));
        #include <uv_vertex>
        #ifdef USE_MAP
          vMapUv = vec2((root.x + 4096.0) / 8192.0, (root.y + 6000.0) / 12000.0);
        #endif
      `);
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
        vec2 width = bladeSide * position.x * (.65 + seed * .45);
        vec2 bend = vec2(-bladeSide.y, bladeSide.x) * position.y * bladeHeight;
        vec3 transformed = vec3(root + width + bend, .02 + position.z * bladeHeight);
      `);
      shader.fragmentShader = 'varying float vGrassShade, vGrassPaint;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82, .89, .78), vGrassPaint) * vGrassShade;
      `);
    };
    material.customProgramCacheKey = () => 'instanced-turf-grass-v1';
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = 'Grass';
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.mesh.visible = enabled;
  }

  update(camera) {
    this.heightFade.value = 1 - T.MathUtils.smoothstep(camera.position.z, 300, 650);
    this.mesh.visible = this.enabled && this.heightFade.value > 0;
    if (!this.mesh.visible) return;
    this.origin.set(Math.floor(camera.position.x / CELL_SIZE), Math.floor(camera.position.y / CELL_SIZE));
    this.viewer.set(camera.position.x, camera.position.y);
  }
}
