import sys, json, os, re
trees = json.load(open(sys.argv[1])); vault = sys.argv[2]
n = 0
for name, t in trees.items():
    p = os.path.join(vault, 'Careers & Specializations', name + '.md')
    text = open(p, encoding='utf-8').read()
    end = text.index('\n---\n', 4)
    fm = text[:end]
    if 'tree_links_down:' in fm: continue
    block = ('tree_links_down:\n' + ''.join(f'  - "{r}"\n' for r in t['down']) +
             'tree_links_right:\n' + ''.join(f'  - "{r}"\n' for r in t['right']))
    i = fm.index('\nhomebrew:') + 1
    new = text[:i] + block + text[i:]
    assert new.count('\n---\n') >= 1 and new.startswith('---\n')
    tmp = p + '.tmp'; open(tmp, 'w', encoding='utf-8').write(new); os.replace(tmp, p); n += 1
print('updated', n)
