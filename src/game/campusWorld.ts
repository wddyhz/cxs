import * as THREE from 'three';
import { LANE_WIDTH } from './config';

interface TrackSegment {
  group: THREE.Group;
  z: number;
}

/**
 * Bright Cartoon Campus World:
 * - Endless recycled 3-lane sunlit campus boulevard + athletic border + emerald lawns
 * - Varied pastel-bright campus buildings (library, academic hall, gym, clock tower)
 * - Rounded cartoon trees, occasional cherry blossom trees, campus lamps & pennant bunting
 * - Fluffy drifting sky clouds & celebratory campus milestone arches
 */
export class CampusWorld {
  public readonly root = new THREE.Group();
  private readonly segments: TrackSegment[] = [];
  private readonly clouds: THREE.Group[] = [];
  private readonly segmentLength = 24;
  private readonly segmentCount = 7;

  // Shared lightweight materials for smooth 60fps on mobile
  private readonly materials: Record<string, THREE.Material>;

  constructor() {
    this.materials = {
      road: new THREE.MeshStandardMaterial({ color: 0xe6edf4, roughness: 0.82 }),
      roadEdge: new THREE.MeshStandardMaterial({ color: 0x3da8f5, roughness: 0.6 }),
      laneDash: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }),
      sidewalk: new THREE.MeshStandardMaterial({ color: 0xf7efe0, roughness: 0.85 }),
      curb: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65 }),
      grass: new THREE.MeshStandardMaterial({ color: 0x5cc967, roughness: 0.9 }),
      grassStripe: new THREE.MeshStandardMaterial({ color: 0x50bc5c, roughness: 0.9 }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x9c6644, roughness: 0.85 }),
      leaf1: new THREE.MeshStandardMaterial({ color: 0x3ec758, roughness: 0.72 }),
      leaf2: new THREE.MeshStandardMaterial({ color: 0x62d96b, roughness: 0.72 }),
      blossom: new THREE.MeshStandardMaterial({ color: 0xffa6c9, roughness: 0.7 }),
      lampPole: new THREE.MeshStandardMaterial({ color: 0x3b6e8c, roughness: 0.45, metalness: 0.3 }),
      lampGlow: new THREE.MeshStandardMaterial({
        color: 0xfff8d6,
        emissive: 0xffe484,
        emissiveIntensity: 0.65,
      }),
      windowGlass: new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.18,
        roughness: 0.15,
        metalness: 0.2,
      }),
      roofBlue: new THREE.MeshStandardMaterial({ color: 0x2a85e2, roughness: 0.55 }),
      roofCoral: new THREE.MeshStandardMaterial({ color: 0xf06543, roughness: 0.55 }),
      roofMint: new THREE.MeshStandardMaterial({ color: 0x22b8cf, roughness: 0.55 }),
      wallCream: new THREE.MeshStandardMaterial({ color: 0xfff8eb, roughness: 0.78 }),
      wallSky: new THREE.MeshStandardMaterial({ color: 0xe3f2fd, roughness: 0.78 }),
      wallWarm: new THREE.MeshStandardMaterial({ color: 0xffedd5, roughness: 0.78 }),
      flagYellow: new THREE.MeshStandardMaterial({ color: 0xffca28, roughness: 0.5 }),
      flagBlue: new THREE.MeshStandardMaterial({ color: 0x29b6f6, roughness: 0.5 }),
      flagCoral: new THREE.MeshStandardMaterial({ color: 0xff7043, roughness: 0.5 }),
      cloud: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }),
    };

    this.buildSkyDome();
    this.buildClouds();
    this.buildSegments();
  }

  private buildSkyDome(): void {
    // Crisp sunlit gradient dome via canvas texture
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#2a93f5');
    grad.addColorStop(0.45, '#6ec6ff');
    grad.addColorStop(0.78, '#c9eeff');
    grad.addColorStop(1.0, '#eef9ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 256);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(170, 24, 16),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false })
    );
    this.root.add(sky);
  }

  private buildClouds(): void {
    const positions: [number, number, number, number][] = [
      [-28, 22, -45, 1.3],
      [26, 26, -70, 1.5],
      [-14, 30, -98, 1.8],
      [35, 19, -28, 1.1],
      [-38, 24, -15, 1.2],
      [8, 28, -115, 1.7],
    ];

    for (const [x, y, z, scale] of positions) {
      const c = new THREE.Group();
      const puffs: [number, number, number, number][] = [
        [0, 0, 0, 2.4],
        [-2.0, -0.35, 0.2, 1.75],
        [2.0, -0.3, -0.1, 1.85],
        [0.6, 0.9, 0.1, 1.6],
      ];
      for (const [px, py, pz, r] of puffs) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), this.materials.cloud);
        m.position.set(px, py, pz);
        c.add(m);
      }
      c.position.set(x, y, z);
      c.scale.set(scale, scale * 0.68, scale * 0.72);
      this.clouds.push(c);
      this.root.add(c);
    }
  }

  private buildSegments(): void {
    for (let i = 0; i < this.segmentCount; i++) {
      const z = 12 - i * this.segmentLength;
      const segGroup = this.createSegmentMesh(i);
      segGroup.position.z = z;
      this.root.add(segGroup);
      this.segments.push({ group: segGroup, z });
    }
  }

  private createSegmentMesh(variant: number): THREE.Group {
    const g = new THREE.Group();
    const L = this.segmentLength;
    const roadW = LANE_WIDTH * 3 + 1.4; // 9.2 units total road width

    // Wide campus grass meadow
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(110, L), this.materials.grass);
    grass.rotation.x = -Math.PI / 2;
    grass.position.y = -0.04;
    grass.receiveShadow = true;
    g.add(grass);

    // Subtle alternating lawn stripes for rich motion cue
    const lawnStripe = new THREE.Mesh(new THREE.PlaneGeometry(110, L * 0.48), this.materials.grassStripe);
    lawnStripe.rotation.x = -Math.PI / 2;
    lawnStripe.position.set(0, -0.032, 0);
    lawnStripe.receiveShadow = true;
    g.add(lawnStripe);

    // Main campus avenue road surface
    const road = new THREE.Mesh(new THREE.PlaneGeometry(roadW, L), this.materials.road);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0;
    road.receiveShadow = true;
    g.add(road);

    // Bright sky-blue sporty track edge stripes
    for (const side of [-1, 1] as const) {
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.36, L), this.materials.roadEdge);
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(side * (roadW * 0.5 - 0.18), 0.008, 0);
      edge.receiveShadow = true;
      g.add(edge);

      // Raised campus sidewalk
      const walk = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.16, L), this.materials.sidewalk);
      walk.position.set(side * (roadW * 0.5 + 1.4), 0.06, 0);
      walk.receiveShadow = true;
      g.add(walk);

      // Sunny yellow-orange curb accent
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, L), this.materials.curb);
      curb.position.set(side * (roadW * 0.5 + 0.08), 0.08, 0);
      curb.receiveShadow = true;
      g.add(curb);
    }

    // Crisp white dashed lane dividers (between left/mid and mid/right lanes)
    const dashGeo = new THREE.PlaneGeometry(0.16, 2.3);
    for (const lx of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
      for (let dz = -L * 0.5 + 2.5; dz < L * 0.5; dz += 4.8) {
        const dash = new THREE.Mesh(dashGeo, this.materials.laneDash);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(lx, 0.01, dz);
        g.add(dash);
      }
    }

    // Campus trees + lampposts on both sidewalks
    for (const side of [-1, 1] as const) {
      const isBlossom = (variant + (side > 0 ? 1 : 0)) % 3 === 0;
      const tree1 = this.createCartoonTree(isBlossom);
      tree1.position.set(side * 6.8, 0.1, -6);
      g.add(tree1);

      const tree2 = this.createCartoonTree(!isBlossom && variant % 2 === 1);
      tree2.position.set(side * 6.9, 0.1, 6.5);
      tree2.scale.setScalar(0.88);
      g.add(tree2);

      const lamp = this.createCampusLamp(side);
      lamp.position.set(side * 5.2, 0.14, 0);
      g.add(lamp);
    }

    // Colorful campus buildings lining left & right lawns
    const leftBuilding = this.createCampusBuilding(variant % 4);
    leftBuilding.position.set(-14.5, 0, (variant % 2 === 0 ? -1 : 1) * 1.5);
    leftBuilding.rotation.y = Math.PI / 2;
    g.add(leftBuilding);

    const rightBuilding = this.createCampusBuilding((variant + 2) % 4);
    rightBuilding.position.set(14.5, 0, (variant % 2 === 0 ? 1 : -1) * 1.5);
    rightBuilding.rotation.y = -Math.PI / 2;
    g.add(rightBuilding);

    // Every 4th segment features a festive overhead campus archway!
    if (variant % 4 === 2) {
      const arch = this.createCampusArchway();
      arch.position.set(0, 0, -2);
      g.add(arch);
    }

    return g;
  }

  private createCartoonTree(blossom: boolean): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 2.2, 8), this.materials.trunk);
    trunk.position.y = 1.1;
    trunk.castShadow = true;
    g.add(trunk);

    const foliageMat = blossom ? this.materials.blossom : this.materials.leaf1;
    const altMat = blossom ? this.materials.blossom : this.materials.leaf2;

    const c1 = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 10), foliageMat);
    c1.position.set(0, 2.7, 0);
    c1.castShadow = true;
    g.add(c1);

    const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.88, 10, 8), altMat);
    c2.position.set(0.68, 2.35, 0.35);
    c2.castShadow = true;
    g.add(c2);

    const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.82, 10, 8), altMat);
    c3.position.set(-0.62, 2.45, -0.3);
    c3.castShadow = true;
    g.add(c3);

    return g;
  }

  private createCampusLamp(side: -1 | 1): THREE.Group {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 4.4, 8), this.materials.lampPole);
    pole.position.y = 2.2;
    pole.castShadow = true;
    g.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.08), this.materials.lampPole);
    arm.position.set(-side * 0.42, 4.3, 0);
    g.add(arm);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), this.materials.lampGlow);
    bulb.position.set(-side * 0.85, 4.18, 0);
    g.add(bulb);

    // Cute colorful campus banner hanging from pole
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 1.05, 0.04),
      side < 0 ? this.materials.flagYellow : this.materials.flagBlue
    );
    banner.position.set(-side * 0.36, 3.1, 0);
    g.add(banner);

    return g;
  }

  private createCampusBuilding(kind: number): THREE.Group {
    const g = new THREE.Group();

    const walls = [this.materials.wallCream, this.materials.wallSky, this.materials.wallWarm, this.materials.wallCream];
    const roofs = [this.materials.roofCoral, this.materials.roofBlue, this.materials.roofMint, this.materials.roofBlue];

    const width = kind === 2 ? 12 : 9.5;
    const height = kind === 3 ? 9.5 : 6.8 + (kind % 2) * 1.6;
    const depth = 7.4;

    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), walls[kind]);
    body.position.y = height * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Roof
    if (kind === 1) {
      // Domed library / science hall
      const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.6, depth + 0.5), roofs[kind]);
      roof.position.y = height + 0.3;
      g.add(roof);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        roofs[kind]
      );
      dome.position.y = height + 0.55;
      g.add(dome);
    } else if (kind === 3) {
      // Campus clocktower
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3.2, 4), roofs[kind]);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = height + 1.6;
      g.add(roof);
      // Clock face
      const clock = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.05, 0.14, 18),
        this.materials.laneDash
      );
      clock.rotation.x = Math.PI / 2;
      clock.position.set(0, height - 1.5, depth * 0.5 + 0.08);
      g.add(clock);
    } else {
      // Classic pitched campus academic building roof
      const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 0.9, depth + 0.6), roofs[kind]);
      roof.position.y = height + 0.45;
      g.add(roof);
    }

    // Crisp sunny windows on facade facing the track (+Z in building local coords)
    const cols = kind === 2 ? 4 : 3;
    const rows = height > 8 ? 3 : 2;
    const winGeo = new THREE.PlaneGeometry(1.25, 1.35);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const wx = ((c - (cols - 1) / 2) * (width - 2.2)) / Math.max(1, cols - 1);
        const wy = 2.1 + r * 2.3;
        if (wy + 0.8 > height) continue;
        const win = new THREE.Mesh(winGeo, this.materials.windowGlass);
        win.position.set(wx, wy, depth * 0.5 + 0.04);
        g.add(win);
      }
    }

    // Entrance canopy awning
    const awning = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.35, 1.4), roofs[kind]);
    awning.position.set(0, 2.5, depth * 0.5 + 0.65);
    g.add(awning);

    return g;
  }

  private createCampusArchway(): THREE.Group {
    const g = new THREE.Group();
    const span = LANE_WIDTH * 3 + 2.4;

    for (const side of [-1, 1] as const) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.34, 6.2, 10),
        this.materials.roofBlue
      );
      pillar.position.set(side * (span * 0.5), 3.1, 0);
      pillar.castShadow = true;
      g.add(pillar);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), this.materials.flagYellow);
      cap.position.set(side * (span * 0.5), 6.3, 0);
      g.add(cap);
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.85, 0.55), this.materials.roofBlue);
    beam.position.set(0, 5.95, 0);
    beam.castShadow = true;
    g.add(beam);

    // Colorful sports-day pennant triangles hanging under the beam
    const flags = [this.materials.flagYellow, this.materials.flagCoral, this.materials.flagBlue];
    const triGeo = new THREE.ConeGeometry(0.32, 0.62, 3);
    for (let i = -4; i <= 4; i++) {
      const flag = new THREE.Mesh(triGeo, flags[Math.abs(i) % flags.length]);
      flag.rotation.x = Math.PI;
      flag.position.set(i * 1.02, 5.2, 0);
      g.add(flag);
    }

    return g;
  }

  public update(dt: number, speed: number): void {
    const totalLength = this.segmentLength * this.segmentCount;
    for (const seg of this.segments) {
      seg.z += speed * dt;
      if (seg.z > this.segmentLength) {
        seg.z -= totalLength;
      }
      seg.group.position.z = seg.z;
    }

    // Gentle cloud drift
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.position.x += dt * (0.45 + (i % 3) * 0.18);
      if (c.position.x > 65) c.position.x = -65;
    }
  }

  public reset(): void {
    for (let i = 0; i < this.segments.length; i++) {
      const z = 12 - i * this.segmentLength;
      this.segments[i].z = z;
      this.segments[i].group.position.z = z;
    }
  }
}
