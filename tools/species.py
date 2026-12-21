import re, glob, json, sys, os
vault = sys.argv[1]
skills = {os.path.basename(f)[:-3] for f in glob.glob(f'{vault}/Skills/*.md')}
talents = {os.path.basename(f)[:-3] for f in glob.glob(f'{vault}/Talents/*.md')}
LINK = r'\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]+)?\]\]'
out = {}
for f in sorted(glob.glob(f'{vault}/Species/*.md')):
    t = open(f).read(); name = os.path.basename(f)[:-3]
    if 'homebrew: true' in t: continue
    body = t.split('\n---\n', 1)[1]
    # only the species ability bullet list
    i = body.find('- **Special Abilities'); block = body[i:] if i >= 0 else ''
    block = '\n'.join(l for l in block.split('\n') if l.startswith('- ') or l.startswith('  '))
    sub = '**Sub-Species' in block or 'sub-species' in block.lower()
    ranks, tal, notes = [], [], []
    for sent in re.split(r'(?<=[.;])\s+', block):
        for m in re.finditer(r'(?:one|1|a|two|2)\s+(?:free\s+)?ranks?\s+(?:in|of)\s+(?:the\s+|either\s+)?((?:' + LINK + r'(?:\s*(?:talent|skill))?(?:,\s*|\s+or\s+(?:one rank in\s+)?|,?\s+or\s+)?)+)', sent):
            targets = re.findall(LINK, m.group(1))
            n = 2 if re.match(r'(two|2)\b', m.group(0)) else 1
            sk = [x for x in targets if x in skills]; tl = [x for x in targets if x in talents]
            if sk and len(sk) == len(targets): ranks += [' | '.join(sk)] * (n if len(sk) == 1 else 1)
            elif tl and len(tl) == len(targets): tal += [' | '.join(tl)]
            else: notes.append('UNPARSED: ' + m.group(0)[:120])
    out[name] = dict(ranks=ranks, talents=tal, sub=sub, notes=notes)
json.dump(out, open(sys.argv[2], 'w'), indent=1)
for k, v in out.items():
    print(f"{k:22} ranks={v['ranks']} talents={v['talents']}{' SUB' if v['sub'] else ''} {v['notes'] or ''}")
