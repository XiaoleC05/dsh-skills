---
name: awesome-design-md
description: "Design or restyle UI in the visual language of a named brand or site from 134 curated DESIGN.md analyses (Stripe, Linear, Apple, Anthropic, Vercel, Notion, Figma, and more), or turn a brand/mood brief into tokens and components. 按品牌/网站风格设计或改版 UI、提取配色/字体/组件规范或编写 DESIGN.md 时使用。"
whenToUse: "The user names a covered brand or site, asks for its colors, typography, components, or design system, or describes a visual direction that fits the awesome-design-md collection."
---

# Awesome Design MD

Turn a brand-inspired UI request into a concrete design brief and implementation, grounded in one of 134 design-system analyses curated from VoltAgent/awesome-design-md. The docs are independent analyses/inspirations, not official brand specs, and they are snapshots rather than live-site guarantees.

## Route first

- **Common brief, or "make it feel like ..."**: open `references/quick-reference.md` first. It has 19 curated picks with palette/type tokens checked against the source docs, an intent router, and a brief template. Read the linked full doc before coding.
- **Covered brand not in the quick cards**: find its slug in `references/index.md`, then read `references/designs/<slug>.md`.
- **Brand absent from the collection**: say so and offer the two closest picks from the quick reference or index. Never claim an absent analysis exists.
- **Mood or industry only**: use the intent router in `references/quick-reference.md`; if nothing fits, search `references/index.md` by category and summary.
- **The user wants a `DESIGN.md` artifact rather than UI code**: copy the chosen file from `references/designs/<slug>.md` and keep its frontmatter and license lines intact.

## Workflow

1. **Resolve one primary source.** Record its slug. Aliases: Linear → `linear.app`, Mistral AI → `mistral.ai`, OpenCode AI → `opencode.ai`, Together AI → `together.ai`, xAI → `x.ai`, Saint Laurent → `ysl`, Square → `squareup`, monday.com → `monday`, The Verge → `theverge`.
2. **Read before designing.** Use the quick card as orientation only, then read the full `references/designs/<slug>.md`: frontmatter tokens (Format A), Overview, Colors, Typography, the relevant Components, and Do's and Don'ts. Check Responsive Behavior, Known Gaps, and Iteration Guide only when present. Do not rely on one-line catalog summaries or memory.
3. **Write a compact design brief.**
   - source slug and why it fits this surface;
   - 3–5 defining visual moves from Overview;
   - role tokens: canvas/surface, ink hierarchy, brand/accent, semantic colors, borders, radii, spacing, shadows;
   - type styles for the elements in scope, plus component anatomy and states;
   - 3–5 relevant Do/Don't constraints, gaps, and fallback assumptions.
   Keep the visible summary short. If the user asked for design direction only, stop after the brief and offer implementation next.
4. **Implement in the user's stack.** Keep its framework, routing, state, and CSS architecture; do not add a library or build system just for this style. Map the chosen roles to project tokens (CSS variables, Tailwind theme, constants) using the document's hex/px values. `{colors.primary}`, `{typography.body-md}`, `{rounded.lg}`, `{spacing.md}`, and `{component.*}` are document-local references into the same file, not global CSS variables; Format B uses inline values instead. Use the documented font stack/substitute/fallback and never fetch unlicensed fonts. Do not invent accents, gradients, or shadows that the Do's and Don'ts forbid; mark assumptions for undocumented states.
5. **Validate.** Re-check the relevant Do's and Don'ts. Apply documented breakpoints and touch targets when present; otherwise use accessible defaults and disclose the gap. Check contrast, keyboard focus, hover/disabled states, and reduced motion (accessibility wins where the source is silent). If preview tooling is available, render and inspect; report what was verified and what was not, including missing fonts/assets, stale snapshots, and gaps.

## Guardrails

- **Inspiration, not official spec.** Do not imply affiliation or endorsement. Do not add a brand's logo, trademark, or copyrighted imagery unless the user supplies assets they own; use neutral placeholders otherwise.
- **One primary system**, with at most one secondary accent source. Name both files and state which rules win. Never average two systems silently.
- **Keep licenses with copied files.** 50 analyses carry `analyzedBy: getdesign.md` and `license: "getdesign.md License — https://getdesign.md/license"`; preserve those lines. Upstream repository license is MIT (`LICENSE`); see `THIRD_PARTY_NOTICES.md` and `references/SOURCES.md`.
- **Formats and gaps.** Format A (124 files) has YAML frontmatter and token maps; Format B (10 files: kraken, lamborghini, lovable, mastercard, runwayml, sanity, spotify, starbucks, tesla, theverge) uses numbered sections with inline values. 71 files omit Responsive Behavior; `airbnb` omits Do's and Don'ts. Do not fabricate missing sections.

## Reference map

- `references/quick-reference.md` — fast path for common briefs: intent router, 19 source-checked core-token cards, brief template.
- `references/index.md` — all 134 entries by category, with format and Pro markers; use it to find any other slug.
- `references/designs/<slug>.md` — the authoritative full analyses.
- `references/SOURCES.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md` — snapshot provenance, modifications, and licensing.
