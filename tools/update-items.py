#!/usr/bin/env python3
"""Add items from a newer @wfcd/items to web/items.json without reshuffling what's already there.

    npm pack @wfcd/items && tar xzf wfcd-items-*.tgz
    python3 tools/update-items.py package/data/json web/items.json

items.json is {v:2, c:[categories], i:[[name, image, catIdx, location?]]}. Existing entries keep
their place (first name wins, as upstream has duplicates); new names are appended.
"""
import json, os, re, sys

# @wfcd/items file -> category shown in the app (None = not searchable)
FILES = {
    "Arcanes": "Arcane", "Arch-Gun": "Arch-gun", "Arch-Melee": "Arch-melee", "Archwing": "Archwing",
    "Components": "Component", "Fish": "Fish", "Gear": "Gear", "Glyphs": "Glyph", "Melee": "Melee weapon",
    "Misc": "Item", "Resources": "Resource", "Mods": "Mod", "Pets": "Companion", "Primary": "Primary weapon",
    "Railjack": "Railjack", "Relics": "Relic", "Secondary": "Secondary weapon", "SentinelWeapons": "Sentinel weapon",
    "Sentinels": "Sentinel", "Sigils": "Sigil", "Skins": "Cosmetic", "Warframes": "Warframe",
}
RELIC = re.compile(r"^((?:Lith|Meso|Neo|Axi|Requiem|Omnia|Vanguard)\s+\S+)\s+(Intact|Exceptional|Flawless|Radiant)$")


INTERNAL = re.compile(r"(dogtag|dogtagbase|setmod|fusionbundle\w*|head[a-m]|tile|featureitem)$")


def internal(name):
    """Game-internal names that leak into the data ("Lotusoperatorcustomization", "Rarefusionbundle")."""
    return " " not in name and name[1:].islower() and (len(name) > 15 or bool(INTERNAL.search(name)))


def location(desc):
    m = re.search(r"Location:\s*(.+?)\.?\s*$", desc or "", re.S)
    return " ".join(m.group(1).split()) if m else None


def main(src, dst):
    with open(dst, encoding="utf-8") as f:
        idx = json.load(f)
    cats, rows = idx["c"], idx["i"]
    pruned = len(rows)
    rows[:] = [r for r in rows if not internal(r[0])]
    pruned -= len(rows)
    by_name = {r[0].lower(): r for r in rows}
    added = 0
    for fname, cat in FILES.items():
        path = os.path.join(src, fname + ".json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            items = json.load(f)
        for it in items:
            name, image = (it.get("name") or "").strip(), it.get("imageName")
            if not name or not image or "<" in name or not name[0].isalnum() or internal(name):
                continue  # markup-laden internal names, like the original index
            m = RELIC.match(name)
            if fname == "Relics":
                if not m or m.group(2) != "Intact":
                    continue  # one row per relic, with the Intact icon
                name = m.group(1) + " Relic"
            c = "Resource" if fname == "Misc" and it.get("type") == "Resource" else cat
            old = by_name.get(name.lower())
            if old:
                continue
            if c not in cats:
                cats.append(c)
            row = [name, image, cats.index(c)]
            loc = location(it.get("description")) if c == "Resource" else None
            if loc:
                row.append(loc)
            rows.append(row)
            by_name[name.lower()] = row
            added += 1
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{added} added, {pruned} internal names removed, {len(rows)} total")


if __name__ == "__main__":
    main(*sys.argv[1:3])
