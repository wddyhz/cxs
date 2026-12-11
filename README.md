# 小狮子校园冲刺 (Lion Campus Dash)

一款基于 **Three.js + TypeScript + Vite** 开发的 3D 校园跑酷网页小游戏，支持电脑键盘与移动端触屏滑动。

🔗 **在线试玩**：https://wddyhz.github.io/cxs/

## 操作方式

- **电脑端**：`←` / `→` 或 `A` / `D` 切换跑道，`↑` / `W` / `空格` 跳跃，`↓` / `S` 下蹲翻滚（空中按下快速落地），`P` / `Esc` 暂停
- **移动端**：左/右滑动切换跑道，上滑跳跃，下滑翻滚

## 本地开发

```bash
npm install
npm run dev
```

生产构建：

```bash
npm run build
```

## 技术栈

- [Three.js](https://threejs.org/) — 3D 场景渲染与骨骼动画
- [Vite](https://vite.dev/) + TypeScript — 构建与类型检查
- Web Audio API — 合成音效与背景节奏
- HTML5 Canvas — 局末战绩图生成
