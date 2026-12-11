import * as THREE from 'three';
import { LANE_POSITIONS } from './config';
import type { LaneIndex, ObstacleKind, PowerupKind } from './types';

export interface ObstacleEntity {
  id: number;
  kind: ObstacleKind;
  lane: LaneIndex;
  mesh: THREE.Group;
  halfX: number;
  halfZ: number;
  minY: number;
  maxY: number;
  extraSpeed: number; // oncoming speed for moving campus shuttles
  hit: boolean;
}

export interface ChipEntity {
  mesh: THREE.Group;
  lane: LaneIndex;
  baseY: number;
  collected: boolean;
  phase: number;
}

export interface PowerupEntity {
  kind: PowerupKind;
  mesh: THREE.Group;
  lane: LaneIndex;
  collected: boolean;
  phase: number;
}

/**
 * Factory for crisp, color-coded cartoon campus obstacles, energy chips, and power-ups.
 * Shares geometry & materials across instances so spawning causes minimal GC / draw overhead.
 */
export class EntityFactory {
  private nextId = 1;

  // Shared materials
  private readonly matRed = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
  private readonly matWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 });
  private readonly matBlue = new THREE.MeshStandardMaterial({ color: 0x1d8cf8, roughness: 0.38 });
  private readonly matDarkBlue = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.4 });
  private readonly matYellow = new THREE.MeshStandardMaterial({ color: 0xffc414, roughness: 0.35 });
  private readonly matOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 });
  private readonly matWood = new THREE.MeshStandardMaterial({ color: 0xd99b52, roughness: 0.72 });
  private readonly matWoodDark = new THREE.MeshStandardMaterial({ color: 0xb07535, roughness: 0.78 });
  private readonly matMint = new THREE.MeshStandardMaterial({ color: 0x2dd4bf, roughness: 0.45 });
  private readonly matGlass = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.2,
    roughness: 0.15,
    metalness: 0.2,
  });
  private readonly matTire = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
  private readonly matLight = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfde047,
    emissiveIntensity: 0.9,
  });
  private readonly matChipGold = new THREE.MeshStandardMaterial({
    color: 0xffc824,
    emissive: 0xd97706,
    emissiveIntensity: 0.32,
    roughness: 0.22,
    metalness: 0.45,
  });
  private readonly matChipCore = new THREE.MeshStandardMaterial({
    color: 0x38d9ff,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.65,
    roughness: 0.15,
  });
  private readonly matShield = new THREE.MeshStandardMaterial({
    color: 0x38d9ff,
    emissive: 0x0284c7,
    emissiveIntensity: 0.5,
    roughness: 0.18,
    metalness: 0.15,
  });
  private readonly matSilver = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.25,
    metalness: 0.6,
  });

  // Shared geometries for frequent collectibles
  private readonly chipOuterGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.11, 16);
  private readonly chipCoreGeo = new THREE.OctahedronGeometry(0.18, 0);

  public createObstacle(kind: ObstacleKind, lane: LaneIndex, z: number, moving = false): ObstacleEntity {
    const x = LANE_POSITIONS[lane];
    let mesh: THREE.Group;
    let halfX = 0.92;
    let halfZ = 0.4;
    let minY = 0;
    let maxY = 1.0;
    let extraSpeed = 0;

    if (kind === 'hurdle') {
      mesh = this.buildHurdle();
      halfX = 0.92;
      halfZ = 0.3;
      minY = 0;
      maxY = 0.9;
    } else if (kind === 'banner') {
      mesh = this.buildOverheadBanner();
      halfX = 0.96;
      halfZ = 0.36;
      minY = 0.96; // clear underneath when rolling (playerRollHeight = 0.72)
      maxY = 2.6;
    } else if (kind === 'shuttle') {
      mesh = this.buildCampusShuttle(moving);
      halfX = 0.95;
      halfZ = 2.6;
      minY = 0;
      maxY = 2.45;
      extraSpeed = moving ? 6.5 : 0;
    } else {
      mesh = this.buildCrateStack();
      halfX = 0.92;
      halfZ = 0.68;
      minY = 0;
      maxY = 1.85;
    }

    mesh.position.set(x, 0, z);
    return {
      id: this.nextId++,
      kind,
      lane,
      mesh,
      halfX,
      halfZ,
      minY,
      maxY,
      extraSpeed,
      hit: false,
    };
  }

  private buildHurdle(): THREE.Group {
    const g = new THREE.Group();

    // Two blue metal L-feet
    for (const side of [-0.95, 0.95]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.72), this.matBlue);
      foot.position.set(side, 0.05, 0.1);
      foot.castShadow = true;
      g.add(foot);

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.88, 0.11), this.matBlue);
      post.position.set(side, 0.46, 0);
      post.castShadow = true;
      g.add(post);
    }

    // Bright red-and-white striped crossbar (unmistakable JUMP signifier)
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.28, 0.14), this.matWhite);
    bar.position.set(0, 0.78, 0);
    bar.castShadow = true;
    g.add(bar);

    for (const sx of [-0.66, 0, 0.66]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.29, 0.155), this.matRed);
      stripe.position.set(sx, 0.78, 0);
      g.add(stripe);
    }

    return g;
  }

  private buildOverheadBanner(): THREE.Group {
    const g = new THREE.Group();

    // Side pillars outside the rollable center lane space
    for (const side of [-1.05, 1.05]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 2.55, 8), this.matBlue);
      post.position.set(side, 1.275, 0);
      post.castShadow = true;
      g.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), this.matYellow);
      cap.position.set(side, 2.6, 0);
      g.add(cap);
    }

    // Overhead bright yellow-orange signboard suspended from y = 1.08 to y = 2.35
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.12, 0.28), this.matYellow);
    board.position.set(0, 1.72, 0);
    board.castShadow = true;
    g.add(board);

    // Top & bottom bold blue trim bars
    for (const ty of [1.14, 2.3]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 0.32), this.matBlue);
      trim.position.set(0, ty, 0);
      g.add(trim);
    }

    // Clear white chevron arrow pointing DOWN on front face (+Z) so players instantly know to roll under!
    const arrowL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.06), this.matWhite);
    arrowL.position.set(-0.15, 1.66, 0.16);
    arrowL.rotation.z = -0.62;
    g.add(arrowL);

    const arrowR = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.06), this.matWhite);
    arrowR.position.set(0.15, 1.66, 0.16);
    arrowR.rotation.z = 0.62;
    g.add(arrowR);

    return g;
  }

  private buildCampusShuttle(moving: boolean): THREE.Group {
    const g = new THREE.Group();
    const bodyMat = moving ? this.matOrange : this.matYellow;

    // Main shuttle body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.82, 5.15), bodyMat);
    body.position.set(0, 1.24, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Rounded white/blue roof cap
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.26, 4.9), this.matWhite);
    roof.position.set(0, 2.26, 0);
    roof.castShadow = true;
    g.add(roof);

    // Campus stripe band around waist
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.24, 5.18), this.matBlue);
    stripe.position.set(0, 1.08, 0);
    g.add(stripe);

    // Front panoramic windshield (+Z facing the player!)
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.72, 0.08), this.matGlass);
    windshield.position.set(0, 1.66, 2.58);
    g.add(windshield);

    // Side windows
    for (const side of [-1, 1] as const) {
      const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.64, 3.85), this.matGlass);
      sideWin.position.set(side * 0.99, 1.66, -0.1);
      g.add(sideWin);
    }

    // Headlights (extra glowing when oncoming!)
    for (const lx of [-0.66, 0.66]) {
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 12), this.matLight);
      light.rotation.x = Math.PI / 2;
      light.position.set(lx, 0.72, 2.58);
      g.add(light);
    }

    // Bumper
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.24, 0.22), this.matDarkBlue);
    bumper.position.set(0, 0.42, 2.6);
    g.add(bumper);

    // Four wheels
    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.24, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-0.95, 0.95]) {
      for (const wz of [-1.55, 1.55]) {
        const w = new THREE.Mesh(wheelGeo, this.matTire);
        w.position.set(wx, 0.38, wz);
        w.castShadow = true;
        g.add(w);
      }
    }

    return g;
  }

  private buildCrateStack(): THREE.Group {
    const g = new THREE.Group();

    // Base pair of gym crates
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.94, 1.24), this.matWood);
    crate1.position.set(0, 0.47, 0);
    crate1.castShadow = true;
    crate1.receiveShadow = true;
    g.add(crate1);

    const trim1 = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.14, 1.28), this.matWoodDark);
    trim1.position.set(0, 0.88, 0);
    g.add(trim1);

    // Top teal campus supply box
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.84, 1.05), this.matMint);
    crate2.position.set(0, 1.36, -0.04);
    crate2.rotation.y = 0.08;
    crate2.castShadow = true;
    g.add(crate2);

    // Cute orange traffic cone on top edge
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.56, 10), this.matOrange);
    cone.position.set(0.54, 1.22, 0.42);
    cone.castShadow = true;
    g.add(cone);

    return g;
  }

  public createChip(lane: LaneIndex, y: number, z: number): ChipEntity {
    const g = new THREE.Group();
    const coin = new THREE.Mesh(this.chipOuterGeo, this.matChipGold);
    coin.rotation.x = Math.PI / 2;
    coin.castShadow = true;
    g.add(coin);

    const core = new THREE.Mesh(this.chipCoreGeo, this.matChipCore);
    g.add(core);

    g.position.set(LANE_POSITIONS[lane], y, z);
    return {
      mesh: g,
      lane,
      baseY: y,
      collected: false,
      phase: Math.random() * Math.PI * 2,
    };
  }

  public createPowerup(kind: PowerupKind, lane: LaneIndex, z: number): PowerupEntity {
    const g = new THREE.Group();

    // Outer floating halo ring
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.055, 10, 24),
      kind === 'magnet' ? this.matYellow : this.matShield
    );
    g.add(halo);

    if (kind === 'magnet') {
      // U-shaped cartoon magnet
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.11, 10, 18, Math.PI),
        this.matRed
      );
      arc.position.y = 0.04;
      g.add(arc);

      for (const sx of [-0.28, 0.28]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 10), this.matRed);
        leg.position.set(sx, -0.08, 0);
        g.add(leg);
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 10), this.matSilver);
        tip.position.set(sx, -0.24, 0);
        g.add(tip);
      }
    } else {
      // Glowing cyan shield badge
      const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 1), this.matShield);
      emblem.scale.set(0.95, 1.15, 0.48);
      g.add(emblem);
    }

    g.position.set(LANE_POSITIONS[lane], 1.15, z);
    return {
      kind,
      mesh: g,
      lane,
      collected: false,
      phase: Math.random() * Math.PI * 2,
    };
  }
}
