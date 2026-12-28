# Vendored skills

This directory holds DSH skills vendored from external open-source sources. Each subdirectory is a skill bundle (`SKILL.md` plus its resources) and can be imported with the Skills Console or by copying it into `$DSH_HOME/skills/`.

These directories are repository assets, not part of the `@local/dsh-skills-console` plugin runtime package (`package.json` `files` does not include `skills/`).

## Design and frontend collection (imported 2026-12-28)

The skill files and their selected upstream directories are copied as-is; line endings follow this repository's `.gitattributes`. The one local change is each `SKILL.md` frontmatter: `description` (and `whenToUse` where present) is rewritten in concise Chinese so the DSH `/skill` menu shows a readable Chinese summary; the upstream wording remains authoritative at the source repositories. Where a bundle had no local license file, the upstream repository's root license was added.

### Anthropic skills

Source: [anthropics/skills](https://github.com/anthropics/skills) at commit `719bc4d770751e89b8937629f83a2f87bcdef070` (2026-12-22).

- `frontend-design` from `skills/frontend-design`: `SKILL.md` and `LICENSE.txt`; guidance for distinctive website and product UI design.
- `canvas-design` from `skills/canvas-design`: `SKILL.md`, `LICENSE.txt`, and `canvas-fonts/` with the bundled fonts paired with their OFL license texts; workflow for static 2D visual design in PNG and PDF.

### DSH client UI/UX skill

Source: [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) at commit `a27af8b2726eccfcbdbffc1c79b5100248bb81bc` (2026-12-26), path `.agents/skills/dsh-client-ui-ux`.

- `dsh-client-ui-ux`: `SKILL.md`, `references/alignment.md`, `references/icons.md`, `references/spacing.md`, and the repository's MIT `LICENSE`.
- Fetched with a blobless, depth-1 sparse checkout of that subdirectory only; the DSH monorepo was not vendored.
- The upstream skill intentionally links to DSH repository docs and sibling skills outside this directory. Those targets are not bundled here; use a DSH source checkout to follow them.

### Tauri skills (selected frontend/UI subset)

Source: [full-stack-skills/tauri-skills](https://github.com/full-stack-skills/tauri-skills) at commit `ec476b097e46d9cc9a41dd0409efb9e2376fa059` (2026-12-15), under `skills/`.

- `tauri-app-frontend-selection`: frontend framework choice and static-export configuration.
- `tauri-app-splashscreen`: splashscreen setup and lifecycle.
- `tauri-app-system-tray`: system tray interactions and platform differences.
- `tauri-window`: window creation, lifecycle, and custom titlebar UI.
- Each bundle keeps its upstream `LICENSE.txt`, `agents/openai.yaml`, `examples/usage.md`, and its `templates/` files. This is a curated 4-skill subset of the upstream Tauri collection; the parent `tauri` router and the remaining skills are not included.

### Expo skills (selected frontend/UI subset)

Source: [expo/skills](https://github.com/expo/skills) at commit `759923e0f388dbdab41d014a47fbf87a74bf6621` (2026-12-17), under `plugins/expo/skills/`.

- `expo-overview`: entry point with shared Expo setup rules and a goal-based skill map.
- `expo-native-ui`: native-feeling screens, controls, media, gradients, effects, storage, and responsive layout.
- `expo-design-system`: theme, design tokens, component conventions, and drift audits.
- `expo-animation`: motion and gesture decisions with Reanimated and Gesture Handler, plus `RECIPES.md` and its upstream `LICENSE`.
- `expo-router`: file-based navigation, stacks, tabs, modals, sheets, headers, and search.
- `expo-ui`: native SwiftUI and Jetpack Compose components through `@expo/ui`, including `references/` and `scripts/list-components.js`.
- Each bundle keeps its upstream `agents/openai.yaml` and resource files such as `references/`, `RECIPES.md`, and `scripts/`; bundles without a local license file use the repository's MIT `LICENSE`. This is a curated 6-skill frontend subset of 25 upstream skills: `expo-overview` still names sibling Expo/EAS skills that are not bundled here, and the parent Expo plugin manifest is not included.

### Three.js animation skill

Source: [cloudai-x/threejs-skills](https://github.com/cloudai-x/threejs-skills) at commit `9dd1234d3a3bbc23be6d0d46bce63c2962b940c6` (2026-12-23), path `skills/threejs-animation`.

- `threejs-animation`: `SKILL.md` and the repository's MIT `LICENSE`; keyframe, skeletal, morph-target, procedural, and clip-blending animation for WebGL and WebGPU/TSL.

## awesome-design-md

- Source: [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) at commit `f263c872e7ca1d41581cfee762df0017ce9018cc` (2026-12-11)
- License: MIT for the upstream repository; 50 `DESIGN.md Pro` files keep their own `getdesign.md License` frontmatter marker. See [LICENSE](awesome-design-md/LICENSE) and [THIRD_PARTY_NOTICES.md](awesome-design-md/THIRD_PARTY_NOTICES.md).
- Contents: a lean `SKILL.md`, a 19-card `references/quick-reference.md` (intent router + verified tokens + brief template), a 134-entry `references/index.md`, and all 134 upstream `DESIGN.md` analyses as references (line endings normalized to LF).
- Rebuild: `node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md>`
