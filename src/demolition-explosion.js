import * as T from 'three';

function particles(smoke) {
  const count = smoke ? 12 : 64;
  const geometry = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const directions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let seed = 743;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let index = 0; index < count; index++) {
    const angle = random() * Math.PI * 2;
    directions.set([Math.cos(angle), Math.sin(angle), smoke ? 0.5 + random() : random() * 1.8 - 0.3], index * 3);
    seeds[index] = random();
  }
  geometry.instanceCount = count;
  geometry.setAttribute('direction', new T.InstancedBufferAttribute(directions, 3));
  geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 1));
  const material = new T.ShaderMaterial({
    uniforms: { age: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: smoke ? T.NormalBlending : T.AdditiveBlending,
    vertexShader: `
      attribute vec3 direction;
      attribute float seed;
      uniform float age;
      varying vec2 vUv;
      varying float vFade, vSeed;
      void main() {
        vUv = uv;
        vSeed = seed;
        float life = ${smoke ? '1.7 + seed * 0.5' : '0.45 + seed * 0.65'};
        float t = max(0.0, age - seed * 0.04);
        vFade = (1.0 - smoothstep(life * 0.2, life, t)) * smoothstep(0.0, 0.025, t);
        vec3 p = direction * (${smoke ? '45.0 + seed * 90.0' : '140.0 + seed * 600.0'}) * t / (1.0 + t);
        ${smoke ? 'p.z += t * 85.0;' : 'p.z -= 190.0 * t * t;'}
        vec4 center = modelViewMatrix * vec4(p, 1.0);
        float size = ${smoke ? '65.0 + t * 155.0 + seed * 45.0' : '5.0 + seed * 12.0'};
        center.xy += position.xy * size;
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      uniform float age;
      varying vec2 vUv;
      varying float vFade, vSeed;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float radius = length(p);
        float edge = 1.0 - smoothstep(0.35, 1.0, radius);
        ${smoke ? `
          float billow = 0.8 + 0.2 * sin(p.x * 6.0 + vSeed * 12.0) * sin(p.y * 7.0 - age);
          vec3 ember = vec3(2.3, 0.48, 0.025) * exp(-age * 7.0);
          vec3 cloud = vec3(0.14 + vSeed * 0.08);
          gl_FragColor = vec4(cloud + ember * edge, edge * billow * vFade * 0.45);
        ` : `
          vec3 color = mix(vec3(2.5, 0.5, 0.025), vec3(4.0, 3.0, 1.0), edge);
          gl_FragColor = vec4(color, edge * vFade);
        `}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export class DemolitionExplosions {
  constructor(scene) {
    this.next = 0;
    this.slots = Array.from({ length: 4 }, () => {
      const group = new T.Group();
      group.name = 'DemolitionExplosion';
      group.visible = false;
      const flash = new T.Mesh(new T.SphereGeometry(1, 12, 8), new T.MeshBasicMaterial({
        color: 0xffdc9b, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      }));
      const ring = new T.Mesh(new T.RingGeometry(0.87, 1, 40), new T.MeshBasicMaterial({
        color: 0xffa852, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      }));
      const smoke = particles(true), sparks = particles(false);
      group.add(smoke, flash, ring, sparks);
      scene.add(group);
      return { group, flash, ring, smoke, sparks, age: Infinity };
    });
  }

  trigger(position) {
    const slot = this.slots[this.next];
    this.next = (this.next + 1) % this.slots.length;
    slot.age = 0;
    slot.group.position.fromArray(position);
    slot.group.position.z = Math.max(25, slot.group.position.z);
    slot.group.visible = true;
  }

  clear() {
    for (const slot of this.slots) slot.group.visible = false;
  }

  update(dt, effects) {
    for (const slot of this.slots) {
      if (!slot.group.visible) continue;
      slot.age += dt;
      const age = slot.age;
      if (age > 2.2) { slot.group.visible = false; continue; }
      slot.flash.visible = age < 0.25;
      slot.flash.scale.setScalar(35 + Math.min(age / 0.13, 1) * 125);
      slot.flash.material.opacity = Math.max(0, 1 - age / 0.25) * 0.85;
      slot.ring.scale.setScalar(30 + age * 390);
      slot.ring.material.opacity = Math.max(0, 1 - age / 0.65) * 0.6;
      slot.smoke.geometry.instanceCount = effects ? 12 : 4;
      slot.smoke.material.uniforms.age.value = age;
      slot.sparks.visible = effects;
      slot.sparks.material.uniforms.age.value = age;
    }
  }
}
