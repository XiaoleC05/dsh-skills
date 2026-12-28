# Skills Console API

The Host plugin registers one owner-only route prefix on `ctx.webServer`:

```text
/skills-console/api
```

`auth: 'required'` lets DSH authenticate the browser Peer. The handler additionally
requires `peer.principal.kind === 'owner'`. Requests are same-origin JSON fetches.
POST bodies are limited to 16 MiB; one imported skill file is limited to 10 MiB.

All JSON responses carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
Failures use one shape:

```json
{
  "ok": false,
  "error": {
    "code": "conflict",
    "message": "A skill named \"code-review\" already exists in the library",
    "fieldErrors": { "name": "conflict" }
  }
}
```

Known error codes: `invalid_request`, `invalid_id`, `not_found`, `conflict`,
`invalid_skill`, `invalid_archive`, `unsupported_file`, `too_large`, `forbidden`,
`read_only`, `not_controllable`, `method_not_allowed`, `library_unreadable`,
`storage_error`, `unavailable`, `internal_error`.
HTTP statuses: 400, 404, 409, 422, 415, 413, 403, 405, 500, 503 respectively.

## Skill identity

- Library bundle directory `<libraryDir>/<folder>/SKILL.md`: `lib:dir:<folder>`
- Library flat file `<libraryDir>/<file>.md`: `lib:file:<file>.md`
- Discovered filesystem skill: `ext:<base64url(absolute instruction-file path)>`
- Registry-only virtual skill: `reg:<base64url(JSON.stringify({name,cwd}))>`

The id components after the prefix are URL encoded (`encodeURIComponent`) for
library ids. Clients never send filesystem paths for reading or deletion.
`ext` ids are resolved only when the path matches a fresh discovery pass; `reg`
ids only when the registry still returns that skill for that `cwd`.

## Library and discovery

The editable library is `<dshHome>/skills` (`$DSH_HOME/skills` by default).
The Host also scans, read-only:

- `<projectRoot>/.dsh/skills` and `<projectRoot>/.agents/skills` for every
  Workspace returned by `ctx.workspaceRegistry.list()`; project root is the
  nearest `.git` ancestor, matching `dsh-skill-filesystem`.
- `<agentsHome>/skills` (`$DSH_AGENTS_HOME/skills`, default `~/.agents/skills`).
- `$DSH_BUNDLED_SKILL_DIR` when set.
- Registry summaries returned by `ctx.skills.snapshot({ cwd })` for each
  Workspace, and any runtime provider contribution not already on disk.

Files in the library that are missing `SKILL.md` or fail skill validation stay
visible as `valid: false` entries so the user can repair or delete them. Invalid
entries in read-only roots are skipped.

A summary item:

```json
{
  "id": "lib:dir:code-review",
  "name": "code-review",
  "description": "Review a change for correctness and missing tests.",
  "whenToUse": "",
  "modelInvocable": true,
  "userInvocable": true,
  "source": "library",
  "origin": "library",
  "editable": true,
  "readOnly": false,
  "valid": true,
  "errors": [],
  "path": "D:\\Users\\me\\.dsh\\skills\\code-review\\SKILL.md",
  "workspace": null,
  "kind": "bundle",
  "shadowedBy": null,
  "duplicateInLibrary": false
}
```

`source` is `library` for the editable library, or the DSH source label
(`project-dsh`, `project-agents`, `custom`, `user-dsh`, `user-agents`,
`bundled`, `runtime`, other provider labels). `origin` is one of `library`,
`workspace`, `user`, `bundled`, `other`. `kind` is `bundle`, `flat`, or
`virtual`. `whenToUse` is always a string (`""` when absent). `workspace` is
`null` for non-workspace sources, or `{ "path": "D:\\repo", "title": "repo" }`
for project skills. `errors` holds
error codes such as `missing_frontmatter`, `unclosed_frontmatter`,
`missing_name`, `invalid_name`, `missing_description`, `invalid_invocation`,
`invalid_frontmatter`. `shadowedBy` describes a same-named higher-priority
skill when one exists: `{ "name": "...", "source": "...", "workspace": null }`
(or the same `{ path, title }` workspace object when it comes from a project).

## GET /state

Returns all summaries plus counts.

```json
{
  "ok": true,
  "generatedAt": "2026-12-18T01:00:00.000Z",
  "libraryDir": "D:\\Users\\me\\.dsh\\skills",
  "workspaces": [{ "path": "D:\\code\\demo", "title": "demo" }],
  "skills": [ /* summary items */ ],
  "counts": { "total": 3, "library": 1, "project": 1, "external": 1, "invalid": 0, "shadowed": 0 },
  "capabilities": {
    "canEdit": true,
    "canImport": true,
    "canExport": true,
    "maxImportBytes": 10485760
  }
}
```

Sorting: editable library entries first, then by `name` and `source`.

## GET /detail?id=<id>

Returns one skill with its full content.

```json
{
  "ok": true,
  "skill": {
    "id": "lib:dir:code-review",
    "name": "code-review",
    "description": "...",
    "whenToUse": "",
    "modelInvocable": true,
    "userInvocable": true,
    "source": "library",
    "origin": "library",
    "editable": true,
    "readOnly": false,
    "valid": true,
    "errors": [],
    "path": "...\\SKILL.md",
    "workspace": null,
    "kind": "bundle",
    "shadowedBy": null,
    "duplicateInLibrary": false,
    "body": "Instructions after frontmatter, trimmed",
    "raw": "---\nname: ...\n---\n\nInstructions...\n",
    "files": [{ "path": "SKILL.md", "size": 241 }, { "path": "references/x.md", "size": 80 }],
    "updatedAt": "2026-12-18T00:59:00.000Z"
  }
}
```

For a flat file, `files` is `[{ "path": "SKILL.md", "size": ... }]`. For a
bundle directory missing `SKILL.md`, `raw` and `body` are `""`. For invalid
frontmatter, `raw` preserves the existing file, `body` is the best-effort body
after the malformed header, and `errors` explains what must be repaired.
Registry-only skills synthesize `raw` from their definition. Unknown id → 404.

## POST /save

Create or update a skill. Either structured fields or `rawContent`:

```json
{
  "id": null,
  "name": "code-review",
  "description": "Review a change for correctness and missing tests.",
  "whenToUse": "Before opening a pull request",
  "body": "## Steps\n\n1. Read the diff.",
  "modelInvocable": true,
  "userInvocable": true,
  "scope": "project",
  "workspacePath": "D:\\code\\demo"
}
```

or:

```json
{ "id": "lib:dir:code-review", "rawContent": "---\nname: code-review\n...\n---\n..." }
```

Scope: a new skill without an `id` defaults to `scope: "library"` (the global
`<libraryDir>`); `scope: "project"` writes into the managed `.dsh/skills`
directory of the registered workspace named by `workspacePath`, which is
re-validated against the live workspace registry on every call (unknown
workspace → 403 `forbidden`; missing `workspacePath` → 400 `invalid_request`).
Existing skills are edited in place via their id: `lib:` ids stay in the global
library, `proj:` ids stay inside their own project's `.dsh/skills`. The two
scopes share no namespace: the same name may exist globally and per project,
and the higher-priority project copy shadows the library copy in the UI.

Validation: `name` matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` and is not a Windows
reserved device name; `description` is non-empty; flag fields are booleans when
present. Structured saves preserve unknown top-level frontmatter blocks
(including `metadata`) from an existing valid file, while managing `name`,
`description`, `whenToUse`, `disable-model-invocation`, `user-invocable`.
`rawContent` is validated with the same rules and then saved verbatim (LF line
endings, trailing newline). Frontmatter string values are YAML double-quoted
scalars produced by JSON string serialization.

Saving rules:

- New skill: directory bundle `<target>/<name>/SKILL.md`. A same-named skill in
  the same scope or an occupied `<target>/<name>` path is a 409 `conflict`.
- Existing bundle: rewrite its `SKILL.md` in place. Changing `name` is allowed
  when no *other* skill in the same scope uses the new name; keep the directory.
- Existing flat file: rewrite in place; if `name` changes, rename the file to
  `<newName>.md` when free, else 409 `conflict`. The response carries the new id.
- Existing invalid entry: structured save repairs it using the directory/file
  it already owns; raw save validates first.
- Writes are serialized inside one Host instance and use a same-directory temp
  file plus rename.

Response: `{ "ok": true, "id": "lib:dir:code-review", "skill": { /* summary */ } }`.
Validation failures return 422 `invalid_skill` with `fieldErrors`, e.g.
`{ "name": "invalid_name", "description": "missing_description" }`.

## POST /delete

```json
{ "id": "lib:dir:code-review" }
```

Removes the library directory (including resources) or flat file, or a managed
project skill inside its own project's `.dsh/skills` (`proj:` ids are
re-validated against live discovery before removal). Read-only
ids → 403 `read_only`; missing → 404 `not_found`. Response: `{ "ok": true, "id": "..." }`.

## POST /import

```json
{
  "fileName": "code-review.zip",
  "dataBase64": "UEsDB...",
  "mode": "skip",
  "scope": "project",
  "workspacePath": "D:\\code\\demo"
}
```

`fileName` must end in `.md`, `.markdown`, or `.zip`. `mode` is `skip`
(default), `overwrite`, or `rename`. `scope` selects the target: `library`
(default, `<libraryDir>`) or `project` (the managed `.dsh/skills` directory of
the registered workspace named by `workspacePath`; unknown workspace → 403).
Conflict detection is scoped to the chosen target.

- Markdown: UTF-8 text with valid frontmatter; saved as `<name>/SKILL.md`.
  (DSH flat `.md` files and `SKILL.md` files both use this format.)
- ZIP: one skill per archive, `SKILL.md` at the archive root or inside one
  enclosing directory. All files of that skill root are imported with their
  relative paths (scripts/references/assets). Stored and deflated entries are
  supported, UTF-8 or GBK names, max 200 files, max 30 MiB extracted total,
  max 10 MiB per file. Encrypted entries, symlinks, path traversal, absolute
  paths, drive/ADS colons, Windows reserved names, and multiple skill roots are
  rejected with 422 `invalid_archive` (or 413 `too_large`).
- Conflicts are detected by frontmatter name and by target directory
  `<target>/<name>` in the chosen scope:
  - `skip`: return 200 with `status: "skipped"`, `reason: "conflict"`.
  - `overwrite`: remove existing entries with the same skill name in the target
    scope, then write `<target>/<name>/`. If a different non-skill entry occupies
    that directory, return 409 `conflict` instead of deleting it.
  - `rename`: choose `<name>-2`, `<name>-3`, … free of name and path conflicts,
    rewrite the `name` field, and import under the new folder. Unknown fields
    and body are preserved.
- Non-conflicting imports keep the original `SKILL.md` text (LF, trailing
  newline). Resource files are written byte-for-byte.

Response:

```json
{
  "ok": true,
  "result": {
    "status": "imported",
    "id": "lib:dir:code-review",
    "name": "code-review",
    "filesCount": 3
  }
}
```

`status` is `imported`, `overwritten`, `renamed`, or `skipped`. `renamed` adds
`renamedFrom`. `overwritten` and `renamed` count as writes and return the new id.

## POST /clone

Copies any valid skill (read-only, library, or project) into a new bundle, preserving all resource files and the original raw frontmatter before renaming.

```json
{ "id": "ext:...", "name": "code-review-copy", "scope": "project", "workspacePath": "D:\\code\\demo" }
```

- `scope` defaults to `library` (`<libraryDir>`); `scope: "project"` clones into
  the managed `.dsh/skills` directory of the registered workspace named by
  `workspacePath` (unknown workspace → 403).
- `name` must be a valid skill name and free of name/path conflicts in the
  target scope; otherwise 422 `invalid_skill` or 409 `conflict`.
- The source `SKILL.md` gets only its `name` field rewritten when the target name differs; unknown frontmatter blocks, body, and every resource file byte are preserved. Flat sources become a bundle directory.
- Registry-only virtual skills are synthesized from `ctx.skills.get()`.
- Writes go through a hidden staging directory then a rename; failures clean up the staging directory.

Response: `{ "ok": true, "id": "lib:dir:code-review-copy", "name": "code-review-copy", "filesCount": 3, "skill": { /* summary */ } }`.

## Capabilities

The unified capability control plane across DSH and ten external engines. The full
contract (engine ids, baseline, dedupe rules, catalog shape and cell reasons) lives
in [CAPABILITIES.md](CAPABILITIES.md). Only skill metadata is stored or returned.

### GET /capabilities

Scans every engine root, reconciles the sparse policy and writes
`<storageDir>/catalog.json` for harness adapters. Response:

```json
{
  "ok": true,
  "generatedAt": "2026-12-19T00:00:00.000Z",
  "storageDir": "D:\\...\\storages\\dsh-skills-console",
  "engines": [{ "id": "dsh", "name": "DeepSeek Harness", "kind": "native" }],
  "skills": [{
    "id": "skill:code-review",
    "name": "code-review",
    "description": "Review a change for correctness.",
    "conflict": false,
    "duplicateCount": 1,
    "variants": [{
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
    }]
  }],
  "policy": { "schemaVersion": 1, "revision": 0, "updatedAt": null, "engines": {} },
  "summary": {}
}
```

- `engines` lists all 11 engine ids; every variant `engines` map has a cell for each
  of them: `{ supported, controllable, baseline, enabled, overridden, reason? }`.
- `reason` appears only when `supported` or `controllable` is false: `unsupported`,
  `not_controllable`, or `native-discovery` (native ACP engine items).
- Skill groups add `description`; each skill variant carries its own `description`,
  `valid`, `injectable`, `virtual` and (when file-backed) `path`. `duplicateCount` is
  the total number of bindings across the group's variants.
- `skills` is a grouped array; `catalog.json` uses the same variants in a
  flat array and is not itself returned here.

### POST /capabilities/toggle

```json
{ "kind": "skill", "variantId": "sk_ab12cd34ef567890", "engine": "claude-code", "enabled": false }
```

- `kind`: `skill`; `variantId`: an id returned by `GET /capabilities`;
  `engine`: one of the 11 ids; `enabled`: boolean. Malformed fields (including any
  other `kind`) → 400 `invalid_request`. Unknown variant or engine → 404 `not_found`.
- Unsupported or non-controllable cells → 400 `not_controllable`.
- Only cells that differ from their baseline are stored in `policy.json`. Toggling a
  cell back to its baseline deletes its override. `revision` is bumped once when the
  policy actually changes; toggling to the value already in effect returns
  `changed: false` without bumping it.
- Both `policy.json` and `catalog.json` are updated before the request succeeds, and
  reads/writes are serialized through one queue.

Response:

```json
{
  "ok": true,
  "changed": true,
  "policy": { "schemaVersion": 1, "revision": 1, "updatedAt": "2026-12-19T00:00:00.000Z", "engines": {} },
  "capabilities": { "generatedAt": "2026-12-19T00:00:00.000Z", "storageDir": "D:\\...", "engines": [], "skills": [], "policy": {}, "summary": {} }
}
```

`capabilities` carries the same fields as the GET response without `ok`, so clients
can replace their snapshot with it.

## GET /export?id=<id>

Returns `200`, `Content-Type: application/zip`, and
`Content-Disposition: attachment; filename="<name>.zip"`. The archive contains
one root folder `<name>/` with `SKILL.md` and all resource files (relative
paths, UTF-8 names, deflate). Symlinks and junk files (`.DS_Store`, `Thumbs.db`,
`__MACOSX`) are skipped. Flat skills export as `<name>/SKILL.md`; virtual
registry skills export a synthesized `SKILL.md`. Invalid library entries → 422
`invalid_skill`; missing → 404. Max 400 files, 50 MiB total.

## HTTP details

- GET routes: `/state`, `/detail`, `/export`, `/capabilities`.
- POST routes: `/save`, `/delete`, `/import`, `/clone`, `/capabilities/toggle`, `Content-Type: application/json`.
- Wrong method → 405 with `Allow`.
- POST with a foreign `Origin` or a cross-site `Sec-Fetch-Site` → 403 `forbidden`.
- Non-owner or unauthenticated Peer → 403 `forbidden`.
- Unexpected exceptions → 500 `internal_error` without stack details.
- A handler created without a capability service returns 503 `unavailable` for the
  two capability routes; the skill routes keep working.
