# Sources and provenance

- Upstream repository: https://github.com/VoltAgent/awesome-design-md
- Upstream snapshot: commit `f263c872e7ca1d41581cfee762df0017ce9018cc` (2026-12-11T14:18:58+03:00), "Update README"
- Commit URL: https://github.com/VoltAgent/awesome-design-md/blob/f263c872e7ca1d41581cfee762df0017ce9018cc
- Retrieved and converted: 2026-12-18
- Upstream license: MIT License, Copyright (c) 2026 VoltAgent (see `LICENSE`).
- Conversion maintained in: https://github.com/XiaoleC05/dsh-skills under `skills/awesome-design-md/`.

## Included

- `references/designs/<slug>.md`: all 134 upstream `design-md/<slug>/DESIGN.md` files. Only change: CRLF line endings normalized to LF. No wording, tokens, or headers were edited.
- `references/index.md`: generated catalog of all 134 entries.
- `LICENSE`: copied verbatim from upstream.
- `SKILL.md`, `references/selection-guide.md`, `THIRD_PARTY_NOTICES.md`: conversion material authored for this skill.

## Snapshot facts

- Design directories and DESIGN.md files: 134 (upstream README lists 133; `slack` is present upstream but unlisted).
- Upstream DESIGN.md bytes: 4156660; after LF normalization: 4075316.
- Format A (YAML frontmatter and token maps): 124; Format B (numbered prose, no frontmatter): 10.
- DESIGN.md Pro markers: 50 files carry `analyzedBy: getdesign.md` and a `getdesign.md License` frontmatter line; 84 have no per-file marker.
- Files without a Responsive Behavior section: 71. Format A files without a Do's and Don'ts section: `airbnb`.
- Omitted upstream files: root README/CONTRIBUTING/.github/.gitignore, and 83 per-design non-DESIGN files (stub README.md files pointing at getdesign.md).

## Regenerate

From a checkout of `VoltAgent/awesome-design-md` at the desired commit, run from the dsh-skills repository root:

```powershell
node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md>
```

The script rewrites `references/designs/`, `references/index.md`, `references/SOURCES.md`, `THIRD_PARTY_NOTICES.md`, and `LICENSE`; it leaves `SKILL.md` and `references/selection-guide.md` untouched.
