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

## Diagnostics, Issue Triage, And Changelog

- Use BBArcade's centralized `BB.diag` (`site-kit/bb-diag.js`, introduced by `AMFI-Disable`) when running on `bbarcade.fun`, and never log secrets or credentials.
- Route bug reports and feedback through structured GitHub issue labels (`game:faceoff`, `type:*`, `severity:*`, `priority:*`) with deduplication fingerprints.
- Record verified user-facing releases in `BBArcade/site-kit/changelog/changelog.json` under the unified `v1.0.0` baseline with chronological `blocks[]`, consolidated summaries, and color-coded GitHub usernames (e.g., `AMFI-Disable`, `LuffyXing55`).
- **Daily Release Limit**: Increment version numbers at most once per calendar day (`YYYY-MM-DD`), and only on days with deployed changes, consolidating all same-day changes into that day's release entry.
- **Continuous Changelogs & Attribution**: Update changelog history after every successful deploy even when the version is unchanged, attributing both the GitHub username and the development agent/app used (e.g., `Antigravity`, `Codex`, `Claude`, `Copilot`).
- **Shared Configuration**: Avoid hardcoding duplicated metadata, version strings, or UI tokens when shared configs or reusable helpers exist.
