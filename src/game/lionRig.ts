import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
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
 * Drives the HD 9-bone rigged lion.glb (real alternating leg stride, knee bend, arm pump,
 * torso sprint lean & counter-twist), plays embedded AnimationClips if a user imports an
 * animated .glb, or falls back cleanly to a procedural placeholder.
 */
export class LionRig {
  public readonly root = new THREE.Group();
  public readonly animPivot = new THREE.Group();
  private readonly modelSlot = new THREE.Group();
  private readonly shadowMesh: THREE.Mesh;
  private readonly shieldBubble: THREE.Group;
  private readonly magnetAura: THREE.Group;

  private placeholderParts: {
    leftArm?: THREE.Object3D;
    rightArm?: THREE.Object3D;
    leftFoot?: THREE.Object3D;
    rightFoot?: THREE.Object3D;
    headGroup?: THREE.Object3D;
  } = {};

  private riggedBones: RiggedBones | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private currentModel: THREE.Object3D | null = null;
  private isCustomGlb = false;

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
    this.root.add(this.shadowMesh);

    this.shieldBubble = this.createShieldVisual();
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    this.magnetAura = this.createMagnetVisual();
    this.magnetAura.visible = false;
    this.root.add(this.magnetAura);

    this.usePlaceholder();
  }

  public usePlaceholder(): void {
    this.clearCurrentModel();
    const { group, parts } = this.buildBlindBoxPlaceholder();
    this.placeholderParts = parts;
    this.riggedBones = null;
    this.mixer = null;
    this.currentModel = group;
    this.isCustomGlb = false;
    this.modelSlot.add(group);
  }

  public async tryLoadDefaultGlb(): Promise<boolean> {
    const url = './models/lion.glb';
    try {
      await this.loadGlbFromUrl(url);
      return true;
    } catch {
      return false;
    }
  }

  public async loadGlbFromFile(file: File): Promise<void> {
    const objectUrl = URL.createObjectURL(file);
    try {
      await this.loadGlbFromUrl(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  public async loadGlbFromUrl(url: string): Promise<void> {
    const gltf = await this.loader.loadAsync(url);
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
      // Detect our 9-bone running skeleton if present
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
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // Important for SkinnedMesh during jumps/rolls
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat && 'roughness' in mat) {
            const std = mat as THREE.MeshStandardMaterial;
            std.envMapIntensity = 0.72;
            // Prevent overly dark metallic look under outdoor daylight
            if (std.metalness > 0.35) std.metalness = 0.25;
            std.needsUpdate = true;
          }
        }
      }
    });

    wrapper.add(model);
    this.clearCurrentModel();
    this.placeholderParts = {};
    this.riggedBones = boneCount >= 7 ? foundBones : null;
    this.currentModel = wrapper;
    this.isCustomGlb = true;
    this.modelSlot.add(wrapper);

    // If an imported external .glb contains baked AnimationClips (e.g. from Mixamo/Hunyuan), play it!
    if (gltf.animations && gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      const runClip =
        gltf.animations.find((c) => /run|sprint|jog/i.test(c.name)) || gltf.animations[0];
      const action = this.mixer.clipAction(runClip);
      action.play();
    } else {
      this.mixer = null;
    }
  }

  public isUsingCustomModel(): boolean {
    return this.isCustomGlb;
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
    // Keep ground shadow pinned to y = 0.025 regardless of jump height
    this.shadowMesh.position.y = 0.025 - worldY;
    const heightFactor = Math.max(0.35, 1 - worldY * 0.22);
    this.shadowMesh.scale.setScalar(heightFactor);
    (this.shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * heightFactor;

    // Power-up visuals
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

    // Invulnerability blink after shield breaks
    if (state.invulnTimer > 0) {
      this.modelSlot.visible = Math.floor(state.invulnTimer * 18) % 2 === 0;
    } else {
      this.modelSlot.visible = true;
    }

    // Title screen: grounded confident stance with gentle breathing & curious head turn
    if (state.phase === 'title') {
      this.modelSlot.position.y = 0;
      this.idleTime += dt;
      this.animPivot.position.set(0, 0, 0);
      this.animPivot.rotation.set(0, Math.sin(this.idleTime * 0.85) * 0.28, 0);
      this.animPivot.scale.set(1, 1, 1);
      if (this.riggedBones) {
        this.poseRigIdle(this.idleTime, dt);
      } else {
        this.animatePlaceholderLimbs(this.idleTime * 2.2, 0.12);
      }
      return;
    }

    // Crash stumble pose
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

    // --- Active Running / Jumping / Rolling (facing -Z, so base yaw = PI) ---
    const strideFreq = 12.8 + (state.speed - GAME_CONFIG.baseSpeed) * 0.3;
    this.runCycle += dt * strideFreq;

    if (this.mixer) {
      this.mixer.update(dt * (state.speed / GAME_CONFIG.baseSpeed));
    }

    // Smooth banking lean into lane changes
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
      // Sleek tucked forward somersault cleanly pivoted around body center above ground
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
      } else {
        this.animatePlaceholderLimbs(this.runCycle * 0.35, 0.4);
      }
    } else {
      this.modelSlot.position.y = 0;
      if (this.riggedBones || this.mixer) {
        // REAL ATHLETIC RUNNING! Crisp subtle vertical cadence (no pogo-stick hopping!)
        const cadenceBob = Math.abs(Math.sin(this.runCycle)) * 0.048;
        posY = cadenceBob;

        // Tiny crisp landing cushion only right after jump touchdown
        const landSq = state.landSquash * 0.1;
        scaleY = 1 - landSq;
        scaleX = 1 + landSq * 0.5;
        scaleZ = 1 + landSq * 0.5;

        if (this.riggedBones) {
          this.poseRigRun(this.runCycle, state.speed, dt);
        }
      } else {
        // Fallback for unrigged static third-party .glb
        const hop = Math.abs(Math.sin(this.runCycle * 0.8));
        posY = hop * 0.12;
        rotX = -0.12;
        this.animatePlaceholderLimbs(this.runCycle, 1.0);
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

  /**
   * Authentic athletic chibi sprint cycle:
   * - Alternating thighs (-0.72 forward drive, +0.72 back push-off)
   * - Dynamic knee bend (+0.95 rad back kick so sneaker soles flash behind!)
   * - Forward torso sprint lean + hip/shoulder counter-twist
   * - Opposite-phase left arm pump & cozy book-arm jog rhythm
   * - Stabilized head looking straight down the campus track
   */
  private poseRigRun(cycle: number, speed: number, dt: number): void {
    const b = this.riggedBones!;
    const s = Math.sin(cycle);
    const c = Math.cos(cycle);
    const a = Math.min(1, dt * 22);
    const intensity = THREE.MathUtils.clamp(0.92 + (speed - GAME_CONFIG.baseSpeed) * 0.015, 0.9, 1.18);

    // Legs (right-hand rule around +X: negative X swings leg FORWARD +Z, positive X kicks BACK -Z)
    const stride = 0.72 * intensity;
    const leftHipX = -s * stride;
    const rightHipX = s * stride;

    // Knees always bend backward (positive X), peaking during kick-back & recovery swing
    const leftKneeX = Math.max(0.06, -s * 0.48 - c * 0.46 + 0.42) * intensity;
    const rightKneeX = Math.max(0.06, s * 0.48 + c * 0.46 + 0.42) * intensity;

    this.lerpRot(b.leftThigh, leftHipX, 0, 0.04, a);
    this.lerpRot(b.leftShin, leftKneeX, 0, 0, a);
    this.lerpRot(b.rightThigh, rightHipX, 0, -0.04, a);
    this.lerpRot(b.rightShin, rightKneeX, 0, 0, a);

    // Pelvis & torso counter-rotation + athletic forward sprint lean (+X leans torso toward +Z)
    this.lerpRot(b.hips, 0.04, -s * 0.14, s * 0.045, a);
    this.lerpRot(b.spine, 0.21, s * 0.22, -s * 0.05, a);

    // Head stays level and stabilized forward
    this.lerpRot(b.head, -0.15 + Math.abs(s) * 0.04, -s * 0.1, 0, a);

    // Free left arm pumps briskly opposite left leg; right book arm pumps gently in rhythm
    this.lerpRot(b.leftArm, s * 0.78 * intensity, 0, 0.12, a);
    this.lerpRot(b.rightArm, -s * 0.22 - 0.1, 0, -0.04, a);
  }

  private poseRigJump(velNorm: number, dt: number): void {
    const b = this.riggedBones!;
    const a = Math.min(1, dt * 15);
    // Energetic mid-air hurdle-clear runner pose (lead knee tucked high, trail leg swept back)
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
    // Tight tucked gymnastic roll pose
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

  private animatePlaceholderLimbs(cycle: number, amplitude: number): void {
    if (this.isCustomGlb) return;
    const s = Math.sin(cycle) * amplitude;
    if (this.placeholderParts.leftArm) this.placeholderParts.leftArm.rotation.x = s * 0.65;
    if (this.placeholderParts.rightArm) this.placeholderParts.rightArm.rotation.x = -s * 0.65;
    if (this.placeholderParts.leftFoot) {
      this.placeholderParts.leftFoot.rotation.x = -s * 0.55;
      this.placeholderParts.leftFoot.position.z = Math.max(0, s) * 0.08;
    }
    if (this.placeholderParts.rightFoot) {
      this.placeholderParts.rightFoot.rotation.x = s * 0.55;
      this.placeholderParts.rightFoot.position.z = Math.max(0, -s) * 0.08;
    }
    if (this.placeholderParts.headGroup) this.placeholderParts.headGroup.rotation.z = s * 0.045;
  }

  private buildBlindBoxPlaceholder(): {
    group: THREE.Group;
    parts: LionRig['placeholderParts'];
  } {
    const group = new THREE.Group();
    const matMane = new THREE.MeshStandardMaterial({ color: 0xffa818, roughness: 0.38 });
    const matWhite = new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.4 });
    const matBlue = new THREE.MeshStandardMaterial({ color: 0x1692ef, roughness: 0.35 });
    const matCream = new THREE.MeshStandardMaterial({ color: 0xfff6e9, roughness: 0.45 });

    const leftFoot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.36), matBlue);
    leftFoot.position.set(0.16, 0.08, 0.04);
    const rightFoot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.36), matBlue);
    rightFoot.position.set(-0.16, 0.08, 0.04);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 0.52, 16), matWhite);
    torso.position.set(0, 0.46, 0);

    const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.2, 6, 10), matWhite);
    leftArm.position.set(0.32, 0.5, 0);
    const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.2, 6, 10), matWhite);
    rightArm.position.set(-0.32, 0.5, 0);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.12, 0);
    headGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.46, 16, 14), matMane));
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 14), matCream);
    face.position.z = 0.16;
    headGroup.add(face);

    group.add(leftFoot, rightFoot, torso, leftArm, rightArm, headGroup);
    return { group, parts: { leftArm, rightArm, leftFoot, rightFoot, headGroup } };
  }
}
