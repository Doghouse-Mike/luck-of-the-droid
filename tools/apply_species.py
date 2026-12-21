import sys, json, os
data = json.load(open(sys.argv[1])); vault = sys.argv[2]
OVR = {
  'Aqualish': dict(ranks=['Brawl (Br)', 'Resilience (Br) | Survival (Cun) | Perception (Cun) | Athletics (Br) | Coercion (Will)'],
                   notes=['Choose a sub-species: Aquala (Resilience), Ualaq (Survival or Perception) or Quara (Athletics or Coercion). No skill above rank 2 at creation.']),
  'Bith': dict(ranks=['Perception (Cun)']),
  'Iakaru': dict(ranks=['Piloting - Space (Ag)']),
  'Wookiee': dict(ranks=['Brawl (Br)']),
  'Human': dict(ranks=['any non-career skill', 'any non-career skill'], notes=['The two free ranks must be in two different non-career skills.']),
  'Geonosian': dict(ranks=['any skill']),
  'Klatooinian': dict(ranks=['Brawl (Br) | Ranged - Heavy (Ag) | Ranged - Light (Ag)', 'any non-career skill']),
  'Mandalorian Human': dict(ranks=['any combat skill | any Knowledge skill'],
                   notes=['Either one rank in a combat skill, or one rank each in two Knowledge skills — if you take Knowledge, set species free ranks to 2.']),
  'Mustafarian': dict(talents=['Eye For Detail talent | Enduring talent'], notes=['Choose a sub-species: Norther (Eye for Detail) or Souther (Enduring).']),
  'Nikto': dict(notes=['Choose a sub-species; each has its own abilities (see the species note).']),
  'Droid': dict(career=6, spec=3, notes=[
      'Free ranks: six of the eight career skills and three of the four starting-specialisation skills (set automatically).',
      'Can never gain a Force rating or Force powers.',
      'Cybernetic implant cap is 6, not Brawn.']),
  'Gank': dict(notes=['Begins play with up to two cybernetics costing up to 5,000 credits in total (extra Obligation taken for credits can add to this). Add them in Gear, then add their cost back to credits.']),
  'Besalisk': dict(notes=['Additional limbs: one extra free maneuver per turn (still no more than two maneuvers).']),
  'Xexto': dict(notes=['Additional limbs: one extra free maneuver per turn (still no more than two maneuvers).']),
  'Tognath': dict(ranks=['Coordination (Ag)', 'Perception (Cun)'], notes=['These ranks come from cybernetics that count as one implant. Starts with a breath mask.']),
}
q = lambda s: '"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"'
n = 0
for name, d in data.items():
    o = OVR.get(name, {})
    ranks = o.get('ranks', d['ranks']); tal = o.get('talents', d['talents']); notes = o.get('notes', [])
    lines = []
    if ranks: lines += ['chargen_free_ranks:'] + [f'  - {q(r)}' for r in ranks]
    if tal: lines += ['chargen_free_talents:'] + [f'  - {q(t)}' for t in tal]
    if 'career' in o: lines.append(f"chargen_career_free_ranks: {o['career']}")
    if 'spec' in o: lines.append(f"chargen_spec_free_ranks: {o['spec']}")
    if notes: lines += ['chargen_notes:'] + [f'  - {q(x)}' for x in notes]
    if not lines: continue
    p = os.path.join(vault, 'Species', name + '.md')
    text = open(p, encoding='utf-8').read()
    end = text.index('\n---\n', 4)
    if 'chargen_' in text[:end]: continue
    i = text[:end].index('\nhomebrew:') + 1
    new = text[:i] + '\n'.join(lines) + '\n' + text[i:]
    tmp = p + '.tmp'; open(tmp, 'w', encoding='utf-8').write(new); os.replace(tmp, p); n += 1
print('updated', n)
