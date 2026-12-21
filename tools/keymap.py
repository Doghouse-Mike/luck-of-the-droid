import sys, os, re, glob, json, unicodedata
import xml.etree.ElementTree as ET
data, vault, out = sys.argv[1], sys.argv[2], sys.argv[3]
def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii','ignore').decode().lower()
    s = re.sub(r'\s+talent$', '', s.strip())
    m = re.match(r'^(.*)\((improved|supreme)\)\s*$', s)
    if m: s = m.group(2) + ' ' + m.group(1)
    s = s.replace('armour', 'armor')
    return re.sub(r'[^a-z0-9]', '', s)
def notes(folder, strip=''):
    m = {}
    for f in glob.glob(f'{vault}/{folder}/*.md'):
        n = os.path.basename(f)[:-3]
        m.setdefault(norm(n.replace(strip, '')), n)
        # aliases
        t = open(f).read(); fm = t.split('\n---\n', 1)[0]
        for a in re.findall(r'^  - "(.+)"$', fm.split('aliases:')[1].split('\n', 1)[1].split('\nsource')[0], re.M) if 'aliases:' in fm else []:
            m.setdefault(norm(a), n)
    return m
def pairs_file(path, tag):
    r = ET.parse(path).getroot()
    return [(e.findtext('Key'), e.findtext('Name') or '') for e in r.iter(tag)]
def pairs_dir(d):
    res = []
    for f in glob.glob(f'{d}/*.xml'):
        r = ET.parse(f).getroot(); res.append((r.findtext('Key'), r.findtext('Name') or ''))
    return res
result, stats = {}, {}
def build(kind, pairs, vmap):
    mp, miss = {}, []
    for k, n in pairs:
        if not k: continue
        v = vmap.get(norm(n)) or vmap.get(norm(re.sub(r'\s*\((improved|supreme)\)\s*$', '', n, flags=re.I))) or (vmap.get(norm(n)[:-1]) if norm(n).endswith('s') else None) or vmap.get(norm(re.sub(r'\s*\([^)]*\)\s*$', '', n)))
        if v: mp[k] = v
        else: miss.append(n)
    result[kind] = mp; stats[kind] = (len(mp), len(pairs), miss[:8])
build('talents', pairs_file(f'{data}/Talents.xml', 'Talent'), notes('Talents', ' talent'))
build('specs', pairs_dir(f'{data}/Specializations'), notes('Careers & Specializations'))
build('species', pairs_dir(f'{data}/Species'), notes('Species'))
careers = {norm(os.path.basename(f)[:-3].replace('Category - ', '')): os.path.basename(f)[:-3].replace('Category - ', '') for f in glob.glob(f'{vault}/Categories/Category - *.md')}
build('careers', pairs_dir(f'{data}/Careers'), careers)
build('forcePowers', pairs_dir(f'{data}/Force Powers'), notes('Force Powers'))
build('signatures', pairs_dir(f'{data}/SigAbilities'), notes('Signature Abilities'))
build('weapons', pairs_file(f'{data}/Weapons.xml', 'Weapon'), notes('Equipment/Weapons'))
build('armour', pairs_file(f'{data}/Armor.xml', 'Armor'), notes('Equipment/Armour'))
build('gear', pairs_file(f'{data}/Gear.xml', 'Gear'), notes('Equipment/Gear'))
build('attachments', pairs_file(f'{data}/ItemAttachments.xml', 'ItemAttachment'), notes('Equipment/Attachments'))
# talent keys by tree position, so export/import can work by box rather than by name
result['specTrees'] = {}
for f in glob.glob(f'{data}/Specializations/*.xml'):
    r = ET.parse(f).getroot()
    result['specTrees'][r.findtext('Key')] = [k.text for row in r.find('TalentRows').findall('TalentRow') for k in row.find('Talents')]
result['speciesXp'] = {}
# names (not vault-mapped) for force abilities & sig ability nodes & motivations, for readable import
result['forceAbilityNames'] = dict(pairs_file(f'{data}/Force Abilities.xml', 'ForceAbility'))
result['sigNodeNames'] = dict(pairs_file(f'{data}/SigAbilityNodes.xml', 'SigAbilityNode'))
json.dump(result, open(out, 'w'), separators=(',', ':'), ensure_ascii=False, sort_keys=True)
for k, v in stats.items(): print(k, v)
print(os.path.getsize(out), 'bytes')
