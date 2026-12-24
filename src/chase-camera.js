import { Box3, MathUtils, Raycaster, Sphere, Vector3 } from 'three';

export const CAMERA_DEFAULTS = { distance: 290, height: 110, angle: -4, stiffness: 0.45, transition: 1.2 };
export const CAMERA_FIELDS = [
  { key: 'distance', label: 'Distance', min: 180, max: 500, step: 10 },
  { key: 'height', label: 'Height', min: 60, max: 200, step: 5 },
  { key: 'angle', label: 'Angle', min: -15, max: 0, step: 1 },
  { key: 'stiffness', label: 'Stiffness', min: 0, max: 1, step: 0.05 },
  { key: 'transition', label: 'Transition speed', min: 0.5, max: 2, step: 0.1 },
];

const { clamp, damp, degToRad, lerp, smoothstep } = MathUtils;
const halfTurn = Math.PI;
const maxPitch = Math.PI / 2 - 0.01;
const wallPadding = 22;

function angleDelta(from, to) {
  const difference = to - from;
  return Math.atan2(Math.sin(difference), Math.cos(difference));
}

// Test the car's bounding sphere against the four inset frustum planes.
function fitsCar(offset, radius, yaw, pitch, tanHorizontal, tanVertical, near) {
  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw);
  const cosPitch = Math.cos(pitch), sinPitch = Math.sin(pitch);
  const ahead = offset.x * cosYaw + offset.y * sinYaw;
  const depth = ahead * cosPitch + offset.z * sinPitch;
  const horizontal = offset.y * cosYaw - offset.x * sinYaw;
  const vertical = offset.z * cosPitch - ahead * sinPitch;
  return depth > near + radius
    && Math.abs(horizontal) + radius * Math.hypot(1, tanHorizontal) <= depth * tanHorizontal
    && Math.abs(vertical) + radius * Math.hypot(1, tanVertical) <= depth * tanVertical;
}

export class ChaseCamera {
  constructor(camera, collision) {
    this.camera = camera;
    this.collision = collision;
    this.settings = { ...CAMERA_DEFAULTS };
    this.bounds = new Sphere(new Vector3(), 72);
    this.center = new Vector3();
    this.nose = new Vector3();
    this.direction = new Vector3(0, 1, 0);
    this.origin = new Vector3();
    this.desired = new Vector3();
    this.candidate = new Vector3();
    this.rayDirection = new Vector3();
    this.carOffset = new Vector3();
    this.ballOffset = new Vector3();
    this.lookAt = new Vector3();
    this.boomOffset = new Vector3();
    this.targetOffset = new Vector3();
    this.raycaster = new Raycaster();
    this.hits = [];
    this.groundHeading = Math.PI / 2;
    this.orbitHeading = this.groundHeading;
    this.supportTime = 0;
    this.verticalVelocity = 0;
    this.transitionTime = 0;
    this.wallSide = 1;
    this.avoidingWall = false;
    this.swivelX = 0;
    this.swivelY = 0;
  }

  setCarBounds(model) {
    new Box3().setFromObject(model).getBoundingSphere(this.bounds);
  }

  trace(position) {
    this.rayDirection.subVectors(position, this.origin);
    const length = this.rayDirection.length();
    if (length <= wallPadding) return length;
    this.raycaster.set(this.origin, this.rayDirection.multiplyScalar(1 / length));
    this.raycaster.far = length;
    this.hits.length = 0;
    this.raycaster.intersectObjects(this.collision, false, this.hits);
    if (!this.hits.length) return length;
    const clearance = Math.max(6, this.hits[0].distance - wallPadding);
    position.copy(this.origin).addScaledVector(this.rayDirection, clearance);
    return clearance;
  }

  place(car, distance, height, minimumDistance, dt, snap) {
    const yaw = this.orbitHeading;
    const position = car.position;
    const insideGoal = Math.abs(position.y) > 5100 && Math.abs(position.x) < 1000 && this.center.z < 642;
    const ceiling = insideGoal ? 610 : 2024;
    const z = clamp(position.z + height, 32, ceiling);
    this.desired.set(position.x - Math.cos(yaw) * distance, position.y - Math.sin(yaw) * distance, z);
    this.origin.copy(this.center);
    this.origin.z = clamp(this.origin.z, 12, 2032);
    const nearBoundary = Math.abs(position.x) > 3200 || Math.abs(position.y) > 4200 || position.z > 1450;
    let clearance = nearBoundary ? this.trace(this.desired) : this.desired.distanceTo(this.origin);

    // If the wall would put the camera inside the car, try a view along the wall.
    const avoidanceThreshold = minimumDistance + (this.avoidingWall ? 125 : 70);
    this.avoidingWall = nearBoundary && clearance < avoidanceThreshold;
    if (this.avoidingWall) {
      const preferredSide = this.wallSide;
      for (const side of [preferredSide, -preferredSide]) {
        const angle = yaw + side * Math.PI * 0.55;
        this.candidate.set(position.x - Math.cos(angle) * distance, position.y - Math.sin(angle) * distance, z);
        const available = this.trace(this.candidate);
        if (available > clearance + 12) {
          clearance = available;
          this.desired.copy(this.candidate);
          this.wallSide = side;
        }
        if (clearance >= minimumDistance + 30) break;
      }
      if (clearance < minimumDistance && Math.hypot(position.x, position.y) > distance) {
        // A corner can block both sides of the normal orbit.
        const towardCenter = Math.atan2(position.y, position.x);
        this.candidate.set(position.x - Math.cos(towardCenter) * distance, position.y - Math.sin(towardCenter) * distance, z);
        const available = this.trace(this.candidate);
        if (available > clearance) {
          clearance = available;
          this.desired.copy(this.candidate);
        }
      }
    }

    // Smooth the whole offset so switching a wall tangent cannot teleport the view.
    this.targetOffset.subVectors(this.desired, this.origin);
    if (snap) this.boomOffset.copy(this.targetOffset);
    else this.boomOffset.lerp(this.targetOffset, 1 - Math.exp(-dt * 12));
    this.candidate.copy(this.origin).add(this.boomOffset);
    const safeLength = nearBoundary ? this.trace(this.candidate) : this.boomOffset.length();
    if (safeLength < minimumDistance && clearance >= minimumDistance) this.candidate.copy(this.desired);
    this.camera.position.copy(this.candidate);
    this.boomOffset.subVectors(this.camera.position, this.origin);
  }

  update(dt, car, state, ball, { ballCam, rear, snap, lookX = 0, lookY = 0 }) {
    snap ||= !this.ready;
    const { distance, height, angle, stiffness, transition } = this.settings;
    this.center.copy(this.bounds.center).applyQuaternion(car.quaternion).add(car.position);
    this.nose.set(1, 0, 0).applyQuaternion(car.quaternion);
    const speed = Math.hypot(state[12], state[13]);
    const supported = !!state[16] && Math.hypot(this.nose.x, this.nose.y) > 0.3;
    this.supportTime = supported ? this.supportTime + dt : 0;
    if (supported && (snap || this.supportTime > 0.08)) {
      this.groundHeading = Math.atan2(this.nose.y, this.nose.x);
    } else if (snap && speed > 220) {
      this.groundHeading = Math.atan2(state[13], state[12]);
    }

    let travelHeading = this.groundHeading;
    if (!supported && speed > 220) {
      const deviation = angleDelta(this.groundHeading, Math.atan2(state[13], state[12]));
      if (Math.abs(deviation) < Math.PI / 2) travelHeading += clamp(deviation, -1, 1);
    }

    this.swivelX = damp(this.swivelX, lookX, 14, dt);
    this.swivelY = damp(this.swivelY, lookY, 14, dt);
    const swivelling = Math.abs(this.swivelX) > 0.02 || Math.abs(this.swivelY) > 0.02;
    const mode = rear ? 'rear' : swivelling ? 'swivel' : ballCam ? 'ball' : 'car';
    if (this.mode !== mode) this.transitionTime = 0.38 / transition;
    this.mode = mode;
    this.transitionTime = Math.max(0, this.transitionTime - dt);
    let orbitTarget = travelHeading + (rear ? halfTurn : 0);
    if (mode === 'swivel') orbitTarget = travelHeading - this.swivelX * Math.PI * 0.5;
    let orbitWeight = 1;
    if (mode === 'ball') {
      this.ballOffset.subVectors(ball, car.position);
      const range = Math.hypot(this.ballOffset.x, this.ballOffset.y);
      const overhead = Math.max(150, Math.abs(this.ballOffset.z) * 0.34);
      orbitWeight = smoothstep(range, overhead, overhead * 2.1);
      if (orbitWeight > 0) orbitTarget = Math.atan2(this.ballOffset.y, this.ballOffset.x);
    }
    const turnRate = this.transitionTime > 0 ? 8 * transition : lerp(8, 19, stiffness);
    if (snap) this.orbitHeading = travelHeading;
    this.orbitHeading += angleDelta(this.orbitHeading, orbitTarget) * orbitWeight * (snap ? 1 : 1 - Math.exp(-dt * turnRate));
    this.direction.set(Math.cos(this.orbitHeading), Math.sin(this.orbitHeading), 0);

    const vertical = clamp(state[14], -900, 900);
    this.verticalVelocity = snap ? vertical : damp(this.verticalVelocity, vertical, 9, dt);
    const riseLag = this.verticalVelocity * 0.033 * (1 - stiffness);
    const tanVertical = Math.tan(degToRad(this.camera.fov) * 0.5) * 0.94;
    const tanHorizontal = tanVertical * this.camera.aspect;
    const minimumDistance = (this.bounds.radius + 12) / Math.sin(Math.atan(Math.min(tanHorizontal, tanVertical)));
    const speedPullback = 65 * (1 - stiffness) * smoothstep(speed, 700, 2300);
    const chaseDistance = Math.max(distance + speedPullback, minimumDistance);
    const swivelPitch = mode === 'swivel' ? this.swivelY : 0;
    this.place(car, chaseDistance, height - riseLag - swivelPitch * distance * 0.4, minimumDistance, dt, snap);

    this.carOffset.subVectors(this.center, this.camera.position);
    const carYaw = Math.atan2(this.carOffset.y, this.carOffset.x);
    const carPitch = Math.atan2(this.carOffset.z, Math.hypot(this.carOffset.x, this.carOffset.y));
    let aimYaw = carYaw;
    let aimPitch = degToRad(angle);
    if (mode === 'swivel') aimPitch += swivelPitch * degToRad(35);
    if (mode === 'ball') {
      this.ballOffset.subVectors(ball, this.camera.position);
      const horizontal = Math.hypot(this.ballOffset.x, this.ballOffset.y);
      if (horizontal > 10) aimYaw = Math.atan2(this.ballOffset.y, this.ballOffset.x);
      aimPitch = Math.atan2(this.ballOffset.z, horizontal) + degToRad(angle) * 0.5;
    }
    const aimBlend = snap ? 1 : 1 - Math.exp(-dt * (this.transitionTime > 0 ? 11 * transition : 22));
    let yaw = snap ? aimYaw : this.viewYaw + angleDelta(this.viewYaw, aimYaw) * aimBlend;
    let pitch = clamp(snap ? aimPitch : lerp(this.viewPitch, aimPitch, aimBlend), -maxPitch, maxPitch);
    const { radius } = this.bounds;

    // Keep the entire car visible when tracking a high ball or during a camera swing.
    if (!fitsCar(this.carOffset, radius, yaw, pitch, tanHorizontal, tanVertical, this.camera.near)) {
      const yawOffset = angleDelta(carYaw, yaw);
      let safe = 0, outside = 1;
      for (let i = 0; i < 8; i++) {
        const fraction = (safe + outside) / 2;
        if (fitsCar(this.carOffset, radius, carYaw + yawOffset * fraction, lerp(carPitch, pitch, fraction), tanHorizontal, tanVertical, this.camera.near)) safe = fraction;
        else outside = fraction;
      }
      yaw = carYaw + yawOffset * safe;
      pitch = clamp(lerp(carPitch, pitch, safe), -maxPitch, maxPitch);
    }
    this.viewYaw = yaw;
    this.viewPitch = pitch;
    const horizontal = Math.cos(pitch);
    this.lookAt.set(Math.cos(yaw) * horizontal, Math.sin(yaw) * horizontal, Math.sin(pitch)).add(this.camera.position);
    this.camera.lookAt(this.lookAt);
    this.camera.updateMatrixWorld();
    this.ready = true;
  }
}
