export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type LaneIndex = 0 | 1 | 2;

export type InputAction = 'left' | 'right' | 'jump' | 'roll';

export type ObstacleKind = 'hurdle' | 'banner' | 'shuttle' | 'crates';

export type PowerupKind = 'magnet' | 'shield';

export interface ModelLoadState {
  status: 'loading' | 'ready' | 'error';
  progress: number; // 0..100
}

export interface RunStats {
  score: number;
  distance: number;
  chips: number;
  bestScore: number;
  isNewBest: boolean;
  speedRatio: number;
  magnetRemaining: number;
  magnetMax: number;
  hasShield: boolean;
}

export interface GameCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onStatsUpdate: (stats: RunStats) => void;
  onMilestone: (text: string) => void;
  onGameOver: (stats: RunStats, snapshotDataUrl: string | null) => void;
  onModelState: (state: ModelLoadState) => void;
}
