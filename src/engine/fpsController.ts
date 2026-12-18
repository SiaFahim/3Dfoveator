import * as THREE from 'three';
import type { SceneMetadata, Vec3 } from '../types';

export interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FpsStepResult {
  positionDelta: number;
  rotationDelta: number;
  isMoving: boolean;
}

/**
 * First-person observer navigation controller with smooth inertia,
 * ground/height bounds, obstacle collision sliding, and decoupled head look
 * (mouse-drag or Pointer-Lock) so normal pointer motion drives eye gaze freely.
 */
export class FpsObserverController {
  public readonly position = new THREE.Vector3(0, 1.68, 4.5);
  public readonly velocity = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  public targetYaw = 0;
  public targetPitch = 0;

  private readonly keys = new Set<string>();
  private bounds = {
    minX: -12,
    maxX: 12,
    minZ: -26,
    maxZ: 12,
    minY: 0.95,
    maxY: 4.5,
  };
  private obstacles: ObstacleBox[] = [];
  private readonly playerRadius = 0.42;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private prevPitch = 0;

  public applySceneSpawn(meta: SceneMetadata, obstacles: ObstacleBox[] = []): void {
    this.position.set(meta.spawnPos.x, meta.spawnPos.y, meta.spawnPos.z);
    this.velocity.set(0, 0, 0);
    this.yaw = meta.spawnYaw;
    this.targetYaw = meta.spawnYaw;
    this.pitch = meta.spawnPitch;
    this.targetPitch = meta.spawnPitch;
    this.bounds = { ...meta.bounds };
    this.obstacles = obstacles;
    this.prevPos.copy(this.position);
    this.prevYaw = this.yaw;
    this.prevPitch = this.pitch;
  }

  public setKeyState(code: string, down: boolean): void {
    if (down) {
      this.keys.add(code);
    } else {
      this.keys.delete(code);
    }
  }

  public clearKeys(): void {
    this.keys.clear();
  }

  public applyLookDelta(dxPx: number, dyPx: number, sensitivity = 0.0028): void {
    this.targetYaw -= dxPx * sensitivity;
    this.targetPitch = Math.max(
      -Math.PI * 0.44,
      Math.min(Math.PI * 0.44, this.targetPitch - dyPx * sensitivity)
    );
  }

  public getPositionSnapshot(): Vec3 {
    return { x: this.position.x, y: this.position.y, z: this.position.z };
  }

  public update(dtSec: number, camera: THREE.Camera): FpsStepResult {
    const dt = Math.min(0.05, Math.max(0.0001, dtSec));
    this.prevPos.copy(this.position);
    this.prevYaw = this.yaw;
    this.prevPitch = this.pitch;

    // Smooth head-turn inertia
    const lookLerp = 1 - Math.exp(-22 * dt);
    this.yaw += (this.targetYaw - this.yaw) * lookLerp;
    this.pitch += (this.targetPitch - this.pitch) * lookLerp;

    // Movement basis on XZ plane
    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wishDir.set(0, 0, 0);

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.wishDir.add(this.forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.wishDir.sub(this.forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.wishDir.add(this.right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.wishDir.sub(this.right);

    let verticalWish = 0;
    if (this.keys.has('KeyE')) verticalWish += 1;
    if (this.keys.has('KeyQ')) verticalWish -= 1;

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxSpeed = sprinting ? 6.4 : 3.2;

    if (this.wishDir.lengthSq() > 0) {
      this.wishDir.normalize().multiplyScalar(maxSpeed);
    }

    const accel = 1 - Math.exp(-10.5 * dt);
    this.velocity.x += (this.wishDir.x - this.velocity.x) * accel;
    this.velocity.z += (this.wishDir.z - this.velocity.z) * accel;
    this.velocity.y += (verticalWish * 2.1 - this.velocity.y) * accel;

    // Apply X then Z with obstacle sliding
    const nextX = THREE.MathUtils.clamp(
      this.position.x + this.velocity.x * dt,
      this.bounds.minX,
      this.bounds.maxX
    );
    if (!this.collidesXZ(nextX, this.position.z)) {
      this.position.x = nextX;
    } else {
      this.velocity.x = 0;
    }

    const nextZ = THREE.MathUtils.clamp(
      this.position.z + this.velocity.z * dt,
      this.bounds.minZ,
      this.bounds.maxZ
    );
    if (!this.collidesXZ(this.position.x, nextZ)) {
      this.position.z = nextZ;
    } else {
      this.velocity.z = 0;
    }

    this.position.y = THREE.MathUtils.clamp(
      this.position.y + this.velocity.y * dt,
      this.bounds.minY,
      this.bounds.maxY
    );

    camera.position.copy(this.position);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw;
    camera.rotation.x = this.pitch;
    camera.rotation.z = 0;
    camera.updateMatrixWorld(true);

    const positionDelta = this.position.distanceTo(this.prevPos);
    const rotationDelta = Math.hypot(this.yaw - this.prevYaw, this.pitch - this.prevPitch);

    return {
      positionDelta,
      rotationDelta,
      isMoving: positionDelta > 0.0005 || rotationDelta > 0.0005,
    };
  }

  private collidesXZ(x: number, z: number): boolean {
    const r = this.playerRadius;
    for (const box of this.obstacles) {
      if (x + r > box.minX && x - r < box.maxX && z + r > box.minZ && z - r < box.maxZ) {
        return true;
      }
    }
    return false;
  }
}
