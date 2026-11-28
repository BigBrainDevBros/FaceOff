#!/usr/bin/env bash
# Rebuild the packs from the pristine base game.js + round-2 patches + src/zombie.
# usage: tools/build-zombie.sh   (expects build/base/game.js = assets/game.js of main after round 1)
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -f build/base/game.js ]; then
  tmp=$(mktemp -d); mkdir -p "$tmp/assets"
  for f in $(git ls-tree --name-only origin/main assets/ | grep 'pack-'); do git show "origin/main:$f" > "$tmp/$f"; done
  python3 tools/pack.py unpack --assets-dir "$tmp/assets" --out "$tmp/out"
  mkdir -p build/base && cp "$tmp/out/assets/game.js" build/base/game.js && rm -rf "$tmp"
fi
node tools/apply-patches.js --base build/base/game.js --out build/unpacked/assets/game.js
rm -rf build/unpacked/assets/zombie
python3 tools/pack.py pack --src build/unpacked
node --check build/unpacked/assets/game.js
python3 tools/pack.py verify --check-roundtrip
# regenerate the round-2 section of docs/bundle-patches.md
python3 - <<'PY'
import subprocess,re
doc=open('docs/bundle-patches.md').read()
gen=subprocess.check_output(['node','tools/apply-patches.js','--doc']).decode()
size=subprocess.check_output(['bash','-c',"wc -c < build/base/game.js; wc -c < build/unpacked/assets/game.js"]).decode().split()
head="Patch count: %d. Size: %s -> %s bytes (+%d).\n\n" % (gen.count('\n### ')+1, size[0], size[1], int(size[1])-int(size[0]))
doc=re.sub(r'<!-- round2:begin -->.*<!-- round2:end -->', lambda m:'<!-- round2:begin -->\n'+head+gen+'<!-- round2:end -->', doc, flags=re.S)
open('docs/bundle-patches.md','w').write(doc)
PY
