# MaiTouch DX

基于 Rust + WebAssembly 与 Canvas2D 的网页版 maimai DX 触控练习 PWA。

## 功能特性

- **Rust + WebAssembly 判定与计分引擎**（`crates/maimai-engine`）：
  - 完整解析 `maidata.txt`（simai 语法）：Tap、EACH、伪双押、Hold、Break、EX、Touch、TouchHold、烟花、全 Slide 轨形（`- ^ < > v V p q pp qq s z w`）、连滑、同头多滑、变速、水平与垂直镜像。
  - 按 maimai DX 计分规则计算：101.0000% 达成率（基础 100% + 绝赞 1% 7 档细分奖励）、101% 倒扣理论值、DX Score（3/2/1/0 与 ✦1~✦5 星级）、Classic 原始分、官方评级、灯标（`AP+/AP/FC+/FC`）与 FAST/LATE。
  - 支持 Hold / TouchHold 中途补按与 Slide 跳点容错。
- **官机风格选歌与练习体验**：
  - 6 大分类模式（曲风、23 级官方等级、21 代版本、评级、收藏、全曲）、官机排序、`DX ⇄ スタンダード` 切换、宴会場印章与 256 KB 分片试听。
  - 支持圆形屏 BGA 视频同步、A-B 区间循环、0.25x~1.50x 倍速、AutoPlay 看谱、Timing A/B 偏移校准与本地 `.zip` / `maidata.txt` 离线导入。
  - 多指触控（Pointer Events）与键盘（`E/D/C/X/Z/A/Q/W`、`1-8`）输入。
  - 完整 PWA 支持（`manifest.webmanifest` + Service Worker 离线缓存）。

## 本地开发与构建

```bash
npm install
npm run dev       # 本地开发（0.0.0.0:5173）
npm run build     # 前端构建（使用预编译 src/wasm/，无需安装 Rust）
npm run preview   # 预览生产构建（0.0.0.0:4173）
```

如需修改并重新编译 Rust WASM 核心（需安装 `rustup`、`wasm32-unknown-unknown` 与 `wasm-bindgen-cli 0.2.100`）：

```bash
npm run test:rust
npm run build:all
```

## EdgeOne Pages / Cloudflare Pages 部署

仓库已包含 Rust 源码（`crates/maimai-engine/`）与预编译 WASM（`src/wasm/`），静态托管平台只需 Node.js 即可完成构建：

- **构建命令**：`npm run build`
- **输出目录**：`dist`

### 编译时环境变量

所有变量均在构建阶段注入，详见 `.env.example`：

| 变量名 | 说明 |
| :--- | :--- |
| `VITE_MEDIA_BASE_URL` | 远端静态谱面/音视频根目录（无默认值；留空仅使用内置谱与本地导入） |
| `VITE_FOOTER_TEXT` | 自定义页脚文本（可选） |
| `VITE_ICP_TEXT` | ICP 备案号（可选） |
| `VITE_ICP_URL` | ICP 跳转链接（默认 `https://beian.miit.gov.cn/`） |
| `VITE_MPS_TEXT` | 公安联网备案号（可选） |
| `VITE_MPS_URL` | 公安备案跳转链接（默认 `https://beian.mps.gov.cn/`） |
| `VITE_FOOTER_HTML` | 完全自定义页脚 HTML（设置后覆盖上面 5 项页脚字段） |
| `VITE_UMAMI_SRC` | Umami 统计脚本地址（可选，与 `VITE_UMAMI_WEBSITE_ID` 配套） |
| `VITE_UMAMI_WEBSITE_ID` | Umami 站点 ID（可选，配置后自动注入并上报游玩/结算/导入事件） |

## 许可证

Copyright (C) MiaM1ku

本项目以 [GNU AGPL-3.0](LICENSE) 授权。使用、修改和分发时请保留原作者署名与来源；修改后分发，或架设为网络服务供他人使用时，须以同样的许可证公开完整源码。

以上只覆盖本仓库的代码。maimai / 舞萌 DX 的名称、乐曲、谱面与图像归各自权利人所有，不在授权范围内。
