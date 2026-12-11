import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SoundManager } from './audio';
import { CampusWorld } from './campusWorld';
import { GAME_CONFIG, LANE_POSITIONS, STORAGE_KEYS } from './config';
import {
  type ChipEntity,
  EntityFactory,
  type ObstacleEntity,
  type PowerupEntity,
} from './entities';
import { InputController } from './input';
import { LionRig } from './lionRig';
import { ParticleSystem } from './particles';
import type { GameCallbacks, GamePhase, InputAction, LaneIndex, RunStats } from './types';

export class ParkourEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly callbacks: GameCallbacks;

  public readonly audio: SoundManager;
  private readonly input: InputController;
  private readonly world: CampusWorld;
  private readonly lion: LionRig;
  private readonly factory: EntityFactory;
  private readonly particles: ParticleSystem;

  private readonly entityGroup = new THREE.Group();
  private obstacles: ObstacleEntity[] = [];
  private chips: ChipEntity[] = [];
  private powerups: PowerupEntity[] = [];

  // Game state
  private phase: GamePhase = 'title';
  private rafId = 0;
  private lastTime = 0;
  private hudEmitAccum = 0;

  // Player kinematic state
  private targetLane: LaneIndex = 1;
  private playerX = 0;
  private prevPlayerX = 0;
  private playerY = 0;
  private verticalVel = 0;
  private isGrounded = true;
  private isRolling = false;
  private rollTimer = 0;
  private pendingRollOnLand = false;
  private jumpBufferTimer = 0;
  private landSquash = 0;
  private jumpFlipAngle = 0;
  private dustStepAccum = 0;

  // Run progress
  private speed: number = GAME_CONFIG.baseSpeed;
  private distance = 0;
  private chipCount = 0;
  private score = 0;
  private bestScore = 0;
  private isNewBest = false;
  private nextMilestoneMeters = 250;

  // Power-ups & damage state
  private magnetTimer = 0;
  private hasShield = false;
  private invulnTimer = 0;
  private crashTimer = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;

  // Spawner cursor
  private nextWaveZ: number = GAME_CONFIG.initialSafeZ;
  private wavesSpawned = 0;

  // Camera transition lerp
  private camBlend = 0; // 0 = title hero view, 1 = gameplay chase view
  private readonly camCurrentPos = new THREE.Vector3(0.8, 2.05, 4.4);
  private readonly camCurrentLook = new THREE.Vector3(0, 1.0, 0);

  constructor(canvas: HTMLCanvasElement, callbacks: GameCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.bestScore = Number(localStorage.getItem(STORAGE_KEYS.bestScore) || '0') || 0;

    // Renderer tuned for crisp visuals + smooth 60fps on both mobile and desktop
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    // Bright sunny sky scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bdcff);
    this.scene.fog = new THREE.Fog(0xcbeeff, 54, 128);

    // Subtle studio IBL environment so PBR textures gleam without washing out colors
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(56, 1, 0.1, 240);

    this.setupLights();

    this.world = new CampusWorld();
    this.scene.add(this.world.root);

    this.lion = new LionRig();
    this.scene.add(this.lion.root);

    this.scene.add(this.entityGroup);

    this.particles = new ParticleSystem();
    this.scene.add(this.particles.root);

    this.factory = new EntityFactory();
    this.audio = new SoundManager();
    this.input = new InputController(this.canvas, {
      onAction: (action) => this.handleAction(action),
      onPauseToggle: () => this.togglePause(),
      onConfirm: () => {
        if (this.phase === 'title' || this.phase === 'gameover') {
          this.startRun();
        } else if (this.phase === 'paused') {
          this.resume();
        }
      },
    });

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.handleResize();

    // Auto-check if user placed public/models/lion.glb
    void this.tryAutoLoadCustomModel();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private setupLights(): void {
    // Warm sunlit sky + creamy sunlit ground bounce
    const hemi = new THREE.HemisphereLight(0xf2faff, 0xfff0d4, 0.88);
    this.scene.add(hemi);

    // Warm afternoon campus sunlight with crisp shadows
    const sun = new THREE.DirectionalLight(0xfff9e6, 1.24);
    sun.position.set(14, 26, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 90;
    const d = 24;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Gentle cool front-left rim fill so the blind-box lion stays vibrant from all angles
    const rim = new THREE.DirectionalLight(0x93d5ff, 0.42);
    rim.position.set(-12, 9, 10);
    this.scene.add(rim);
  }

  private async tryAutoLoadCustomModel(): Promise<void> {
    const loaded = await this.lion.tryLoadDefaultGlb();
    if (loaded) {
      this.callbacks.onModelStatus('当前形象：已加载高清骨骼版 lion.glb ✨（支持真实迈腿跑步）');
    }
  }

  public async loadLocalGlbFile(file: File): Promise<void> {
    this.callbacks.onModelStatus(`正在加载 ${file.name} ...`);
    try {
      await this.lion.loadGlbFromFile(file);
      this.callbacks.onModelStatus(`当前形象：已加载本地模型 ${file.name} ✨（刷新后恢复默认，永久替换请放入 public/models/lion.glb）`);
    } catch (err) {
      console.error('Failed to load GLB:', err);
      this.callbacks.onModelStatus('模型加载失败：请确认是有效的 .glb 文件');
    }
  }

  public getBestScore(): number {
    return this.bestScore;
  }

  public getPhase(): GamePhase {
    return this.phase;
  }

  public startRun(): void {
    this.audio.unlock();
    this.clearEntities();
    this.particles.clear();
    this.world.reset();

    this.targetLane = 1;
    this.playerX = 0;
    this.prevPlayerX = 0;
    this.playerY = 0;
    this.verticalVel = 0;
    this.isGrounded = true;
    this.isRolling = false;
    this.rollTimer = 0;
    this.pendingRollOnLand = false;
    this.jumpBufferTimer = 0;
    this.landSquash = 0;
    this.jumpFlipAngle = 0;

    this.speed = GAME_CONFIG.baseSpeed;
    this.distance = 0;
    this.chipCount = 0;
    this.score = 0;
    this.isNewBest = false;
    this.nextMilestoneMeters = 250;

    this.magnetTimer = 0;
    this.hasShield = false;
    this.invulnTimer = 0;
    this.crashTimer = 0;
    this.shakeTimer = 0;

    this.nextWaveZ = GAME_CONFIG.initialSafeZ;
    this.wavesSpawned = 0;
    this.fillUpcomingWaves();

    this.setPhase('playing');
    this.audio.startBgm();
    this.emitStats();
  }

  public goToTitle(): void {
    this.clearEntities();
    this.particles.clear();
    this.world.reset();
    this.playerX = 0;
    this.playerY = 0;
    this.targetLane = 1;
    this.magnetTimer = 0;
    this.hasShield = false;
    this.invulnTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.audio.stopBgm();
    this.setPhase('title');
  }

  public pause(): void {
    if (this.phase !== 'playing') return;
    this.shakeTimer = 0;
    this.audio.stopBgm();
    this.setPhase('paused');
  }

  public resume(): void {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.audio.startBgm();
    this.lastTime = performance.now();
    this.setPhase('playing');
  }

  public togglePause(): void {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    this.input.setPlayingEnabled(next === 'playing');
    this.callbacks.onPhaseChange(next);
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden && this.phase === 'playing') {
      this.pause();
    }
  };

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  };

  private handleAction(action: InputAction): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();

    if (action === 'left') {
      if (this.targetLane > 0) {
        this.targetLane = (this.targetLane - 1) as LaneIndex;
        this.audio.playLaneSwitch();
      }
    } else if (action === 'right') {
      if (this.targetLane < 2) {
        this.targetLane = (this.targetLane + 1) as LaneIndex;
        this.audio.playLaneSwitch();
      }
    } else if (action === 'jump') {
      if (this.isGrounded) {
        this.triggerJump();
      } else {
        // Buffer jump slightly before landing for ultra-responsive controls
        this.jumpBufferTimer = 0.16;
      }
    } else if (action === 'roll') {
      if (this.isGrounded) {
        this.triggerRoll();
      } else {
        // Fast-fall slam into immediate roll on landing!
        this.verticalVel = Math.min(this.verticalVel, GAME_CONFIG.fastFallVelocity);
        this.pendingRollOnLand = true;
      }
    }
  }

  private triggerJump(): void {
    this.isGrounded = false;
    this.isRolling = false;
    this.rollTimer = 0;
    this.pendingRollOnLand = false;
    this.jumpBufferTimer = 0;
    this.verticalVel = GAME_CONFIG.jumpVelocity;
    this.jumpFlipAngle = 0;
    this.audio.playJump();
    this.particles.burst(this.playerX, 0.15, 0.1, 'dust', 6, 3.0);
  }

  private triggerRoll(): void {
    this.isRolling = true;
    this.rollTimer = GAME_CONFIG.rollDuration;
    this.pendingRollOnLand = false;
    this.audio.playRoll();
    this.particles.burst(this.playerX, 0.15, 0.2, 'dust', 5, 2.8);
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    if (this.phase === 'playing') {
      this.updatePlaying(dt);
    } else if (this.phase === 'title') {
      this.world.update(dt, 4.5);
      this.lion.root.position.set(0, 0, 0);
      this.lion.update(
        dt,
        {
          phase: 'title',
          speed: 0,
          isGrounded: true,
          verticalVel: 0,
          isRolling: false,
          rollProgress: 0,
          laneVelX: 0,
          hasShield: false,
          hasMagnet: false,
          invulnTimer: 0,
          crashTimer: 0,
          landSquash: 0,
          jumpFlipAngle: 0,
        },
        0
      );
    } else if (this.phase === 'gameover') {
      this.crashTimer += dt;
      this.particles.update(dt, 0);
      this.lion.update(
        dt,
        {
          phase: 'gameover',
          speed: 0,
          isGrounded: true,
          verticalVel: 0,
          isRolling: false,
          rollProgress: 0,
          laneVelX: 0,
          hasShield: false,
          hasMagnet: false,
          invulnTimer: 0,
          crashTimer: this.crashTimer,
          landSquash: 0,
          jumpFlipAngle: 0,
        },
        this.playerY
      );
    }

    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private updatePlaying(dt: number): void {
    // 1. Speed & distance progression
    this.speed = Math.min(GAME_CONFIG.maxSpeed, this.speed + GAME_CONFIG.speedAcceleration * dt);
    const deltaDist = this.speed * dt;
    this.distance += deltaDist;
    this.score = Math.floor(
      this.distance * GAME_CONFIG.distanceScorePerMeter + this.chipCount * GAME_CONFIG.chipScoreValue
    );

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.isNewBest = true;
    }

    // Distance milestones every 250m
    if (this.distance >= this.nextMilestoneMeters) {
      this.callbacks.onMilestone(`🔥 ${this.nextMilestoneMeters}m 达成！校园冲刺提速！`);
      this.audio.playMilestone();
      this.nextMilestoneMeters += 250;
    }

    // 2. Timers
    if (this.magnetTimer > 0) this.magnetTimer = Math.max(0, this.magnetTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    if (this.landSquash > 0) this.landSquash = Math.max(0, this.landSquash - dt * 5.2);

    // 3. Lateral lane movement
    this.prevPlayerX = this.playerX;
    const targetX = LANE_POSITIONS[this.targetLane];
    const t = 1 - Math.exp(-GAME_CONFIG.laneSwitchSpeed * dt);
    this.playerX = THREE.MathUtils.lerp(this.playerX, targetX, t);
    const laneVelX = dt > 0.0001 ? (this.playerX - this.prevPlayerX) / dt : 0;

    // 4. Vertical jump & landing
    if (!this.isGrounded) {
      this.verticalVel -= GAME_CONFIG.gravity * dt;
      this.playerY += this.verticalVel * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.verticalVel = 0;
        this.isGrounded = true;
        this.landSquash = 1.0;
        this.particles.burst(this.playerX, 0.1, 0, 'dust', 7, 3.2);

        if (this.pendingRollOnLand) {
          this.triggerRoll();
        } else if (this.jumpBufferTimer > 0) {
          this.triggerJump();
        }
      }
    }

    // 5. Roll timer
    if (this.isRolling) {
      this.rollTimer -= dt;
      if (this.rollTimer <= 0) {
        this.isRolling = false;
        this.rollTimer = 0;
      }
    }

    // Footstep dust puffs while sprinting
    if (this.isGrounded) {
      this.dustStepAccum += dt * (this.speed * 0.45);
      if (this.dustStepAccum >= 1.6) {
        this.dustStepAccum = 0;
        this.particles.burst(this.playerX, 0.08, 0.25, 'dust', 2, 1.5);
      }
    }

    // 6. Update world, lion rig, particles
    this.world.update(dt, this.speed);
    this.lion.root.position.set(this.playerX, this.playerY, 0);
    this.lion.update(
      dt,
      {
        phase: 'playing',
        speed: this.speed,
        isGrounded: this.isGrounded,
        verticalVel: this.verticalVel,
        isRolling: this.isRolling,
        rollProgress: this.isRolling ? 1 - this.rollTimer / GAME_CONFIG.rollDuration : 0,
        laneVelX,
        hasShield: this.hasShield,
        hasMagnet: this.magnetTimer > 0,
        invulnTimer: this.invulnTimer,
        crashTimer: 0,
        landSquash: this.landSquash,
        jumpFlipAngle: this.jumpFlipAngle,
      },
      this.playerY
    );
    this.particles.update(dt, this.speed);

    // 7. Move & recycle obstacles, chips, power-ups
    this.nextWaveZ += deltaDist;
    this.fillUpcomingWaves();
    this.updateEntitiesAndCollisions(dt, deltaDist);

    // 8. Throttled HUD updates (~20fps for crisp numbers without layout thrash)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitStats();
    }
  }

  private updateEntitiesAndCollisions(dt: number, deltaDist: number): void {
    const pMinX = this.playerX - GAME_CONFIG.playerRadiusX;
    const pMaxX = this.playerX + GAME_CONFIG.playerRadiusX;
    const pMinZ = -GAME_CONFIG.playerRadiusZ;
    const pMaxZ = GAME_CONFIG.playerRadiusZ;
    const pMinY = this.playerY;
    const pMaxY =
      this.playerY + (this.isRolling ? GAME_CONFIG.playerRollHeight : GAME_CONFIG.playerStandHeight);

    const nowSec = performance.now() * 0.001;

    // --- Obstacles ---
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.mesh.position.z += deltaDist + obs.extraSpeed * dt;

      if (obs.mesh.position.z > GAME_CONFIG.despawnZ) {
        this.entityGroup.remove(obs.mesh);
        this.obstacles.splice(i, 1);
        continue;
      }

      if (obs.hit || this.invulnTimer > 0) continue;

      const ox = obs.mesh.position.x;
      const oz = obs.mesh.position.z;
      const overlapX = pMaxX > ox - obs.halfX && pMinX < ox + obs.halfX;
      const overlapZ = pMaxZ > oz - obs.halfZ && pMinZ < oz + obs.halfZ;
      const overlapY = pMaxY > obs.minY && pMinY < obs.maxY;

      if (overlapX && overlapZ && overlapY) {
        if (this.hasShield) {
          // Shield saves the run!
          this.hasShield = false;
          this.invulnTimer = GAME_CONFIG.invulnAfterShieldBreak;
          obs.hit = true;
          obs.mesh.visible = false;
          this.triggerShake(0.32, 0.35);
          this.audio.playShieldBreak();
          this.particles.burst(this.playerX, this.playerY + 0.9, 0, 'cyan', 22, 6.8);
          this.callbacks.onMilestone('🛡️ 护盾抵挡了一次撞击！');
          this.emitStats();
        } else {
          this.triggerGameOver();
          return;
        }
      }
    }

    // --- Energy Chips ---
    const magnetActive = this.magnetTimer > 0;
    const playerCenterY = this.playerY + 0.85;

    for (let i = this.chips.length - 1; i >= 0; i--) {
      const chip = this.chips[i];
      chip.mesh.position.z += deltaDist;
      chip.mesh.rotation.y += dt * 3.8;

      if (chip.mesh.position.z > GAME_CONFIG.despawnZ || chip.collected) {
        this.entityGroup.remove(chip.mesh);
        this.chips.splice(i, 1);
        continue;
      }

      // Magnet pull across all 3 lanes
      const dx = this.playerX - chip.mesh.position.x;
      const dy = playerCenterY - chip.mesh.position.y;
      const dz = 0 - chip.mesh.position.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (magnetActive && distSq < GAME_CONFIG.magnetRange * GAME_CONFIG.magnetRange) {
        const pull = Math.min(1, dt * 13);
        chip.mesh.position.x += dx * pull;
        chip.mesh.position.y += dy * pull;
        chip.mesh.position.z += dz * pull;
      } else {
        chip.mesh.position.y = chip.baseY + Math.sin(nowSec * 4.5 + chip.phase) * 0.12;
      }

      // Pickup distance check
      const rx = this.playerX - chip.mesh.position.x;
      const ry = playerCenterY - chip.mesh.position.y;
      const rz = -chip.mesh.position.z;
      if (rx * rx + ry * ry + rz * rz < 1.35 * 1.35) {
        chip.collected = true;
        this.chipCount++;
        this.audio.playChip();
        this.particles.burst(chip.mesh.position.x, chip.mesh.position.y, chip.mesh.position.z, 'gold', 7, 3.8);
        this.entityGroup.remove(chip.mesh);
        this.chips.splice(i, 1);
      }
    }

    // --- Power-ups ---
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      pu.mesh.position.z += deltaDist;
      pu.mesh.rotation.y += dt * 2.8;
      pu.mesh.position.y = 1.18 + Math.sin(nowSec * 3.8 + pu.phase) * 0.18;

      if (pu.mesh.position.z > GAME_CONFIG.despawnZ || pu.collected) {
        this.entityGroup.remove(pu.mesh);
        this.powerups.splice(i, 1);
        continue;
      }

      const rx = this.playerX - pu.mesh.position.x;
      const ry = playerCenterY - pu.mesh.position.y;
      const rz = -pu.mesh.position.z;
      if (rx * rx + ry * ry + rz * rz < 1.55 * 1.55) {
        pu.collected = true;
        this.audio.playPowerup();
        if (pu.kind === 'magnet') {
          this.magnetTimer = GAME_CONFIG.magnetDuration;
          this.particles.burst(pu.mesh.position.x, pu.mesh.position.y, 0, 'coral', 14, 5.2);
          this.callbacks.onMilestone('🧲 能量磁铁启动！全赛道吸芯中');
        } else {
          this.hasShield = true;
          this.particles.burst(pu.mesh.position.x, pu.mesh.position.y, 0, 'cyan', 14, 5.2);
          this.callbacks.onMilestone('🛡️ 科技护盾就绪！可抵挡一次撞击');
        }
        this.entityGroup.remove(pu.mesh);
        this.powerups.splice(i, 1);
        this.emitStats();
      }
    }
  }

  private fillUpcomingWaves(): void {
    while (this.nextWaveZ > GAME_CONFIG.spawnZ) {
      this.spawnWave(this.nextWaveZ);
      this.wavesSpawned++;
      // Gap scales gently with current speed so reaction time stays fair & rhythmic
      const speedFactor = (this.speed - GAME_CONFIG.baseSpeed) / (GAME_CONFIG.maxSpeed - GAME_CONFIG.baseSpeed);
      const waveSpacing = 17.5 + speedFactor * 6.5 + Math.random() * 3.5;
      this.nextWaveZ -= waveSpacing;
    }
  }

  private spawnWave(z: number): void {
    const lanes: LaneIndex[] = [0, 1, 2];
    const pickLane = (): LaneIndex => lanes[Math.floor(Math.random() * 3)];
    const shuffled = [...lanes].sort(() => Math.random() - 0.5);

    // Friendly introductory sequence for the first 3 waves
    let pattern: number;
    if (this.wavesSpawned === 0) {
      pattern = 0; // Jump hurdle with coin arc
    } else if (this.wavesSpawned === 1) {
      pattern = 1; // Overhead banner with ground coin trail
    } else if (this.wavesSpawned === 2) {
      pattern = 2; // Campus shuttle with side coins
    } else {
      const maxPattern = this.distance > 220 ? 6 : 5;
      pattern = Math.floor(Math.random() * maxPattern);
    }

    let safePowerupLane: LaneIndex = shuffled[2];

    if (pattern === 0) {
      // Jumpable hurdle + parabolic arc of energy chips right over it
      const l = this.wavesSpawned === 0 ? 1 : pickLane();
      this.addObstacle('hurdle', l, z);
      this.addChipArcOver(l, z);
      // Optionally add a crate on another lane after early game
      if (this.wavesSpawned > 4 && Math.random() < 0.55) {
        const other = shuffled.find((x) => x !== l)!;
        this.addObstacle('crates', other, z);
      }
      safePowerupLane = shuffled.find((x) => x !== l) ?? 1;
    } else if (pattern === 1) {
      // Duckable overhead banner + inviting ground chip ribbon right underneath
      const l = this.wavesSpawned === 1 ? 1 : pickLane();
      this.addObstacle('banner', l, z);
      this.addChipLine(l, z + 3.2, 5, 1.75, 0.72);
      if (this.wavesSpawned > 3 && Math.random() < 0.55) {
        const other = shuffled.find((x) => x !== l)!;
        this.addObstacle('hurdle', other, z);
      }
      safePowerupLane = shuffled.find((x) => x !== l) ?? 0;
    } else if (pattern === 2) {
      // Campus shuttle bus in 1 lane (or 2 shuttles at higher distance leaving 1 open lane)
      const [l0, l1, l2] = shuffled;
      this.addObstacle('shuttle', l0, z, false);
      if (this.distance > 140 && Math.random() < 0.45) {
        this.addObstacle('shuttle', l1, z, false);
        this.addChipLine(l2, z + 3.5, 5, 1.8, 0.85);
        safePowerupLane = l2;
      } else {
        this.addChipLine(l1, z + 3.2, 5, 1.8, 0.85);
        safePowerupLane = l2;
      }
    } else if (pattern === 3) {
      // Triple-choice campus challenge: shuttle + hurdle + banner (2 lanes clearable by action!)
      const [l0, l1, l2] = shuffled;
      this.addObstacle('shuttle', l0, z, false);
      this.addObstacle('hurdle', l1, z);
      this.addChipArcOver(l1, z);
      this.addObstacle('banner', l2, z);
      safePowerupLane = l1;
    } else if (pattern === 4) {
      // Staggered S-curve crates with guiding chip line
      const [l0, l1, l2] = shuffled;
      this.addObstacle('crates', l0, z + 2.5);
      this.addObstacle('crates', l1, z - 4.5);
      this.addChipLine(l2, z + 3, 5, 1.9, 0.85);
      safePowerupLane = l2;
    } else {
      // Express oncoming orange campus shuttle! (Always leaves 2 clear/actionable lanes)
      const [l0, l1, l2] = shuffled;
      this.addObstacle('shuttle', l0, z - 8, true);
      this.addObstacle('hurdle', l1, z);
      this.addChipLine(l2, z + 2, 4, 1.8, 0.85);
      safePowerupLane = l2;
    }

    // Periodically spawn Magnet or Shield power-up (every ~5 waves)
    if (this.wavesSpawned > 2 && this.wavesSpawned % 5 === 0) {
      const kind = !this.hasShield && Math.random() < 0.52 ? 'shield' : 'magnet';
      const pu = this.factory.createPowerup(kind, safePowerupLane, z - 7.5);
      this.powerups.push(pu);
      this.entityGroup.add(pu.mesh);
    }
  }

  private addObstacle(
    kind: ObstacleEntity['kind'],
    lane: LaneIndex,
    z: number,
    moving = false
  ): void {
    const obs = this.factory.createObstacle(kind, lane, z, moving);
    this.obstacles.push(obs);
    this.entityGroup.add(obs.mesh);
  }

  private addChipLine(lane: LaneIndex, startZ: number, count: number, spacing: number, y: number): void {
    for (let i = 0; i < count; i++) {
      const chip = this.factory.createChip(lane, y, startZ - i * spacing);
      this.chips.push(chip);
      this.entityGroup.add(chip.mesh);
    }
  }

  private addChipArcOver(lane: LaneIndex, centerZ: number): void {
    const offsets = [-3.4, -1.7, 0, 1.7, 3.4];
    const heights = [0.95, 1.65, 2.05, 1.65, 0.95];
    for (let i = 0; i < offsets.length; i++) {
      const chip = this.factory.createChip(lane, heights[i], centerZ + offsets[i]);
      this.chips.push(chip);
      this.entityGroup.add(chip.mesh);
    }
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = duration;
    this.shakeIntensity = intensity;
  }

  private triggerGameOver(): void {
    this.audio.stopBgm();
    this.audio.playCrash();
    this.triggerShake(0.42, 0.45);
    this.particles.burst(this.playerX, this.playerY + 0.9, 0, 'coral', 18, 6.0);
    this.particles.burst(this.playerX, this.playerY + 1.1, 0, 'gold', 12, 5.2);

    if (this.isNewBest) {
      localStorage.setItem(STORAGE_KEYS.bestScore, String(this.bestScore));
    }
    const prevBestDist = Number(localStorage.getItem(STORAGE_KEYS.bestDistance) || '0') || 0;
    const distInt = Math.floor(this.distance);
    if (distInt > prevBestDist) {
      localStorage.setItem(STORAGE_KEYS.bestDistance, String(distInt));
    }

    this.crashTimer = 0;
    this.setPhase('gameover');

    // Render one clean frame and capture a snapshot for the shareable scorecard
    this.renderer.render(this.scene, this.camera);
    let snapshot: string | null = null;
    try {
      snapshot = this.canvas.toDataURL('image/jpeg', 0.86);
    } catch {
      snapshot = null;
    }

    const stats = this.buildStats();
    this.callbacks.onStatsUpdate(stats);
    this.callbacks.onGameOver(stats, snapshot);
  }

  private updateCamera(dt: number): void {
    const aspect = this.camera.aspect;
    const isPortrait = aspect < 0.88;

    // Smoothly adapt FOV for portrait mobile vs landscape desktop + subtle speed punch
    const speedRatio =
      this.phase === 'playing'
        ? (this.speed - GAME_CONFIG.baseSpeed) / (GAME_CONFIG.maxSpeed - GAME_CONFIG.baseSpeed)
        : 0;
    const baseFov = isPortrait ? 64 : 53;
    const targetFov = baseFov + speedRatio * 5.0;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    // Target camera position & lookAt
    const targetBlend = this.phase === 'title' ? 0 : 1;
    this.camBlend = THREE.MathUtils.lerp(this.camBlend, targetBlend, Math.min(1, dt * 5.2));

    // Title showcase camera (frames full lion cleanly above bottom CTA buttons!)
    const titlePos = new THREE.Vector3(
      isPortrait ? 0.55 : 0.95,
      isPortrait ? 1.88 : 1.78,
      isPortrait ? 5.6 : 4.65
    );
    const titleLook = new THREE.Vector3(0, isPortrait ? 0.56 : 0.62, 0);

    // Gameplay chase camera (shows all 3 lanes clearly on both portrait & landscape)
    const chaseZ = isPortrait ? 8.9 : 7.25;
    const chaseY = isPortrait ? 4.85 : 4.05;
    const chasePos = new THREE.Vector3(
      this.playerX * 0.58,
      chaseY + this.playerY * 0.28,
      chaseZ
    );
    const chaseLook = new THREE.Vector3(
      this.playerX * 0.35,
      1.45 + this.playerY * 0.16,
      -10.5
    );

    const desiredPos = titlePos.lerp(chasePos, this.camBlend);
    const desiredLook = titleLook.lerp(chaseLook, this.camBlend);

    const followLerp = Math.min(1, dt * 11);
    this.camCurrentPos.lerp(desiredPos, followLerp);
    this.camCurrentLook.lerp(desiredLook, followLerp);

    // Camera impact shake (decays smoothly in all non-paused phases, including gameover)
    let sx = 0;
    let sy = 0;
    if (this.shakeTimer > 0 && this.phase !== 'paused') {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const mag = this.shakeIntensity * (this.shakeTimer / 0.42);
      sx = (Math.random() - 0.5) * mag;
      sy = (Math.random() - 0.5) * mag;
    }

    this.camera.position.set(this.camCurrentPos.x + sx, this.camCurrentPos.y + sy, this.camCurrentPos.z);
    this.camera.lookAt(this.camCurrentLook);
  }

  private buildStats(): RunStats {
    return {
      score: this.score,
      distance: Math.floor(this.distance),
      chips: this.chipCount,
      bestScore: this.bestScore,
      isNewBest: this.isNewBest,
      speedRatio: (this.speed - GAME_CONFIG.baseSpeed) / (GAME_CONFIG.maxSpeed - GAME_CONFIG.baseSpeed),
      magnetRemaining: this.magnetTimer,
      magnetMax: GAME_CONFIG.magnetDuration,
      hasShield: this.hasShield,
    };
  }

  private emitStats(): void {
    this.callbacks.onStatsUpdate(this.buildStats());
  }

  private clearEntities(): void {
    for (const o of this.obstacles) this.entityGroup.remove(o.mesh);
    for (const c of this.chips) this.entityGroup.remove(c.mesh);
    for (const p of this.powerups) this.entityGroup.remove(p.mesh);
    this.obstacles = [];
    this.chips = [];
    this.powerups = [];
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.audio.stopBgm();
    this.input.dispose();
    this.renderer.dispose();
  }
}
