import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import lionModelUrl from '../assets/lion.glb?url';
import { GAME_CONFIG } from './config';

export interface LionAnimState {
  phase: 'title' | 'playing' | 'paused' | 'gameover';
  speed: number;
  isGrounded: boolean;
  verticalVel: number;
  isRolling: boolean;
  rollProgress: number; // 0..1
  laneVelX: number; // lateral velocity for banking lean
  hasShield: boolean;
  hasMagnet: boolean;
  invulnTimer: number;
  crashTimer: number;
  landSquash: number; // 0..1 decays after landing
  jumpFlipAngle: number;
}

interface RiggedBones {
  hips?: THREE.Object3D;
  spine?: THREE.Object3D;
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftThigh?: THREE.Object3D;
  leftShin?: THREE.Object3D;
  rightThigh?: THREE.Object3D;
  rightShin?: THREE.Object3D;
}

/**
 * Loads the bundled cache-busted HD 9-bone rigged lion.glb with automatic retries and
 * drives real alternating leg stride, knee bend, arm pump, and torso sprint lean.
 */
export class LionRig {
  public readonly root = new THREE.Group();
  public readonly animPivot = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly shadowMesh: THREE.Mesh;
  private readonly shieldBubble: THREE.Group;
  private readonly magnetAura: THREE.Group;

  private riggedBones: RiggedBones | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private currentModel: THREE.Object3D | null = null;
  private ready = false;

  private runCycle = 0;
  private idleTime = 0;
  private currentBankZ = 0;
  private currentYawY = 0;
  private readonly loader: GLTFLoader;

  constructor() {
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);

    this.root.add(this.animPivot);
    this.animPivot.add(this.modelSlot);

    // Soft radial-gradient drop shadow on the track for clean jump depth perception
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 64;
    shadowCanvas.height = 64;
    const sctx = shadowCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(20, 46, 72, 0.32)');
    grad.addColorStop(0.65, 'rgba(20, 46, 72, 0.13)');
    grad.addColorStop(1, 'rgba(20, 46, 72, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 64, 64);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);

    const shadowGeo = new THREE.PlaneGeometry(1.36, 1.36);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.position.y = 0.025;
    this.shadowMesh.visible = false; // Show once the real 3D lion mounts
    this.root.add(this.shadowMesh);

    this.shieldBubble = this.createShieldVisual();
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    this.magnetAura = this.createMagnetVisual();
    this.magnetAura.visible = false;
    this.root.add(this.magnetAura);
  }

  public isReady(): boolean {
    return this.ready;
  }

  /**
   * Loads the bundled lion.glb with up to 3 automatic attempts so slow/flaky mobile networks succeed cleanly.
   */
  public async loadBundledLion(onProgress?: (pct: number) => void): Promise<boolean> {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.loadGlbWithProgress(lionModelUrl, onProgress);
        this.ready = true;
        this.shadowMesh.visible = true;
        return true;
      } catch (err) {
        console.warn(`Lion model load attempt ${attempt}/${maxAttempts} failed:`, err);
        if (attempt < maxAttempts) {
          await new Promise((r) => window.setTimeout(r, attempt * 900));
        }
      }
    }
    return false;
  }

  private loadGlbWithProgress(url: string, onProgress?: (pct: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => {
          this.mountLoadedGltf(gltf);
          onProgress?.(100);
          resolve();
        },
        (evt) => {
          if (!onProgress) return;
          if (evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
            onProgress(pct);
          } else {
            // Fallback estimate (~1.5 MB uncompressed) if server omits Content-Length
            const pct = Math.min(95, Math.round((evt.loaded / 1_550_000) * 100));
            onProgress(pct);
          }
        },
        (err) => reject(err)
      );
    });
  }

  private mountLoadedGltf(gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }): void {
    const model = gltf.scene;

    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHeight = Math.max(size.y, 0.001);
    const scale = GAME_CONFIG.lionTargetHeight / maxHeight;

    const wrapper = new THREE.Group();
    if (Math.abs(scale - 1) > 0.015 || Math.abs(box.min.y) > 0.02 || Math.abs(center.x) > 0.02) {
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    }

    const foundBones: RiggedBones = {};
    let boneCount = 0;

    model.traverse((obj) => {
      if (obj.name === 'Hips') { foundBones.hips = obj; boneCount++; }
      else if (obj.name === 'Spine') { foundBones.spine = obj; boneCount++; }
      else if (obj.name === 'Head') { foundBones.head = obj; boneCount++; }
      else if (obj.name === 'LeftArm') { foundBones.leftArm = obj; boneCount++; }
      else if (obj.name === 'RightArm') { foundBones.rightArm = obj; boneCount++; }
      else if (obj.name === 'LeftThigh') { foundBones.leftThigh = obj; boneCount++; }
      else if (obj.name === 'LeftShin') { foundBones.leftShin = obj; boneCount++; }
      else if (obj.name === 'RightThigh') { foundBones.rightThigh = obj; boneCount++; }
      else if (obj.name === 'RightShin') { foundBones.rightShin = obj; boneCount++; }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        // Disable self-shadowing so low-res world shadow map never smudges white clothes or face
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat && 'roughness' in mat) {
            const std = mat as THREE.MeshStandardMaterial;
            std.metalness = 0.0;
            std.roughness = 0.62;
            std.envMapIntensity = 0.45;
            if (std.map) {
              // Prevent GPU mipmaps from bleeding neighboring blue/orange UV islands into white areas
              std.map.generateMipmaps = false;
              std.map.minFilter = THREE.LinearFilter;
              std.map.magFilter = THREE.LinearFilter;
              std.map.needsUpdate = true;
              // Gentle self-lit color lift keeps whites pure white and gold sunny in shadow creases
              std.emissiveMap = std.map;
              std.emissive = new THREE.Color(0xffffff);
              std.emissiveIntensity = 0.22;
            }
            std.needsUpdate = true;
          }
        }
      }
    });

    wrapper.add(model);
    this.clearCurrentModel();
    this.riggedBones = boneCount >= 7 ? foundBones : null;
    this.currentModel = wrapper;
    this.modelSlot.add(wrapper);

    if (gltf.animations && gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      const runClip =
        gltf.animations.find((c) => /run|sprint|jog/i.test(c.name)) || gltf.animations[0];
      this.mixer.clipAction(runClip).play();
    } else {
      this.mixer = null;
    }
  }

  private clearCurrentModel(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.riggedBones = null;
    if (!this.currentModel) return;
    this.modelSlot.remove(this.currentModel);
    this.currentModel.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) m?.dispose();
      }
    });
    this.currentModel = null;
  }

  private createShieldVisual(): THREE.Group {
    const g = new THREE.Group();
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.12, 24, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0x38d9ff,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.26,
        roughness: 0.1,
        metalness: 0.1,
        depthWrite: false,
      })
    );
    sphere.position.y = 0.88;
    g.add(sphere);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.14, 0.04, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0x7ce8ff,
        transparent: true,
        opacity: 0.75,
      })
    );
    ring.position.y = 0.88;
    ring.rotation.x = Math.PI * 0.38;
    ring.name = 'shieldRing';
    g.add(ring);

    return g;
  }

  private createMagnetVisual(): THREE.Group {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.045, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff5a5f,
        transparent: true,
        opacity: 0.82,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.65;
    g.add(ring);

    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sp = new THREE.Mesh(sparkGeo, sparkMat);
      sp.position.set(Math.cos(a) * 0.95, 0.65, Math.sin(a) * 0.95);
      g.add(sp);
    }
    return g;
  }

  public update(dt: number, state: LionAnimState, worldY: number): void {
    if (!this.ready) return;

    this.shadowMesh.position.y = 0.025 - worldY;
    const heightFactor = Math.max(0.35, 1 - worldY * 0.22);
    this.shadowMesh.scale.setScalar(heightFactor);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * heightFactor;

    this.shieldBubble.visible = state.hasShield;
    if (state.hasShield) {
      this.shieldBubble.rotation.y += dt * 1.8;
      const ring = this.shieldBubble.getObjectByName('shieldRing');
      if (ring) ring.rotation.z += dt * 2.4;
      const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.04;
      this.shieldBubble.scale.setScalar(pulse);
    }

    this.magnetAura.visible = state.hasMagnet;
    if (state.hasMagnet) {
      this.magnetAura.rotation.y += dt * 4.5;
      this.magnetAura.position.y = Math.sin(performance.now() * 0.01) * 0.08;
    }

    if (state.invulnTimer > 0) {
      this.modelSlot.visible = Math.floor(state.invulnTimer * 18) % 2 === 0;
    } else {
      this.modelSlot.visible = true;
    }

    if (state.phase === 'title') {
      this.modelSlot.position.y = 0;
      this.idleTime += dt;
      this.animPivot.position.set(0, 0, 0);
      this.animPivot.rotation.set(0, Math.sin(this.idleTime * 0.85) * 0.28, 0);
      this.animPivot.scale.set(1, 1, 1);
      if (this.riggedBones) {
        this.poseRigIdle(this.idleTime, dt);
      }
      return;
    }

    if (state.phase === 'gameover') {
      this.modelSlot.position.y = 0;
      const t = Math.min(state.crashTimer, 0.7);
      const wobble = Math.sin(t * 20) * Math.exp(-t * 3.5) * 0.22;
      this.animPivot.position.set(0, 0, 0);
      this.animPivot.rotation.set(-0.28 + wobble, Math.PI + wobble * 1.3, wobble);
      this.animPivot.scale.set(1, 1, 1);
      if (this.riggedBones) {
        this.poseRigCrash(dt);
      }
      return;
    }

    if (state.phase === 'paused') {
      return;
    }

    const strideFreq = 12.8 + (state.speed - GAME_CONFIG.baseSpeed) * 0.3;
    this.runCycle += dt * strideFreq;

    if (this.mixer) {
      this.mixer.update(dt * (state.speed / GAME_CONFIG.baseSpeed));
    }

    const targetBank = THREE.MathUtils.clamp(-state.laneVelX * 0.036, -0.28, 0.28);
    const targetYaw = THREE.MathUtils.clamp(-state.laneVelX * 0.024, -0.24, 0.24);
    this.currentBankZ = THREE.MathUtils.lerp(this.currentBankZ, targetBank, Math.min(1, dt * 14));
    this.currentYawY = THREE.MathUtils.lerp(this.currentYawY, targetYaw, Math.min(1, dt * 14));

    let posY = 0;
    let rotX = 0;
    const rotZ = this.currentBankZ;
    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;

    if (state.isRolling) {
      const p = state.rollProgress;
      const squashEnvelope = Math.sin(Math.min(1, p) * Math.PI);
      const sq = Math.max(0.5, squashEnvelope);
      scaleY = 1 - 0.34 * sq;
      scaleX = 1 + 0.14 * sq;
      scaleZ = 1 + 0.14 * sq;

      const bodyHalf = GAME_CONFIG.lionTargetHeight * 0.44;
      this.modelSlot.position.y = -bodyHalf;
      posY = bodyHalf * scaleY + 0.05;
      rotX = -p * Math.PI * 2;
      if (this.riggedBones) {
        this.poseRigRoll(dt);
      }
    } else if (!state.isGrounded) {
      this.modelSlot.position.y = 0;
      const velNorm = THREE.MathUtils.clamp(state.verticalVel / GAME_CONFIG.jumpVelocity, -1, 1);
      rotX = -0.1 * velNorm;
      if (this.riggedBones) {
        this.poseRigJump(velNorm, dt);
      }
    } else {
      this.modelSlot.position.y = 0;
      const cadenceBob = Math.abs(Math.sin(this.runCycle)) * 0.048;
      posY = cadenceBob;

      const landSq = state.landSquash * 0.1;
      scaleY = 1 - landSq;
      scaleX = 1 + landSq * 0.5;
      scaleZ = 1 + landSq * 0.5;

      if (this.riggedBones) {
        this.poseRigRun(this.runCycle, state.speed, dt);
      }
    }

    this.animPivot.position.set(0, posY, 0);
    this.animPivot.rotation.set(rotX, Math.PI + this.currentYawY, rotZ);
    this.animPivot.scale.set(scaleX, scaleY, scaleZ);
  }

  private lerpRot(
    obj: THREE.Object3D | undefined,
    tx: number,
    ty: number,
    tz: number,
    alpha: number
  ): void {
    if (!obj) return;
    obj.rotation.x = THREE.MathUtils.lerp(obj.rotation.x, tx, alpha);
    obj.rotation.y = THREE.MathUtils.lerp(obj.rotation.y, ty, alpha);
    obj.rotation.z = THREE.MathUtils.lerp(obj.rotation.z, tz, alpha);
  }

  private poseRigRun(cycle: number, speed: number, dt: number): void {
    const b = this.riggedBones!;
    const s = Math.sin(cycle);
    const c = Math.cos(cycle);
    const a = Math.min(1, dt * 22);
    const intensity = THREE.MathUtils.clamp(0.92 + (speed - GAME_CONFIG.baseSpeed) * 0.015, 0.9, 1.18);

    const stride = 0.72 * intensity;
    const leftHipX = -s * stride;
    const rightHipX = s * stride;

    const leftKneeX = Math.max(0.06, -s * 0.48 - c * 0.46 + 0.42) * intensity;
    const rightKneeX = Math.max(0.06, s * 0.48 + c * 0.46 + 0.42) * intensity;

    this.lerpRot(b.leftThigh, leftHipX, 0, 0.04, a);
    this.lerpRot(b.leftShin, leftKneeX, 0, 0, a);
    this.lerpRot(b.rightThigh, rightHipX, 0, -0.04, a);
    this.lerpRot(b.rightShin, rightKneeX, 0, 0, a);

    this.lerpRot(b.hips, 0.04, -s * 0.14, s * 0.045, a);
    this.lerpRot(b.spine, 0.21, s * 0.22, -s * 0.05, a);
    this.lerpRot(b.head, -0.15 + Math.abs(s) * 0.04, -s * 0.1, 0, a);

    this.lerpRot(b.leftArm, s * 0.78 * intensity, 0, 0.12, a);
    this.lerpRot(b.rightArm, -s * 0.22 - 0.1, 0, -0.04, a);
  }

  private poseRigJump(velNorm: number, dt: number): void {
    const b = this.riggedBones!;
    const a = Math.min(1, dt * 15);
    this.lerpRot(b.leftThigh, -0.82, 0, 0.06, a);
    this.lerpRot(b.leftShin, 1.05, 0, 0, a);
    this.lerpRot(b.rightThigh, 0.56, 0, -0.06, a);
    this.lerpRot(b.rightShin, 0.48, 0, 0, a);
    this.lerpRot(b.hips, -0.06 * velNorm, 0.1, 0, a);
    this.lerpRot(b.spine, 0.18, -0.12, 0, a);
    this.lerpRot(b.head, -0.1, 0.04, 0, a);
    this.lerpRot(b.leftArm, -0.95, 0, 0.3, a);
    this.lerpRot(b.rightArm, -0.25, 0, -0.08, a);
  }

  private poseRigRoll(dt: number): void {
    const b = this.riggedBones!;
    const a = Math.min(1, dt * 20);
    this.lerpRot(b.leftThigh, -0.95, 0, 0.08, a);
    this.lerpRot(b.leftShin, 1.35, 0, 0, a);
    this.lerpRot(b.rightThigh, -0.95, 0, -0.08, a);
    this.lerpRot(b.rightShin, 1.35, 0, 0, a);
    this.lerpRot(b.hips, 0.15, 0, 0, a);
    this.lerpRot(b.spine, 0.45, 0, 0, a);
    this.lerpRot(b.head, 0.25, 0, 0, a);
    this.lerpRot(b.leftArm, -0.65, 0, 0.1, a);
    this.lerpRot(b.rightArm, -0.4, 0, -0.05, a);
  }

  private poseRigIdle(t: number, dt: number): void {
    const b = this.riggedBones!;
    const a = Math.min(1, dt * 10);
    const breathe = Math.sin(t * 2.6);
    this.lerpRot(b.hips, 0, 0, 0, a);
    this.lerpRot(b.spine, breathe * 0.025, Math.sin(t * 1.1) * 0.05, 0, a);
    this.lerpRot(b.head, -breathe * 0.02, Math.sin(t * 1.1) * 0.15, Math.sin(t * 1.5) * 0.04, a);
    this.lerpRot(b.leftArm, Math.sin(t * 2.2) * 0.08, 0, 0.05 + breathe * 0.02, a);
    this.lerpRot(b.rightArm, breathe * 0.03, 0, -0.02, a);
    this.lerpRot(b.leftThigh, 0, 0, 0, a);
    this.lerpRot(b.leftShin, 0, 0, 0, a);
    this.lerpRot(b.rightThigh, 0, 0, 0, a);
    this.lerpRot(b.rightShin, 0, 0, 0, a);
  }

  private poseRigCrash(dt: number): void {
    const b = this.riggedBones!;
    const a = Math.min(1, dt * 12);
    this.lerpRot(b.hips, -0.15, 0, 0, a);
    this.lerpRot(b.spine, -0.22, 0.15, 0.08, a);
    this.lerpRot(b.head, 0.2, -0.18, 0.15, a);
    this.lerpRot(b.leftArm, -0.8, 0, 0.45, a);
    this.lerpRot(b.rightArm, -0.35, 0, -0.15, a);
    this.lerpRot(b.leftThigh, -0.35, 0, 0.12, a);
    this.lerpRot(b.leftShin, 0.45, 0, 0, a);
    this.lerpRot(b.rightThigh, 0.25, 0, -0.12, a);
    this.lerpRot(b.rightShin, 0.35, 0, 0, a);
  }
}
