<div align="center">

<img src="docs/logo.svg" alt="FaceOff Logo" width="96" height="96" />

# FaceOff

Browser-based 3D tactical arena shooter built with Three.js — featuring 1v1, 3v3, 5v5 Beta, and Zombie Co-op modes across 5 maps.

[![Version: V10.2](https://img.shields.io/badge/Version-V10.2-informational.svg?style=flat-square)](changelog.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](license)
[![Engine: Three.js](https://img.shields.io/badge/Engine-Three.js-black.svg?style=flat-square)](https://threejs.org)
[![UI: EN / 中文](https://img.shields.io/badge/UI-EN%20%2F%20%E4%B8%AD%E6%96%87-success.svg?style=flat-square)](#features)
[![Maps: 5 Arenas](https://img.shields.io/badge/Maps-5%20Arenas-orange.svg?style=flat-square)](#maps)
[![Ecosystem: Big Brain Arcade](https://img.shields.io/badge/Ecosystem-Big%20Brain%20Arcade-ff5d3b.svg?style=flat-square)](https://bbarcade.fun/faceoff/)

[简体中文](readme.zh-cn.md) · [Play Online](https://bigbraindevbros.github.io/FaceOff/) · [Controls](#controls-and-tools) · [Development](#development) · [MIT License](license)

[Big Brain Arcade](https://bbarcade.fun/) · [Play On Big Brain Arcade](https://bbarcade.fun/faceoff/) · [AMFI World](https://amfi-disable.github.io/)

</div>

---

## Preview

| Main Menu | Arena Combat |
| :---: | :---: |
| ![Main Menu](docs/screen-menu.png) | ![Arena Combat](docs/screen-arena.png) |

---

## FaceOff Next (Preview)

A 1v1 rebuild in readable source lives in [`next/`](next/readme.md) and can be [played online](https://bigbraindevbros.github.io/FaceOff/next/). Its gameplay is inspired by CS2; it is unofficial, not affiliated with Valve, uses none of its assets or code, and nothing was reverse engineered.

---

## Big Brain Arcade

FaceOff is part of the [Big Brain Arcade](https://bbarcade.fun/) web gaming ecosystem alongside **ZhapiVille** and **BladeShadow**.

You can play FaceOff directly inside [Big Brain Arcade](https://bbarcade.fun/faceoff/) with single sign-on across the platform, or standalone at [bigbraindevbros.github.io/FaceOff](https://bigbraindevbros.github.io/FaceOff/). Using the same account keeps your rank, career statistics, shells, weapon paints, knives, and zombie records synchronized across devices. Platform releases start from the unified `v1.0.0` baseline — see the [BBArcade Changelog](https://bbarcade.fun/changelog/?game=faceoff).

---

## Features

- **Game Modes**:
  - **1v1** (`Classic`, `Mirror`, `Escalation`)
  - **3v3** tactical squad skirmish
  - **5v5 Beta** large-scale team match
  - **Zombie Co-op** wave survival
- **Bilingual UI & Touch Support**: Instant English / Simplified Chinese (`EN` / `中文`) switching and mobile/tablet touch controls.
- **Command Hub & Palette**: Press `Ctrl+K` or `F10` to open the Command Palette for quick mode switching, map jumps, and match configuration.
- **Contracts & Economy**: Complete in-match contracts and refund purchases (`R`) between rounds.
- **Photo Textures**: Procedural and photo-backed surface textures for arenas and props.
- **Built-In Diagnostics**:
  - **Telemetry** (`F6`): Live match and weapon telemetry.
  - **Aim Lab** (`F7`): Built-in aim training and target practice.
  - **Perf Overlay** (`F8`): Frame-time and WebGL draw-call profiler.

> [!NOTE]
> **Bilibili Toy Dual-Release**: FaceOff is maintained as both an open-source web repository and a standalone Bilibili Toy release.

---

## Maps

- **COURTYARD** — Symmetric close-quarters courtyard with central cover.
- **WAREHOUSE** — Multi-lane industrial interior with catwalks and sightlines.
- **BUNKER** — Tight concrete corridors and choke points.
- **ROOFTOP** — Elevated skyline arena with vertical angles.
- **AIRFIELD** — Open tarmac with hangar cover and long-range lanes.

---

## Controls And Tools

| Key / Input | Action |
| --- | --- |
| `W A S D` / Touch | Move |
| `Mouse` / Touch | Aim and shoot |
| `R` | Reload / Refund in buy phase |
| `Ctrl+K` / `F10` | Open Command Palette |
| `F6` | Toggle Telemetry |
| `F7` | Toggle Aim Lab |
| `F8` | Toggle Performance Overlay |

---

## Development

Serve the repository locally with any static HTTP server:

```bash
python3 -m http.server 8080
```

Verify packaging and static regression checks:

```bash
python3 tools/pack.py verify --check-roundtrip
node tools/regression.mjs --static
```

---

## Star History

<a href="https://www.star-history.com/?type=date&repos=bigbraindevbros%2Ffaceoff">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&legend=top-left" />
    <img alt="FaceOff Star History Chart" src="https://api.star-history.com/chart?repos=bigbraindevbros%2Ffaceoff&type=date&legend=top-left" />
  </picture>
</a>

---

## License

Licensed under the [MIT License](license).
