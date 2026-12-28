#!/bin/bash
# matrix.sh <desktop|mobile> : theme × mode layout pass + screenshots into ~/Android/shots/<platform>
P=$1; O=${SHOTS_DIR:-$HOME/Android/shots}/$P; mkdir -p $O; rm -f $O/*.png; J=${OUT:-/tmp}/layout-$P.jsonl; : > $J
if [ "$P" = desktop ]; then export CDP_PORT=9334 CDP_MATCH="- full -"; else export CDP_PORT=9333; unset CDP_MATCH; fi
snap() { if [ "$P" = desktop ]; then node shot.mjs "$1"; else ${ADB:-$HOME/Android/Sdk/platform-tools/adb} exec-out screencap -p > "$1"; fi; }
for th in "" Minimal AnuPpuccin Things "Blue Topaz"; do for m in dark light; do
  n="${th:-default}-$m"; n=${n// /}
  timeout 300 node cdp.mjs @layout.js "const THEME = \"$th\", MODE = \"$m\";" | python3 -c "import json,sys;print(json.dumps(json.load(sys.stdin)))" >> $J
  for s in ${SHOTS:-talents skills gear sheet sheet2 npc dice}; do node cdp.mjs @show.js "const SHOW = \"$s\";" >/dev/null; sleep 0.5; snap $O/$n-$s.png; done
done; done
python3 - "$J" <<'PY'
import json,sys
for l in open(sys.argv[1]):
    r=json.loads(l)
    if 'error' in r: print(r); continue
    lc={}
    for x in r['lowContrast']: lc.setdefault(x['sel'],[]).append((x['ratio'],x['text'],x['where'].split(' / ')[-1]))
    print(f"{r['theme']:<11}{r['mode']:<6} applied={r['applied']:<11} overflow {len(r['overflow'])} lowContrast {len(r['lowContrast'])}", r['overflow'][:3])
    for k,v in lc.items(): print('    ',k,'×',len(v),'min',min(a for a,_,_ in v), v[0][1:])
PY
