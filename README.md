# 🦁 小狮子校园冲刺（Lion Campus Dash）

基于 **Three.js + TypeScript + Vite** 构建的 3D 追尾三道跑酷网页游戏，专为手机竖屏与电脑横屏双端自适应设计，零后端、零成本部署。

## 核心特性
- **明亮卡通校园赛道**：晴朗渐变天空、循环卡通校园建筑群、樱花/绿荫树、节日拱门与 3 条清晰跑道。
- **盲盒小狮子 + 一键替换 `.glb`**：内置还原 3D 盲盒风的占位小狮子与无骨骼弹性动画；支持主页直接试穿本地 `.glb`，放入 `public/models/lion.glb` 即可自动永久替换（详见 [docs/3d-model-guide.md](docs/3d-model-guide.md)）。
- **丝滑双端操控**：
  - 电脑：方向键 / `WASD` / 空格跳跃（空中按 `↓`/`S` 快速落地翻滚）、`P`/`Esc` 暂停
  - 手机：左/右滑变道、上滑跳跃、下滑翻滚，禁用下拉回弹适配微信/手机浏览器
- **经典障碍与道具**：跨栏（跳）、高悬横幅门架（滚）、校园巴士（变道，高距离解锁迎面特快校巴）、器材箱组合；能量芯收集 + 磁铁 & 护盾道具。
- **局末可分享战绩卡**：Canvas 高清生成包含 3D 冲刺瞬间、校园称号和得分的战绩图，支持一键下载或手机长按转发。

## 本地运行
```bash
npm install
npm run dev
```

打包生产版本：
```bash
npm run build
```

## 0 元免费部署（GitHub Pages + EdgeOne Pages）

### 方式 1：GitHub Pages（自动部署已内置）
1. 在 GitHub 新建一个仓库，把本项目推送到 `main` 分支。
2. 进入仓库 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
3. 每次推送到 `main`，`.github/workflows/deploy-pages.yml` 会自动构建并发布。

### 方式 2：Tencent Cloud EdgeOne Pages（推荐给国内朋友访问）
1. 登录 [EdgeOne Pages](https://edgeone.ai/)（免费版即可，支持 40 个项目、无限静态流量）。
2. 点击 **创建项目 → 导入 GitHub 仓库**，选择本仓库。
3. 构建命令填 `npm run build`，输出目录填 `dist`，点击部署即可获得国内直连更稳的分享链接。
