import json,sys
r=json.load(open(sys.argv[1]))
print(r['platform'],r['width'],r['theme'],'dark' if r['dark'] else 'light')
for c in r['checks']:
    if not c['ok'] or len(sys.argv)>2: print('PASS' if c['ok'] else 'FAIL', c['name'], c.get('info',''))
print(f"{sum(c['ok'] for c in r['checks'])}/{len(r['checks'])} checks pass; errors {len(r['errors'])}; overflow {len(r['overflow'])}")
for e in r['errors'][:6]: print('  ERR',e[:300])
for o in r['overflow'][:12]: print('  OVF',o)
