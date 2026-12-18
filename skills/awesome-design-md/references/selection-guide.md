# Selection guide

Use this when the user describes a mood, product, or industry without naming a brand. Confirm shortlisted slugs in `index.md`; every slug below maps to `references/designs/<slug>.md`.

## By mood or visual trait

| If the brief sounds like... | Start with | Also consider |
| --- | --- | --- |
| Dark, technical, developer-native, terminal-adjacent | `linear.app`, `vercel`, `raycast`, `cursor`, `warp` | `supabase`, `posthog`, `opencode.ai`, `voltagent`, `resend`, `langchain` |
| Near-monochrome, precise, restrained | `vercel`, `apple`, `openai`, `x.ai`, `tesla` | `github`, `linear.app`, `ollama`, `uber`, `theverge` |
| Warm, editorial, paper-like, human | `anthropic`, `claude`, `notion`, `basecamp`, `oura` | `svelte`, `wired`, `apple`, `superhuman`, `runwayml` |
| Playful, colorful, illustration-friendly | `figma`, `miro`, `airtable`, `zapier`, `lovable` | `clay`, `intercom`, `mydealz`, `jobright` |
| Dense docs, handbook, or product manual | `mintlify`, `gitbook`, `tailwindcss`, `svelte`, `planetscale` | `storybook`, `nuxt`, `vite`, `jenkins`, `wired` |
| Enterprise, trustworthy, data-heavy | `ibm`, `sap`, `oracle`, `palantir`, `snowflake` | `databricks`, `deloitte`, `mckinsey`, `stripe`, `mastercard` |
| Fintech, banking, professional services | `stripe`, `mercury`, `ramp`, `wise`, `revolut` | `coinbase`, `kraken`, `paypal`, `squareup`, `chase`, `nerdwallet` |
| Consumer marketplace or social | `airbnb`, `nike`, `shopify`, `pinterest`, `spotify` | `starbucks`, `uber`, `meta`, `threads`, `dribbble` |
| Luxury, cinematic, high-drama | `ferrari`, `lamborghini`, `bugatti`, `ysl`, `bmw-m` | `bmw`, `renault`, `apple`, `dji`, `nvidia` |
| Retro, nostalgic, expressive | `dell-1996`, `nintendo-2001`, `arc`, `basecamp` | `figma`, `wired`, `theverge`, `clay` |
| Calm productivity tool | `notion`, `linear.app`, `todoist`, `superhuman`, `loom` | `slack`, `monday`, `airtable`, `cal`, `miro` |
| AI product or model platform | `anthropic`, `openai`, `deepseek`, `claude`, `perplexity` | `gemini`, `huggingface`, `mistral.ai`, `cohere`, `together.ai`, `ollama` |

## By upstream category

The categories below follow the upstream README; counts are for this snapshot. Full entries and summaries are in `index.md`.

- **AI & LLM Platforms (23):** Anthropic, Character.AI, Claude, Cohere, DeepSeek, ElevenLabs, Gemini, Hugging Face, Jobright, LangChain, Midjourney, Minimax, Mistral AI, Ollama, OpenAI, OpenCode AI, Perplexity, Replicate, Runway, Together AI, v0, VoltAgent, xAI.
- **Developer Tools & IDEs (18):** Bitbucket, Cursor, Expo, GitHub, GitLab, Jenkins, Lovable, Nuxt, Raycast, Replit, Retool, Storybook, Superhuman, Svelte, Tailwind CSS, Vercel, Vite, Warp.
- **Backend, Database & DevOps (18):** see `index.md`.
- **Productivity & SaaS (16, including `slack`):** see `index.md`. `slack` is included in that section here although the upstream README omitted it.
- **Design & Creative Tools (8):** see `index.md`.
- **Fintech & Crypto (13):** see `index.md`.
- **E-commerce & Retail (7):** see `index.md`.
- **Media & Consumer Tech (19):** see `index.md`.
- **Enterprise & Consulting (3):** see `index.md`.
- **Automotive (7):** see `index.md`.
- **Retro Web · DESIGN.md Nostalgia (2):** see `index.md`.

## Choosing when the brand is not in the collection

1. Search `index.md` by name and by visual trait.
2. Say plainly that the exact brand is not included.
3. Offer the two closest references and one sentence about how each differs.
4. If the user asks you to decide, pick the primary system, name the tradeoff, and proceed. Do not average two references silently.

## Brand-specific notes

- `anthropic` and `claude` are separate analyses (Anthropic corporate site vs Claude product); pick by the surface the user is building.
- `linear.app` is the Linear marketing/product canvas; use the exact slug with the dot.
- `dell-1996`, `nintendo-2001`, and `arc` are the clearest retro/nostalgic choices; `arc` is a nostalgic farewell letter, not a generic retro UI kit.
- `runwayml`, `kraken`, `lamborghini`, `lovable`, `mastercard`, `sanity`, `spotify`, `starbucks`, `tesla`, and `theverge` use the older numbered format with no frontmatter tokens; read inline values.
- `airbnb` has no Do's and Don'ts section. Most Format A files also omit Responsive Behavior; check before relying on breakpoints.
