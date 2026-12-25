# Agent Guidelines For FaceOff

Follow the canonical organization rules in `BigBrainDevBros/.github` (`template.md` and `check.md`).

## Core Invariants

- **Deterministic Asset Packs**: Keep packed bundles and `boot.js` synchronized via `tools/pack.py`; always verify round-trip integrity after editing `assets/`, `js/`, or `src/`.
- **Zero-Telemetry Static Delivery**: Keep `index.html` playable directly from static hosting (`python3 -m http.server`) with EN/ZH UI parity.
- **Commit And Naming Rules**: Use `type: word1 word2 word3` commits, lowercase paths (`CNAME`, `AGENTS.md`, `.github/CODEOWNERS` exempt), Title Case headings, and zero emojis.

## Local Verification Commands

```bash
python3 tools/pack.py verify --check-roundtrip
node tools/regression.mjs --static
node tools/smoke-test.mjs
```
