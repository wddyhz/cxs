import './style.css';
import { getCampusRank } from './game/config';
import { ParkourEngine } from './game/engine';
import { generateScorecardDataUrl } from './game/scorecard';
import type { GamePhase, ModelLoadState, RunStats } from './game/types';

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element #${id}`);
  return el;
}

const canvas = $('game-canvas') as HTMLCanvasElement;
const hud = $('hud');
const hudScore = $('hud-score');
const hudChips = $('hud-chips');
const hudDist = $('hud-dist');
const btnSound = $('btn-sound');
const btnPause = $('btn-pause');
const puMagnet = $('pu-magnet');
const puMagnetFill = $('pu-magnet-fill');
const puShield = $('pu-shield');
const milestoneToast = $('milestone-toast');
const controlHint = $('control-hint');

const screenTitle = $('screen-title');
const titleBest = $('title-best');
const btnStart = $('btn-start') as HTMLButtonElement;
const btnTitleSound = $('btn-title-sound');

const screenPause = $('screen-pause');
const btnResume = $('btn-resume');
const btnPauseRestart = $('btn-pause-restart');
const btnPauseHome = $('btn-pause-home');

const screenGameover = $('screen-gameover');
const goBadge = $('go-badge');
const goNewBest = $('go-new-best');
const goScore = $('go-score');
const goDist = $('go-dist');
const goChips = $('go-chips');
const goBest = $('go-best');
const scorecardImg = $('scorecard-img') as HTMLImageElement;
const btnRestart = $('btn-restart');
const btnSaveCard = $('btn-save-card');
const btnGoHome = $('btn-go-home');

let toastTimer: number | null = null;
let hintTimer: number | null = null;
let latestScorecardUrl = '';
let hasShownHint = false;
let modelStatus: ModelLoadState['status'] = 'loading';

const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

function showToast(text: string): void {
  milestoneToast.textContent = text;
  milestoneToast.classList.remove('hidden');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    milestoneToast.classList.add('hidden');
  }, 2400);
}

function showControlHintOnce(): void {
  if (hasShownHint) return;
  hasShownHint = true;
  controlHint.textContent = isTouchDevice
    ? '👆 左/右滑变道 · 上滑跳跃 · 下滑翻滚'
    : '⌨️ ←/→ 变道 · ↑/空格 跳跃 · ↓ 翻滚（空中按↓快速落地）';
  controlHint.classList.remove('hidden');
  if (hintTimer !== null) window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => {
    controlHint.classList.add('hidden');
  }, 4500);
}

function updateSoundLabels(muted: boolean): void {
  btnSound.textContent = muted ? '🔇' : '🔊';
  btnTitleSound.textContent = muted ? '🔇 音效：关' : '🔊 音效：开';
}

function updateModelStateUI(state: ModelLoadState): void {
  modelStatus = state.status;
  if (state.status === 'loading') {
    btnStart.disabled = true;
    btnStart.textContent =
      state.progress > 0 ? `小狮子赶来中... ${state.progress}%` : '小狮子赶来中...';
  } else if (state.status === 'ready') {
    btnStart.disabled = false;
    btnStart.textContent = '开始冲刺';
  } else {
    btnStart.disabled = false;
    btnStart.textContent = '网络较慢，点此重试加载';
  }
}

function updatePhaseUI(phase: GamePhase): void {
  screenTitle.classList.toggle('hidden', phase !== 'title');
  screenPause.classList.toggle('hidden', phase !== 'paused');
  screenGameover.classList.toggle('hidden', phase !== 'gameover');
  hud.classList.toggle('hidden', phase !== 'playing' && phase !== 'paused');

  if (phase === 'title') {
    titleBest.textContent = engine.getBestScore().toLocaleString('zh-CN');
  } else if (phase === 'playing') {
    showControlHintOnce();
  }
}

function updateStatsUI(stats: RunStats): void {
  hudScore.textContent = stats.score.toLocaleString('zh-CN');
  hudChips.textContent = String(stats.chips);
  hudDist.textContent = `${stats.distance}m`;

  if (stats.magnetRemaining > 0) {
    puMagnet.classList.remove('hidden');
    const pct = Math.max(0, Math.min(100, (stats.magnetRemaining / stats.magnetMax) * 100));
    puMagnetFill.style.width = `${pct}%`;
  } else {
    puMagnet.classList.add('hidden');
  }

  puShield.classList.toggle('hidden', !stats.hasShield);
}

const engine = new ParkourEngine(canvas, {
  onPhaseChange: updatePhaseUI,
  onStatsUpdate: updateStatsUI,
  onMilestone: showToast,
  onModelState: updateModelStateUI,
  onGameOver: async (stats, snapshotDataUrl) => {
    const rank = getCampusRank(stats.score);
    goBadge.textContent = `🏅 ${rank.title}`;
    goBadge.style.background = `${rank.badgeColor}22`;
    goBadge.style.color = rank.badgeColor;
    goNewBest.classList.toggle('hidden', !stats.isNewBest);

    goScore.textContent = stats.score.toLocaleString('zh-CN');
    goDist.textContent = `${stats.distance}m`;
    goChips.textContent = String(stats.chips);
    goBest.textContent = stats.bestScore.toLocaleString('zh-CN');
    titleBest.textContent = stats.bestScore.toLocaleString('zh-CN');

    latestScorecardUrl = await generateScorecardDataUrl(stats, snapshotDataUrl);
    scorecardImg.src = latestScorecardUrl;
  },
});

// Initialize labels
titleBest.textContent = engine.getBestScore().toLocaleString('zh-CN');
updateSoundLabels(engine.audio.isMuted());

// Button bindings
btnStart.addEventListener('click', () => {
  if (modelStatus === 'error') {
    void engine.loadCharacterModel();
    return;
  }
  engine.startRun();
});
btnRestart.addEventListener('click', () => engine.startRun());
btnPause.addEventListener('click', () => engine.pause());
btnResume.addEventListener('click', () => engine.resume());
btnPauseRestart.addEventListener('click', () => engine.startRun());
btnPauseHome.addEventListener('click', () => engine.goToTitle());
btnGoHome.addEventListener('click', () => engine.goToTitle());

const onToggleSound = (): void => {
  const muted = engine.audio.toggleMute();
  updateSoundLabels(muted);
};
btnSound.addEventListener('click', onToggleSound);
btnTitleSound.addEventListener('click', onToggleSound);

btnSaveCard.addEventListener('click', () => {
  if (!latestScorecardUrl) return;
  const link = document.createElement('a');
  link.href = latestScorecardUrl;
  link.download = `lion-campus-run-${Date.now()}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
});
