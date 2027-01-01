<div align="center">

<img src="docs/logo.svg" alt="FaceOff Logo" width="96" height="96" />

# FaceOff

基于 Three.js 构建的浏览器 3D 战术竞技射击游戏，支持 1v1、3v3、5v5 Beta 与僵尸合作模式，包含 5 张地图。

[![Version](https://img.shields.io/badge/Version-V10.3-blue.svg?style=flat-square)](changelog.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](license)
[![Engine: Three.js](https://img.shields.io/badge/Engine-Three.js-black.svg?style=flat-square)](https://threejs.org)
[![UI: EN / 中文](https://img.shields.io/badge/UI-EN%20%2F%20%E4%B8%AD%E6%96%87-success.svg?style=flat-square)](#核心特性)
[![Maps: 5 Arenas](https://img.shields.io/badge/Maps-5%20Arenas-orange.svg?style=flat-square)](#地图列表)
[![Ecosystem: Big Brain Arcade](https://img.shields.io/badge/Ecosystem-Big%20Brain%20Arcade-ff5d3b.svg?style=flat-square)](https://bbarcade.fun/faceoff/)

[English](readme.md) · [在线游玩](https://bigbraindevbros.github.io/FaceOff/) · [操作与工具](#操作与工具) · [本地开发](#本地开发) · [MIT 许可](license)

[Big Brain Arcade](https://bbarcade.fun/) · [在 Big Brain Arcade 游玩](https://bbarcade.fun/faceoff/) · [AMFI World](https://amfi-disable.github.io/)

</div>

---

## 画面预览

| 主菜单 | 竞技场实战 |
| :---: | :---: |
| ![主菜单](docs/screen-menu.png) | ![竞技场实战](docs/screen-arena.png) |

---

## 新版 FaceOff Next（试玩）

用可读源码重写的 1v1 版本在 [`next/`](next/readme.zh-cn.md)，可以[在线试玩](https://bigbraindevbros.github.io/FaceOff/next/)。玩法灵感来自 CS2，非官方作品，与 Valve 无关；未使用其素材或代码，也未进行逆向，数值参考公开资料。

---

## Big Brain Arcade 生态

FaceOff 是 [Big Brain Arcade](https://bbarcade.fun/) 网页游戏生态的一部分，与 **ZhapiVille**、**BladeShadow** 和 **ChangMing** 共同隶属于同一平台。

玩家既可以在 [Big Brain Arcade](https://bbarcade.fun/faceoff/) 内使用平台统一登录游玩，也可以通过 [bigbraindevbros.github.io/FaceOff](https://bigbraindevbros.github.io/FaceOff/) 独立游玩。同一个账号会在各端之间同步段位、生涯战绩、弹壳、武器涂装、刀具和僵尸模式纪录。平台版本从统一的 `v1.0.0` 基线开始，详见 [BBArcade 更新日志](https://bbarcade.fun/changelog/?game=faceoff)。

---

## 核心特性

- **多种对战模式**：
  - **1v1**（经典 `Classic`、镜像 `Mirror`、升级 `Escalation`）
  - **3v3** 战术小队对抗
  - **5v5 Beta** 大规模团队对战
  - **僵尸合作（Zombie Co-op）** 波次生存模式
- **双语界面与触控支持**：支持英文 / 简体中文（`EN` / `中文`）实时切换，并内置移动端/平板触控操作。
- **指令中心与命令面板**：按 `Ctrl+K` 或 `F10` 打开命令面板，快速切换模式、跳转地图或调整对局配置。
- **合约任务与经济系统**：支持局内合约任务，购买阶段按 `R` 可退款重选装备。
- **实景贴图（Photo Textures）**：为竞技场与掩体提供程序化与实景材质支持。
- **内置诊断工具**：
  - **遥测面板**（`F6`）：实时对局与武器数据遥测。
  - **练枪房（Aim Lab）**（`F7`）：内置瞄准训练与靶场模式。
  - **性能浮层**（`F8`）：帧耗时与 WebGL 绘制调用分析。

> [!NOTE]
> **Bilibili 独立游戏同步发布**：FaceOff 同时作为开源 Web 仓库与 Bilibili 独立玩具版本进行双端维护。

---

## 地图列表

- **COURTYARD** — 对称近距离庭院，中央设有掩体。
- **WAREHOUSE** — 多通道工业仓库，包含高台与长枪线。
- **BUNKER** — 紧凑混凝土走廊与关键卡点。
- **ROOFTOP** — 高空天台竞技场，强调高低差交火。
- **AIRFIELD** — 开阔机场跑道，结合机库掩体与远距离交火线。

---

## 操作与工具

| 按键 / 输入 | 功能 |
| --- | --- |
| `W A S D` / 触控 | 移动 |
| `鼠标` / 触控 | 瞄准与射击 |
| `R` | 换弹 / 购买阶段退款 |
| `Ctrl+K` / `F10` | 打开命令面板 |
| `F6` | 开关遥测面板 |
| `F7` | 开关练枪房（Aim Lab） |
| `F8` | 开关性能浮层 |

---

## 本地开发

使用任意静态 HTTP 服务器即可在本地运行：

```bash
python3 -m http.server 8080
```

运行打包校验与静态回归测试：

```bash
python3 tools/pack.py verify --check-roundtrip
node tools/regression.mjs --static
```

---

## 星标历史

<a href="https://www.star-history.com/?type=date&repos=bigbraindevbros%2Ffaceoff">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&legend=top-left" />
    <img alt="FaceOff Star History Chart" src="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&legend=top-left" />
  </picture>
</a>

---

## 许可

本项目采用 [MIT 许可证](license)。
