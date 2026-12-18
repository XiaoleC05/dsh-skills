# Converted skills

This directory holds DSH skills converted from external open-source sources. Each subdirectory is a self-contained skill bundle (`SKILL.md` plus its resources) and can be imported with the Skills Console or by copying it into `$DSH_HOME/skills/`.

These directories are repository assets, not part of the `@local/dsh-skills-console` plugin runtime package (`package.json` `files` does not include `skills/`).

## awesome-design-md

- Source: [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) at commit `f263c872e7ca1d41581cfee762df0017ce9018cc` (2026-12-11)
- License: MIT for the upstream repository; 50 `DESIGN.md Pro` files keep their own `getdesign.md License` frontmatter marker. See [LICENSE](awesome-design-md/LICENSE) and [THIRD_PARTY_NOTICES.md](awesome-design-md/THIRD_PARTY_NOTICES.md).
- Contents: a lean `SKILL.md`, a 19-card `references/quick-reference.md` (intent router + verified tokens + brief template), a 134-entry `references/index.md`, and all 134 upstream `DESIGN.md` analyses as references (line endings normalized to LF).
- Rebuild: `node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md>`
