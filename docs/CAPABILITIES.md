# Skill capability contract

The capability layer turns the Skills Console into the control plane for skills
across DeepSeek Harness and ten external engines. It stores only selection
metadata. Credentials and session content are never copied into its files.

## Engine ids

| id | Engine |
|---|---|
| `dsh` | DeepSeek Harness (native) |
| `claude-code` | Claude Code |
| `codex` | Codex |
| `pi` | Pi |
| `antigravity` | Antigravity |
| `grok-build` | Grok Build |
| `opencode` | OpenCode |
| `kimi-code` | Kimi Code |
| `zcode` | ZCode |
| `oh-my-pi` | Oh My Pi |
| `minimax-code` | MiniMax Code |

## Files

All files live under `<DSH_HOME>/storages/dsh-skills-console/` (or the configured
`storageDir`).

- `policy.json`: sparse overrides keyed by engine and variant id.
- `catalog.json`: runtime snapshot consumed by harness adapters. Each
  variant carries a resolved `engines[engineId]` cell:
  `{ supported, controllable, baseline, enabled, overridden, reason? }`.

```json
{
  "schemaVersion": 1,
  "revision": 2,
  "updatedAt": "2026-12-19T00:00:00.000Z",
  "engines": {
    "claude-code": { "skills": { "sk_ab12cd34ef567890": false } }
  }
}
```

Only cells whose value differs from the baseline are stored. Returning a cell to
its baseline deletes the override. Writes are serialized and atomic. Legacy
policies that contain `mcp` buckets are accepted but those buckets are dropped on
the next write.

### `catalog.json`

`catalog.json` is the flat snapshot consumed by harness adapters. Unlike the
grouped `GET /capabilities` response, `skills` is a plain variant array:

```json
{
  "schemaVersion": 1,
  "revision": 2,
  "generatedAt": "2026-12-19T00:00:00.000Z",
  "updatedAt": "2026-12-19T00:00:00.000Z",
  "engines": [{ "id": "dsh", "name": "DeepSeek Harness", "kind": "native" }],
  "skills": [{
    "id": "sk_ab12cd34ef567890",
    "name": "code-review",
    "description": "Review a change for correctness.",
    "hash": "ab12cd34ef567890",
    "origin": "external",
    "valid": true,
    "injectable": true,
    "virtual": false,
    "path": "D:\\...\\SKILL.md",
    "bindings": [{ "engine": "claude-code", "source": "user", "label": "Claude Code · 用户技能", "origin": "external", "path": "D:\\...\\SKILL.md" }],
    "engines": {
      "claude-code": { "supported": true, "controllable": true, "baseline": true, "enabled": true, "overridden": false }
    }
  }],
  "summary": {
    "skills": { "total": 1, "variants": 1, "conflicts": 0, "enabled": 1, "controllable": 1 },
    "engines": { "dsh": { "supported": 0, "controllable": 0, "enabled": 0 } }
  }
}
```

- `revision` mirrors `policy.json`; `generatedAt`/`updatedAt` are refreshed on every
  read and toggle. Both files are written with a same-directory temporary file and an
  atomic rename.
- Skill variants carry `valid`; harness adapters only adopt `valid: true`. `injectable`
  is true when a readable file backs the variant; `virtual` marks DSH registry skills
  without a usable path (deliver those through the DSH skill tool), and `path` is
  omitted for them.
- A skill variant id is `sk_<hash>` for external-origin variants and
  `sk_dsh_<first 16 hex of SHA-256(lowercase name)>` for DSH-origin variants. The
  DSH id is stable for the same name even when its content changes; a second
  conflicting variant with the same name gets a hash suffix.
- Variant-level `origin` is `dsh` when at least one binding is DSH-origin, otherwise
  `external`. Each binding carries at least `engine`, `origin`, `source`, `label` and,
  when one exists, `path`.
- `summary` counts `total`, `variants`, `conflicts`, `enabled` and `controllable` cells
  for skills, plus per-engine `supported` / `controllable` / `enabled` counts.

## Baseline

The first read preserves what each engine can currently see in a DSH session:

- DSH registry skills are enabled for every engine, because DSH currently injects
  its skill catalog into native and external sessions.
- A native skill is enabled for the engine that owns its directory. Pi native
  skills are off by default because the Pi adapter runs with `--no-skills`.
- Native engine skills are file-backed and can be enabled for other external
  engines; `dsh` itself only exposes skills present in the DSH registry.
- DSH-owned skills (library, registry, runtime, bundled/virtual) are switchable
  for every engine through the Host filter/guard and unified instructions.
  Claude/Codex/Pi bundled skills are switchable because those adapters isolate
  native discovery. Native skills owned by the seven ACP engines stay visible
  with `controllable: false` and `reason: "native-discovery"`; the console must
  not pretend they can be toggled.

### Controllability by engine

- `dsh`: DSH-origin skills are controllable; external sources are unsupported.
- `claude-code`, `codex`, `pi`: their native skills and any external-origin file
  skill are controllable on these engines.
- ACP engines (`antigravity`, `grok-build`, `opencode`, `kimi-code`, `zcode`,
  `oh-my-pi`, `minimax-code`): DSH-origin skills stay controllable.
  A native skill bound to its own engine cell stays visible with `controllable: false`
  (native discovery cannot be isolated reliably). Other external-origin file skills
  remain supported and controllable on non-owner ACP engines.
- Built-in items stay visible with `controllable: false` on every cell.

A cell carries no `reason` when `supported && controllable`. Otherwise `reason` is one
of these fixed codes:

| code | meaning |
|---|---|
| `unsupported` | `supported: false`; the engine cannot see this capability. |
| `not_controllable` | Built-in or read-only item without a switch. |
| `native-discovery` | Native skill of an ACP engine: visible, but not toggleable. |

## Dedupe

Skills are grouped by case-insensitive name. A variant is one normalized
`SKILL.md` content hash (LF line endings, SHA-256). Same name and same hash merge
into one variant with multiple engine bindings; same name with different hashes
produces multiple variants and `conflict: true`.

## HTTP API

Both routes use the existing owner-only prefix `/skills-console/api`.

### `GET /capabilities`

Returns the grouped catalog and resolved policy:

```json
{
  "ok": true,
  "generatedAt": "2026-12-19T00:00:00.000Z",
  "storageDir": "D:\\...\\storages\\dsh-skills-console",
  "engines": [{ "id": "dsh", "name": "DeepSeek Harness", "kind": "native" }],
  "skills": [{
    "id": "skill:code-review",
    "name": "code-review",
    "conflict": false,
    "duplicateCount": 4,
    "variants": [{
      "id": "sk_ab12cd34ef567890",
      "name": "code-review",
      "hash": "ab12cd34ef567890",
      "origin": "external",
      "bindings": [{ "engine": "claude-code", "label": "Claude Code · 用户技能", "path": "..." }],
      "engines": {
        "claude-code": { "supported": true, "controllable": true, "baseline": true, "enabled": true, "overridden": false }
      }
    }]
  }],
  "policy": {},
  "summary": {}
}
```

Each skill group has `variants`; every variant has an `engines` map for all 11
ids. The response omits secret material.

### `POST /capabilities/toggle`

```json
{ "kind": "skill", "variantId": "sk_ab12cd34ef567890", "engine": "claude-code", "enabled": false }
```

`kind` is `skill`; `engine` is one of the ids above; `enabled` is a boolean. A
`kind: "mcp"` request is rejected with 400 `invalid_request`. Unknown ids return
404 `not_found`; unsupported or non-controllable cells return 400
`not_controllable`. The response is:

```json
{ "ok": true, "changed": true, "policy": {}, "capabilities": { "engines": [], "skills": [], "summary": {} } }
```

`capabilities` always contains `engines`, `skills` and `summary`, plus the
same `generatedAt`, `storageDir` and `policy` fields as `GET /capabilities`, so a
client can replace its whole snapshot with it. `changed` is true only when the sparse
policy actually changed (revision is bumped at most once per request); toggling to the
value already in effect returns `changed: false` and keeps the revision. Setting
`enabled` to the baseline value deletes the override.

Malformed fields (`kind`, `variantId`, `engine`, non-boolean `enabled`) return 400
`invalid_request`. A missing capability service returns 503 `unavailable`; unexpected
failures use the existing 500 `internal_error` envelope.

The same POST applies the existing same-origin and JSON content-type checks as
other write routes. Both reads and writes are serialized so concurrent toggles
cannot lose updates.

## Runtime enforcement

Every skill variant also exposes `description`, `valid`, `injectable`, `virtual` and
(when file-backed) `path`; `GET /capabilities` adds the grouped wrapper
(`conflict`, `duplicateCount`, `variants`) around those same variant objects. For
skills, `group.description` is the representative description and
`variant.description` is that variant's own frontmatter description.

`catalog.json` is the runtime contract. Missing or invalid catalog files fall back
to legacy behavior instead of disabling anything. The control plane itself runs two
DSH-side checks in `index.js` via `src/enforcement.js`:

- `agent/pre-step` (prepended) removes or trims DSH `skill-catalog` messages by
  engine and drops disabled `skill-invocation` messages. DSH-native sessions keep a
  rewritten catalog of enabled skills; external sessions receive the unified skill
  section from the harness instead.
- `ctx.tools.guard` denies disabled `skill` calls. Other tools — including legacy
  `mcp__*` names — are never blocked by this plugin.

The harness reads the same snapshot when opening a conversation. `dsh-harness-engines`
enforces:

- External engines no longer receive DSH's unfiltered skill catalog; the harness
  appends a policy-filtered unified skills section (name, description and absolute
  `SKILL.md` path, or the DSH `skill` tool for virtual skills).
- Claude Code runs with `--disable-slash-commands` so native skills are hidden and
  only the unified section applies.
- Codex runs with `-c skills.include_instructions=false` for the same purpose.
- Pi keeps `--no-skills` and receives one explicit `--skill <path>` per enabled
  file-backed skill.
- The seven ACP engines receive their engine policy through the shared instructions.
  Their native discovery is not reliably isolatable, so native ACP items stay
  `controllable: false` with reason `native-discovery`; the console never offers a
  fake switch for them.

Policy changes affect DSH-native skill filtering on the next step. External engines
snapshot skills when a conversation opens; open a new session (or let an idle
conversation release) for those changes to take effect.
