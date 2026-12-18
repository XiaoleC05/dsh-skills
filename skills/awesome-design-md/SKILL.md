---
name: awesome-design-md
description: "Apply a brand-inspired visual language from 134 curated DESIGN.md analyses. Use when the user asks to build or restyle UI like a named site or brand (for example Stripe, Linear, Apple, Anthropic, Vercel, Notion, Figma, or another covered site), requests that brand's colors, typography, spacing, components, layout, or design tokens, or wants to write a DESIGN.md for a project. 适用于按品牌/网站风格设计或改版 UI、提取配色/字体/组件规范、编写 DESIGN.md。"
whenToUse: "Before choosing colors, type, layout, components, or a visual direction for a brand-inspired UI, or when the user names a site from the awesome-design-md collection."
---

# Awesome Design MD

Use this skill to turn a brand-inspired UI request into concrete design decisions and implementation rules, grounded in one of 134 design-system analyses curated from VoltAgent/awesome-design-md.

This is a reference library, not a component library and not an official design system. Each `DESIGN.md` is an independent analysis or "inspired interpretation" of a site's public visual language. Do not present it as the brand's official specification.

## When to use it

- The user names a covered brand or site, or says "make it look like ...".
- The user asks for a brand's palette, type scale, button/card/input styling, spacing, radius, elevation, or a `DESIGN.md` artifact.
- The user describes a mood or industry without naming a brand. Use `references/selection-guide.md` to shortlist 2–3 covered systems. Pick the best fit when the user delegates the choice; ask only when the choice is a genuine design fork.

Do not use this skill for unrelated coding tasks. The analyses are snapshots of public sites and may be stale; do not claim pixel-exact parity with a live site.

## Workflow

### 1. Resolve the design system

- Normalize the requested name (case, spaces, punctuation) and search `references/index.md`, or run a case-insensitive search over it. Useful aliases: Linear → `linear.app`, Mistral AI → `mistral.ai`, OpenCode AI → `opencode.ai`, Together AI → `together.ai`, xAI → `x.ai`, Saint Laurent → `ysl`, Square → `squareup`, monday.com → `monday`, The Verge → `theverge`.
- If the brand is absent, say so and propose the closest 2–3 entries from the index or selection guide. Never claim an absent `DESIGN.md` exists.
- If the user gives a mood or industry instead of a brand, open `references/selection-guide.md` first. Return the chosen slug in your plan so the source is traceable.

### 2. Read the chosen analysis before designing

- File: `references/designs/<slug>.md`, relative to this skill's base directory (the skill tool reports it).
- Read the frontmatter token map when present, then Overview, Colors, Typography, the Components relevant to the task, and Do's and Don'ts. Also check Responsive Behavior, Known Gaps, and Iteration Guide where present.
- Do not rely on the one-line catalog summary or on memory. If the file is long, read the token map and the sections needed for this task, starting with Overview and the Do's/Don'ts.
- Two document formats exist; see below. Not every section is present in every file.

### 3. Extract a compact design brief before coding

Write down, briefly:

- chosen system and why; 3–5 defining visual moves from Overview;
- tokens by role: canvas/surface, text hierarchy, brand/accent, semantic colors, borders/hairlines, radii, spacing, shadows, fonts and fallbacks;
- type styles for the elements actually being built; component anatomy and states; responsive rules and touch targets when documented;
- 3–5 Do/Don't constraints that matter for this task, plus gaps and assumptions;
- only the source-specific rules; do not paste the whole `DESIGN.md` into the answer.

### 4. Implement in the user's stack

- Inspect the project first and keep its framework, routing, state, and CSS architecture. Do not add a UI library or build system just to mimic a document.
- Express the chosen roles as project tokens (CSS custom properties, theme constants, Tailwind theme, etc.) mapped 1:1 to the reference's semantics. Use the document's hex and px values as the baseline.
- `{colors.primary}`, `{typography.body-md}`, `{rounded.lg}`, `{spacing.md}`, and `{component.*}` are document-local references into the same file's frontmatter, not global CSS variables. Resolve them from that file. Format B (numbered) files put values inline in prose and tables instead.
- Use the documented font stack, substitute, or fallback. Never claim a proprietary font is bundled and do not fetch unlicensed font files. When a font is unavailable, follow the file's "Note on Font Substitutes" or use the closest system fallback while preserving the hierarchy.
- Do not invent extra gradients, accent colors, shadows, or decorative elements that the Do's and Don'ts forbid. If a state or component is undocumented, derive it from the closest documented role and mark the assumption.
- Use neutral placeholders for imagery and icons unless the user supplies assets they own. Do not add a brand's logo, trademark, or copyrighted imagery just because the analysis is inspired by it.

### 5. Validate the result

- Re-read the Do's and Don'ts and check the implementation against each relevant rule.
- Check the documented breakpoints and touch targets when present; otherwise use accessible defaults and say the reference omitted them.
- Check contrast, keyboard focus, hover/disabled states, and reduced motion. Accessibility takes priority when the reference is silent or weak.
- If browser or preview tooling is available, render and inspect before finishing. Report what was verified and what was not, including any missing font, absent photography, stale snapshot, or undocumented state.

## Document formats in this snapshot

- **Format A — frontmatter edition (124 of 134):** YAML frontmatter with `version`, `name`, `description`, and token maps (`colors`, `typography`, `rounded`, `spacing`, `components`), followed by narrative sections such as Overview, Colors, Typography, Layout, Elevation & Depth, Shapes, Components, Do's and Don'ts. Responsive Behavior, Known Gaps, and Iteration Guide are optional.
  - 50 of these are marked `version: "DESIGN.md Pro"` and carry `analyzedBy: getdesign.md` and `license: "getdesign.md License — https://getdesign.md/license"` in the frontmatter. Preserve those lines whenever copying the file.
- **Format B — numbered edition (10 of 134: kraken, lamborghini, lovable, mastercard, runwayml, sanity, spotify, starbucks, tesla, theverge):** no YAML frontmatter; starts with `# Design System Inspired by <Name>` and runs from `## 1. Visual Theme & Atmosphere` through `## 9. Agent Prompt Guide`. Values live inline in prose and tables; there are no `{...}` token maps.
- 71 files omit Responsive Behavior; `airbnb` is the only Format A file without Do's and Don'ts. Do not fabricate those sections. Use sensible accessible defaults and disclose the gap.

## Output shapes

- **UI implementation request:** give a brief design-brief summary (system, key moves, tokens used, gaps), implement the UI, then report verification.
- **"Write/use a DESIGN.md" request:** copy the chosen reference file into the project as `DESIGN.md` (or a clearly named variant), preserving frontmatter and license lines. If you adapt it, record changes in a separate note and keep `analyzedBy`/`license` intact. Do not strip frontmatter.
- **Design consultation only:** return the brief, token table, type scale, component specs, and guardrails; offer implementation as the next step.
- **Blend:** keep one primary system and at most one secondary accent source. Name both files and state which rules win. Never average two systems silently.

## Selection tips

- Brand/industry fit matters more than a literal industry match. Use `references/selection-guide.md` for mood shortlists and `references/index.md` for full descriptions.
- Useful defaults: dark developer tool → linear.app or vercel; warm editorial → anthropic or claude; premium product photography → apple; enterprise data → ibm, sap, or palantir; fintech/trust → stripe, mercury, or ramp; playful/retro → figma, miro, dell-1996, or nintendo-2001; luxury automotive → bmw-m, ferrari, lamborghini, or bugatti.
- If two sources could fit, state the tradeoff in one line and choose the one that matches the user's primary surface (marketing site, dashboard, docs, store, etc.).

## Licensing and attribution

- Upstream: https://github.com/VoltAgent/awesome-design-md, snapshot commit `f263c872e7ca1d41581cfee762df0017ce9018cc` (2026-12-11). See `references/SOURCES.md`.
- Repository license: MIT, Copyright (c) 2026 VoltAgent; full text in `LICENSE`.
- 50 `DESIGN.md Pro` analyses carry an additional `getdesign.md License` frontmatter marker. The files are copied with only line-ending normalization; keep all headers when copying or sharing. See `THIRD_PARTY_NOTICES.md`.
- The analyses are not official brand specifications. Brand names, logos, fonts, and imagery belong to their owners. Use them as inspiration; do not imply endorsement or affiliation.

## File map

- `references/index.md` — searchable catalog of all 134 entries by category: display name, slug/file, summary, format, Pro marker.
- `references/selection-guide.md` — shortlists by mood, industry, and visual traits.
- `references/designs/<slug>.md` — the 134 design analyses; read the selected one before designing.
- `references/SOURCES.md` — provenance, snapshot stats, exclusions, line-ending normalization, Slack classification.
- `LICENSE` and `THIRD_PARTY_NOTICES.md` — upstream license text and per-file license notes.
