export const LANE_WIDTH = 2.6;
export const LANE_POSITIONS = [-LANE_WIDTH, 0, LANE_WIDTH] as const;

export const GAME_CONFIG = {
  // Forward speed (world units per second)
  baseSpeed: 17.5,
  maxSpeed: 37,
  speedAcceleration: 0.28, // units/s^2 ramp

  // Player physics
  gravity: 46,
  jumpVelocity: 15.8,
  fastFallVelocity: -28,
  laneSwitchSpeed: 15,
  rollDuration: 0.62,

  // Player collision dimensions (AABB half-extents / height)
  playerRadiusX: 0.48,
  playerRadiusZ: 0.45,
  playerStandHeight: 1.55,
  playerRollHeight: 0.72,

  // Power-ups
  magnetDuration: 9.0,
  magnetRange: 10.5,
  invulnAfterShieldBreak: 1.35,

  // Scoring
  distanceScorePerMeter: 1.2,
  chipScoreValue: 25,

  // Spawning
  spawnZ: -95,
  despawnZ: 16,
  initialSafeZ: -32,

  // Model target height (world units) for both placeholder & imported .glb
  lionTargetHeight: 1.68,
} as const;

export const STORAGE_KEYS = {
  bestScore: 'lion_campus_dash_best_score_v1',
  bestDistance: 'lion_campus_dash_best_dist_v1',
  muted: 'lion_campus_dash_muted_v1',
} as const;

export interface CampusRank {
  minScore: number;
  title: string;
  subtitle: string;
  badgeColor: string;
}

export const CAMPUS_RANKS: CampusRank[] = [
  { minScore: 0, title: '开学热身狮', subtitle: '刚出宿舍门，先找找节奏！', badgeColor: '#38bdf8' },
  { minScore: 400, title: '操场慢跑生', subtitle: '步伐稳健，早操全勤预备！', badgeColor: '#22c55e' },
  { minScore: 1000, title: '早八极限王', subtitle: '上课铃响前最后一秒丝滑进教室！', badgeColor: '#f59e0b' },
  { minScore: 2200, title: '校园小旋风', subtitle: '护目镜起雾了都追不上你的残影！', badgeColor: '#f97316' },
  { minScore: 4000, title: '光速科创狮', subtitle: '全校纪录收割机，电路卫衣冒火花！', badgeColor: '#6366f1' },
  { minScore: 6500, title: '传奇校运会 MVP', subtitle: '操场已经装不下你的传说！', badgeColor: '#ec4899' },
];

export function getCampusRank(score: number): CampusRank {
  let chosen = CAMPUS_RANKS[0];
  for (const rank of CAMPUS_RANKS) {
    if (score >= rank.minScore) {
      chosen = rank;
    }
  }
  return chosen;
}
