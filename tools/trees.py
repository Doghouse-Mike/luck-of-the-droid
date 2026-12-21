import sys, os, re, json, glob
import xml.etree.ElementTree as ET
data, vault, out = sys.argv[1], sys.argv[2], sys.argv[3]
import unicodedata
def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii','ignore').decode().lower().replace(' talent', '')
    m = re.match(r'^(.*)\((improved|supreme)\)\s*$', s.strip())
    if m: s = m.group(2) + ' ' + m.group(1)
    return re.sub(r'[^a-z0-9]', '', s)
talents = {t.findtext('Key'): t.findtext('Name') for t in ET.parse(f'{data}/Talents.xml').getroot()}
T = lambda v: (v or '').strip().lower() == 'true'
ogg = {}
for f in glob.glob(f'{data}/Specializations/*.xml'):
    r = ET.parse(f).getroot()
    rows = r.find('TalentRows').findall('TalentRow')
    keys = [[k.text for k in row.find('Talents')] for row in rows]
    dirs = [[{d.tag: T(d.text) for d in dd} for dd in row.find('Directions')] for row in rows]
    ogg[norm(r.findtext('Name'))] = dict(key=r.findtext('Key'), name=r.findtext('Name'), keys=keys, dirs=dirs)
res = {}; report = []
for f in sorted(glob.glob(f'{vault}/Careers & Specializations/*.md')):
    name = os.path.basename(f)[:-3]
    text = open(f).read()
    rows = re.findall(r'^#### (\d+) XP\s*\n+(.*)$', text, re.M)
    cells = [[(m[0], m[1] or m[0]) for m in re.findall(r'\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]', line)][:4] for _, line in rows]
    o = ogg.get(norm(name))
    if not o:
        report.append(f'NO OGG: {name}'); continue
    if len(o['keys']) != 5 or any(len(k) != 4 for k in o['keys']):
        report.append(f'BAD SHAPE: {name}'); continue
    mism = []
    for r_ in range(5):
        for c in range(4):
            on = talents.get(o['keys'][r_][c], o['keys'][r_][c])
            tgt, lab = cells[r_][c]
            if norm(on) not in (norm(tgt), norm(lab)):
                mism.append(f'r{r_+1}c{c+1}: vault "{lab}" vs ogg "{on}"')
    d = o['dirs']
    down = [''.join('1' if (d[r_][c].get('Down') or d[r_+1][c].get('Up')) else '0' for c in range(4)) for r_ in range(4)]
    right = [''.join('1' if (d[r_][c].get('Right') or d[r_][c+1].get('Left')) else '0' for c in range(3)) for r_ in range(5)]
    disagree = sum(d[r_][c].get('Down', False) != d[r_+1][c].get('Up', False) for r_ in range(4) for c in range(4)) + \
               sum(d[r_][c].get('Right', False) != d[r_][c+1].get('Left', False) for r_ in range(5) for c in range(3))
    res[name] = dict(key=o['key'], down=down, right=right, mismatches=mism, disagree=disagree)
    if mism or disagree: report.append(f'{name}: {len(mism)} cell mismatches, {disagree} direction disagreements; ' + '; '.join(mism[:3]))
json.dump(res, open(out, 'w'), indent=1)
print(len(res), 'matched'); print('\n'.join(report))
