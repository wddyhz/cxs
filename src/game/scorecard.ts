import { getCampusRank } from './config';
import type { RunStats } from './types';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Generates a bright cartoon-campus PNG scorecard ready for saving or long-press sharing in WeChat.
 */
export async function generateScorecardDataUrl(
  stats: RunStats,
  snapshotDataUrl: string | null
): Promise<string> {
  const W = 750;
  const H = 960;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const rank = getCampusRank(stats.score);

  // 1. Sunny campus sky gradient background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2ea4ff');
  bg.addColorStop(0.52, '#7fd4ff');
  bg.addColorStop(1, '#fff8e7');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Playful decorative clouds / sunbeams
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.arc(655, 95, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(105, 130, 56, 0, Math.PI * 2);
  ctx.arc(155, 125, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Main white tactile card
  ctx.save();
  ctx.shadowColor = 'rgba(14, 74, 132, 0.18)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, 42, 54, W - 84, H - 108, 36);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  // Top header strip
  ctx.save();
  drawRoundedRect(ctx, 42, 54, W - 84, 122, 36);
  ctx.clip();
  const headerGrad = ctx.createLinearGradient(42, 54, W - 42, 176);
  headerGrad.addColorStop(0, '#1692ef');
  headerGrad.addColorStop(1, '#38bdf8');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(42, 54, W - 84, 122);
  ctx.restore();

  // Title text in header
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('小狮子校园冲刺', 78, 114);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText('SUNNY CAMPUS 3D RUN · 战绩纪念卡', 80, 150);

  // Mascot portrait medallion in top-right of header
  const portraitImg = await loadImage('./lion-portrait.png');
  if (portraitImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(W - 118, 118, 52, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffcf29';
    ctx.stroke();
    ctx.clip();
    ctx.drawImage(portraitImg, W - 166, 70, 96, 96);
    ctx.restore();
  }

  // 3. Snapshot frame (live 3D finish frame)
  const snapX = 76;
  const snapY = 204;
  const snapW = W - 152;
  const snapH = 290;

  ctx.save();
  drawRoundedRect(ctx, snapX, snapY, snapW, snapH, 24);
  ctx.clip();

  const snapImg = snapshotDataUrl ? await loadImage(snapshotDataUrl) : null;
  if (snapImg) {
    // Center-crop cover draw
    const imgRatio = snapImg.width / Math.max(1, snapImg.height);
    const boxRatio = snapW / snapH;
    let sx = 0;
    let sy = 0;
    let sw = snapImg.width;
    let sh = snapImg.height;
    if (imgRatio > boxRatio) {
      sw = snapImg.height * boxRatio;
      sx = (snapImg.width - sw) / 2;
    } else {
      sh = snapImg.width / boxRatio;
      sy = (snapImg.height - sh) / 2;
    }
    ctx.drawImage(snapImg, sx, sy, sw, sh, snapX, snapY, snapW, snapH);
  } else {
    ctx.fillStyle = '#d7f0ff';
    ctx.fillRect(snapX, snapY, snapW, snapH);
  }

  // Bottom scrim inside snapshot for badge legibility
  const scrim = ctx.createLinearGradient(0, snapY + snapH - 96, 0, snapY + snapH);
  scrim.addColorStop(0, 'rgba(15, 23, 42, 0)');
  scrim.addColorStop(1, 'rgba(15, 23, 42, 0.56)');
  ctx.fillStyle = scrim;
  ctx.fillRect(snapX, snapY + snapH - 96, snapW, 96);
  ctx.restore();

  // Crisp border around snapshot
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#e2f2ff';
  drawRoundedRect(ctx, snapX, snapY, snapW, snapH, 24);
  ctx.stroke();

  // Rank badge pill inside snapshot bottom-left
  ctx.save();
  drawRoundedRect(ctx, snapX + 20, snapY + snapH - 64, 240, 46, 23);
  ctx.fillStyle = rank.badgeColor;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`🏅 ${rank.title}`, snapX + 140, snapY + snapH - 33);
  ctx.restore();

  // NEW BEST stamp if achieved
  if (stats.isNewBest) {
    ctx.save();
    ctx.translate(snapX + snapW - 92, snapY + 52);
    ctx.rotate(0.14);
    drawRoundedRect(ctx, -84, -26, 168, 52, 16);
    ctx.fillStyle = '#ff9f1c';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎉 新纪录!', 0, 8);
    ctx.restore();
  }

  // 4. Giant Hero Score
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '700 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText('本局最终得分', W / 2, 546);

  ctx.fillStyle = '#f97316';
  ctx.font = '900 88px "DIN Alternate", "Segoe UI", system-ui, sans-serif';
  ctx.fillText(stats.score.toLocaleString('zh-CN'), W / 2, 636);

  ctx.fillStyle = '#475569';
  ctx.font = '600 23px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText(rank.subtitle, W / 2, 678);

  // 5. Three clean stat pills
  const cards = [
    { label: '奔跑距离', value: `${stats.distance}m`, color: '#0284c7' },
    { label: '收集能量芯', value: `⚡ ${stats.chips}`, color: '#d97706' },
    { label: '历史最高', value: stats.bestScore.toLocaleString('zh-CN'), color: '#059669' },
  ];

  const cardW = 186;
  const cardH = 112;
  const gap = 20;
  const startX = (W - (cardW * 3 + gap * 2)) / 2;
  const cardY = 716;

  cards.forEach((item, idx) => {
    const cx = startX + idx * (cardW + gap);
    drawRoundedRect(ctx, cx, cardY, cardW, cardH, 20);
    ctx.fillStyle = '#f4f9ff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#dbeafe';
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(item.label, cx + cardW / 2, cardY + 38);

    ctx.fillStyle = item.color;
    ctx.font = '800 32px "DIN Alternate", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(item.value, cx + cardW / 2, cardY + 84);
  });

  // 6. Footer stamp
  const now = new Date();
  const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${dateStr}  ·  来挑战我的校园冲刺纪录吧！`, W / 2, 875);

  return canvas.toDataURL('image/png');
}
