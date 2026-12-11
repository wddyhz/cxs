import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
}

/**
 * Lightweight pooled 3D particle bursts for landing dust, chip sparkles, and shield shatter.
 */
export class ParticleSystem {
  public readonly root = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly geo = new THREE.OctahedronGeometry(0.14, 0);
  private readonly mats: Record<string, THREE.MeshBasicMaterial>;

  constructor() {
    this.mats = {
      dust: new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 }),
      gold: new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 1 }),
      cyan: new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 1 }),
      coral: new THREE.MeshBasicMaterial({ color: 0xff6b6b, transparent: true, opacity: 1 }),
    };
  }

  public burst(
    x: number,
    y: number,
    z: number,
    colorKey: 'dust' | 'gold' | 'cyan' | 'coral',
    count: number,
    spread = 4.5
  ): void {
    const mat = this.mats[colorKey];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geo, mat);
      m.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.35 + Math.random() * 0.85) * spread;
      const vy = 1.6 + Math.random() * (spread * 0.95);
      const maxLife = 0.28 + Math.random() * 0.28;
      const baseScale = 0.65 + Math.random() * 0.85;
      m.scale.setScalar(baseScale);

      this.root.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(angle) * speed, vy, Math.sin(angle) * speed),
        life: maxLife,
        maxLife,
        baseScale,
      });
    }
  }

  public update(dt: number, worldSpeed: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.root.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }

      p.vel.y -= 14 * dt;
      p.mesh.position.x += p.vel.x * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vel.y * dt);
      p.mesh.position.z += (p.vel.z + worldSpeed * 0.35) * dt;
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 5;

      const ratio = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.baseScale * ratio);
    }
  }

  public clear(): void {
    for (const p of this.particles) {
      this.root.remove(p.mesh);
    }
    this.particles.length = 0;
  }
}
