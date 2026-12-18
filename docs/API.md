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
`read_only`, `method_not_allowed`, `library_unreadable`, `internal_error`.
HTTP statuses: 400, 404, 409, 422, 415, 413, 403, 405, 500 respectively.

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
  "skills": [ /* summary items */ ],
  "counts": { "total": 3, "library": 1, "external": 2, "invalid": 0, "shadowed": 0 },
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

Create or update a library skill. Either structured fields or `rawContent`:

```json
{
  "id": null,
  "name": "code-review",
  "description": "Review a change for correctness and missing tests.",
  "whenToUse": "Before opening a pull request",
  "body": "## Steps\n\n1. Read the diff.",
  "modelInvocable": true,
  "userInvocable": true
}
```

or:

```json
{ "id": "lib:dir:code-review", "rawContent": "---\nname: code-review\n...\n---\n..." }
```

Validation: `name` matches `^[a-z0-9]+(?:-[a-z0-9]+)*$` and is not a Windows
reserved device name; `description` is non-empty; flag fields are booleans when
present. Structured saves preserve unknown top-level frontmatter blocks
(including `metadata`) from an existing valid file, while managing `name`,
`description`, `whenToUse`, `disable-model-invocation`, `user-invocable`.
`rawContent` is validated with the same rules and then saved verbatim (LF line
endings, trailing newline). Frontmatter string values are YAML double-quoted
scalars produced by JSON string serialization.

Saving rules:

- New skill: directory bundle `<libraryDir>/<name>/SKILL.md`. A same-named
  library skill or an occupied `<libraryDir>/<name>` path is a 409 `conflict`.
- Existing bundle: rewrite its `SKILL.md` in place. Changing `name` is allowed
  when no *other* library skill uses the new name; keep the directory.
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

Removes the library directory (including resources) or flat file. Read-only
ids → 403 `read_only`; missing → 404 `not_found`. Response: `{ "ok": true, "id": "..." }`.

## POST /import

```json
{
  "fileName": "code-review.zip",
  "dataBase64": "UEsDB...",
  "mode": "skip"
}
```

`fileName` must end in `.md`, `.markdown`, or `.zip`. `mode` is `skip`
(default), `overwrite`, or `rename`.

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
  `<libraryDir>/<name>`:
  - `skip`: return 200 with `status: "skipped"`, `reason: "conflict"`.
  - `overwrite`: remove existing library entries with the same skill name,
    then write `<libraryDir>/<name>/`. If a different non-skill entry occupies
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

Copies any valid skill (read-only or library) into a new library bundle, preserving all resource files and the original raw frontmatter before renaming.

```json
{ "id": "ext:...", "name": "code-review-copy" }
```

- `name` must be a valid skill name and free of name/path conflicts in `<libraryDir>`; otherwise 422 `invalid_skill` or 409 `conflict`.
- The source `SKILL.md` gets only its `name` field rewritten when the target name differs; unknown frontmatter blocks, body, and every resource file byte are preserved. Flat sources become a bundle directory.
- Registry-only virtual skills are synthesized from `ctx.skills.get()`.
- Writes go through a hidden staging directory then a rename; failures clean up the staging directory.

Response: `{ "ok": true, "id": "lib:dir:code-review-copy", "name": "code-review-copy", "filesCount": 3, "skill": { /* summary */ } }`.

## GET /export?id=<id>

Returns `200`, `Content-Type: application/zip`, and
`Content-Disposition: attachment; filename="<name>.zip"`. The archive contains
one root folder `<name>/` with `SKILL.md` and all resource files (relative
paths, UTF-8 names, deflate). Symlinks and junk files (`.DS_Store`, `Thumbs.db`,
`__MACOSX`) are skipped. Flat skills export as `<name>/SKILL.md`; virtual
registry skills export a synthesized `SKILL.md`. Invalid library entries → 422
`invalid_skill`; missing → 404. Max 400 files, 50 MiB total.

## HTTP details

- GET routes: `/state`, `/detail`, `/export`.
- POST routes: `/save`, `/delete`, `/import`, `/clone`, `Content-Type: application/json`.
- Wrong method → 405 with `Allow`.
- POST with a foreign `Origin` or a cross-site `Sec-Fetch-Site` → 403 `forbidden`.
- Non-owner or unauthenticated Peer → 403 `forbidden`.
- Unexpected exceptions → 500 `internal_error` without stack details.
