#!/usr/bin/env python3
"""Keep the character builder's note properties outside the wiki archives.

    chargen_props.py extract VAULT props.json   # save tree_links_* / chargen_* from a vault
    chargen_props.py apply props.json VAULT     # write them back into a (freshly rebuilt) vault

The wiki and GM vaults stay clean copies of their wikis; these properties live only in the
test vault (and in tools/chargen-props.json here). Standard library only.
"""
import json, os, re, sys
from pathlib import Path

KEY = re.compile(r"^(tree_links_down|tree_links_right|chargen_[a-z_]+):")


def blocks(fm: str):
    """Top-level frontmatter entries as (key, text) pairs, continuation lines included."""
    out = []
    for line in fm.split("\n"):
        if re.match(r"^[^\s#-][^:]*:", line):
            out.append([line.split(":")[0], line])
        elif out:
            out[-1][1] += "\n" + line
    return out


def split(text: str):
    if not text.startswith("---\n"):
        return None
    end = text.index("\n---\n", 4)
    return text[4:end], text[end:]


def extract(vault: Path, out: Path):
    props = {}
    for p in sorted(vault.rglob("*.md")):
        if ".git" in p.parts or ".obsidian" in p.parts:
            continue
        parts = split(p.read_text(encoding="utf-8"))
        if not parts:
            continue
        mine = [b for k, b in blocks(parts[0]) if KEY.match(k + ":")]
        if mine:
            props[str(p.relative_to(vault))] = mine
    out.write_text(json.dumps(props, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"saved properties of {len(props)} notes")


def apply(src: Path, vault: Path):
    props = json.loads(src.read_text(encoding="utf-8"))
    n = missing = 0
    for rel, mine in props.items():
        p = vault / rel
        if not p.exists():
            missing += 1
            continue
        text = p.read_text(encoding="utf-8")
        fm, rest = split(text)
        kept = [b for k, b in blocks(fm) if not KEY.match(k + ":")]
        # Put them just before `homebrew:` when there is one (where they were first added), else at the end.
        idx = next((i for i, b in enumerate(kept) if b.startswith("homebrew:")), len(kept))
        new = "---\n" + "\n".join(kept[:idx] + mine + kept[idx:]) + rest
        if new != text:
            tmp = p.with_suffix(".md.tmp")
            tmp.write_text(new, encoding="utf-8")
            os.replace(tmp, p)
            n += 1
    print(f"updated {n} notes; {missing} not found")


if __name__ == "__main__":
    cmd, a, b = sys.argv[1:4]
    extract(Path(a), Path(b)) if cmd == "extract" else apply(Path(a), Path(b))
