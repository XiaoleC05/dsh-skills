// Skill Console host service: discovery, library CRUD, import/export.
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  SKILL_NAME_RE,
  isReservedDeviceName,
  parseSkillDocument,
  buildSkillContent,
  renameSkillInRaw,
  normalizeRawContent,
} from './frontmatter.js';
import {
  ZipError,
  createZip,
  extractSkillArchive,
  normalizeZipEntryName,
  isJunkName,
  IMPORT_ZIP_LIMITS,
  EXPORT_ZIP_LIMITS,
} from './zip.js';

export const MAX_SKILL_FILE_BYTES = 1024 * 1024;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_RENAME_ATTEMPTS = 10000;

export class SkillConsoleError extends Error {
  constructor(status, code, message, options = {}) {
    super(message || code);
    this.name = 'SkillConsoleError';
    this.status = status;
    this.code = code;
    this.fieldErrors = options.fieldErrors && typeof options.fieldErrors === 'object' ? { ...options.fieldErrors } : {};
    if (options.details !== undefined) this.details = options.details;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function cmpStr(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normKey(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function samePath(a, b) {
  return normKey(a) === normKey(b);
}

function randomSuffix() {
  return randomBytes(8).toString('hex');
}

// Windows scanners and indexers briefly hold freshly written files and folders;
// directory renames can fail with EPERM/EACCES/EBUSY for a few milliseconds.
async function renameWithRetry(from, to, attempts = 8) {
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await fsp.rename(from, to);
      return;
    } catch (err) {
      last = err;
      if (!err || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code) || attempt === attempts - 1) throw err;
      await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
    }
  }
  throw last;
}

function mapZipError(err) {
  if (!(err instanceof ZipError)) return err;
  return new SkillConsoleError(err.code === 'too_large' ? 413 : 422, err.code, err.message, { cause: err });
}

function originFromSource(source) {
  if (source === 'project-dsh' || source === 'project-agents') return 'workspace';
  if (source === 'user-dsh' || source === 'user-agents') return 'user';
  if (source === 'bundled') return 'bundled';
  return 'other';
}

function sourcePriority(source) {
  switch (source) {
    case 'project-dsh':
      return 100;
    case 'project-agents':
      return 200;
    case 'custom':
      return 300;
    case 'user-dsh':
    case 'library':
      return 400;
    case 'user-agents':
      return 500;
    case 'bundled':
      return 600;
    default:
      return 700;
  }
}

export function encodeLibDirId(folder) {
  return 'lib:dir:' + encodeURIComponent(folder);
}

export function encodeLibFileId(file) {
  return 'lib:file:' + encodeURIComponent(file);
}

export function encodeExtId(absPath) {
  return 'ext:' + Buffer.from(absPath, 'utf8').toString('base64url');
}

export function encodeRegId(name, cwd) {
  return 'reg:' + Buffer.from(JSON.stringify({ name, cwd: cwd ?? null }), 'utf8').toString('base64url');
}

export function encodeProjDirId(root, folder) {
  return 'proj:dir:' + Buffer.from(root, 'utf8').toString('base64url') + ':' + encodeURIComponent(folder);
}

export function encodeProjFileId(root, file) {
  return 'proj:file:' + Buffer.from(root, 'utf8').toString('base64url') + ':' + encodeURIComponent(file);
}

function decodeBase64UrlStrict(part) {
  if (typeof part !== 'string' || part === '' || !/^[A-Za-z0-9_-]+$/.test(part)) return null;
  let buf;
  try {
    buf = Buffer.from(part, 'base64url');
  } catch {
    return null;
  }
  if (buf.toString('base64url') !== part) return null;
  return buf;
}

function validLibSegment(seg, isDir) {
  if (typeof seg !== 'string' || seg === '' || seg === '.' || seg === '..') return false;
  if (/[/\\:\u0000-\u001f\u007f]/.test(seg)) return false;
  if (seg.startsWith('.')) return false;
  if (seg === 'Thumbs.db' || seg === '__MACOSX') return false;
  if (isReservedDeviceName(seg)) return false;
  if (!isDir) {
    if (!/\.md$/i.test(seg)) return false;
    if (seg.length <= 3) return false;
  }
  return true;
}

function invalidId(message = 'Invalid skill id') {
  return new SkillConsoleError(400, 'invalid_id', message);
}

/** Decode an id from the wire. Never resolves anything on disk. */
export function parseSkillId(id) {
  if (typeof id !== 'string' || id === '') throw invalidId('Missing skill id');
  if (id.startsWith('lib:dir:') || id.startsWith('lib:file:')) {
    const isDir = id.startsWith('lib:dir:');
    const raw = id.slice(isDir ? 8 : 9);
    let seg;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      throw invalidId('Malformed library id');
    }
    if (raw === '' || !validLibSegment(seg, isDir)) throw invalidId('Invalid library id');
    let canonical;
    try {
      canonical = encodeURIComponent(seg);
    } catch {
      throw invalidId('Malformed library id');
    }
    if (canonical !== raw) throw invalidId('Library id is not canonically URL-encoded');
    return isDir ? { kind: 'lib-dir', folder: seg } : { kind: 'lib-file', file: seg };
  }
  if (id.startsWith('ext:')) {
    const buf = decodeBase64UrlStrict(id.slice(4));
    if (!buf) throw invalidId('Malformed external skill id');
    let value;
    try {
      value = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw invalidId('Malformed external skill id');
    }
    if (value === '' || value.includes('\u0000') || !path.isAbsolute(value)) throw invalidId('Malformed external skill id');
    return { kind: 'ext', path: value };
  }
  if (id.startsWith('reg:')) {
    const buf = decodeBase64UrlStrict(id.slice(4));
    if (!buf) throw invalidId('Malformed registry skill id');
    let obj;
    try {
      obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
    } catch {
      throw invalidId('Malformed registry skill id');
    }
    if (!isPlainObject(obj) || typeof obj.name !== 'string' || obj.name === '') throw invalidId('Malformed registry skill id');
    if (obj.cwd !== undefined && obj.cwd !== null && typeof obj.cwd !== 'string') throw invalidId('Malformed registry skill id');
    return { kind: 'reg', name: obj.name, cwd: obj.cwd ?? null };
  }
  if (id.startsWith('proj:dir:') || id.startsWith('proj:file:')) {
    const isDir = id.startsWith('proj:dir:');
    const rest = id.slice(isDir ? 9 : 10);
    const sep = rest.indexOf(':');
    if (sep <= 0) throw invalidId('Malformed project skill id');
    const buf = decodeBase64UrlStrict(rest.slice(0, sep));
    if (!buf) throw invalidId('Malformed project skill id');
    let root;
    try {
      root = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw invalidId('Malformed project skill id');
    }
    if (root === '' || root.includes('\u0000') || !path.isAbsolute(root)) throw invalidId('Malformed project skill id');
    const raw = rest.slice(sep + 1);
    let seg;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      throw invalidId('Malformed project skill id');
    }
    if (raw === '' || !validLibSegment(seg, isDir)) throw invalidId('Invalid project skill id');
    let canonical;
    try {
      canonical = encodeURIComponent(seg);
    } catch {
      throw invalidId('Malformed project skill id');
    }
    if (canonical !== raw) throw invalidId('Project skill id is not canonically URL-encoded');
    return isDir ? { kind: 'proj-dir', root, folder: seg } : { kind: 'proj-file', root, file: seg };
  }
  throw invalidId('Unknown skill id');
}

function decodeImportBase64(dataBase64) {
  if (typeof dataBase64 !== 'string') throw new SkillConsoleError(400, 'invalid_request', 'dataBase64 must be a base64 string');
  const cleaned = dataBase64.replace(/[\r\n\t ]/g, '');
  if (cleaned === '') throw new SkillConsoleError(400, 'invalid_request', 'dataBase64 is empty');
  if (cleaned.length % 4 !== 0) throw new SkillConsoleError(400, 'invalid_request', 'dataBase64 has an invalid length');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) throw new SkillConsoleError(400, 'invalid_request', 'dataBase64 is not valid base64');
  const pad = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const decodedLen = (cleaned.length / 4) * 3 - pad;
  if (decodedLen > MAX_IMPORT_BYTES) throw new SkillConsoleError(413, 'too_large', 'The imported file exceeds 10 MiB');
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length !== decodedLen) throw new SkillConsoleError(400, 'invalid_request', 'dataBase64 is not valid base64');
  if (buf.length > MAX_IMPORT_BYTES) throw new SkillConsoleError(413, 'too_large', 'The imported file exceeds 10 MiB');
  return buf;
}

function validationMessage(fieldErrors) {
  const parts = [];
  if (fieldErrors.name) parts.push(`name: ${fieldErrors.name}`);
  if (fieldErrors.description) parts.push(`description: ${fieldErrors.description}`);
  for (const [k, v] of Object.entries(fieldErrors)) {
    if (k !== 'name' && k !== 'description') parts.push(`${k}: ${v}`);
  }
  return `Invalid skill (${parts.join(', ') || 'validation failed'})`;
}

export class SkillConsoleService {
  constructor(options = {}) {
    if (!options || typeof options.libraryDir !== 'string' || options.libraryDir.trim() === '') {
      throw new TypeError('SkillConsoleService requires a libraryDir');
    }
    this.libraryDir = path.resolve(options.libraryDir);
    this.agentsHome = typeof options.agentsHome === 'string' && options.agentsHome.trim() !== '' ? path.resolve(options.agentsHome) : null;
    this.bundledSkillDir =
      typeof options.bundledSkillDir === 'string' && options.bundledSkillDir.trim() !== '' ? path.resolve(options.bundledSkillDir) : null;
    this.getWorkspaces = typeof options.getWorkspaces === 'function' ? options.getWorkspaces : () => [];
    this.getRegistrySkills = typeof options.getRegistrySkills === 'function' ? options.getRegistrySkills : null;
    this.getRegistrySkill = typeof options.getRegistrySkill === 'function' ? options.getRegistrySkill : null;
    this.logger = options.logger || null;
    this._writeQueue = Promise.resolve();
  }

  // ---------------------------------------------------------------- plumbing

  _enqueue(fn) {
    const run = this._writeQueue.then(fn);
    this._writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async _run(fn) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof SkillConsoleError) throw err;
      if (err instanceof ZipError) throw mapZipError(err);
      throw new SkillConsoleError(500, 'internal_error', 'Internal server error', { cause: err });
    }
  }

  async _exists(p) {
    try {
      await fsp.lstat(p);
      return true;
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return false;
      throw err;
    }
  }

  async _pathKeys(p) {
    const keys = new Set();
    keys.add(normKey(p));
    try {
      keys.add(normKey(await fsp.realpath(p)));
    } catch {
      /* missing path: lexical key only */
    }
    return keys;
  }

  async _ensureLibraryDir() {
    try {
      await fsp.mkdir(this.libraryDir, { recursive: true });
    } catch (err) {
      throw new SkillConsoleError(500, 'library_unreadable', `The skill library directory is not usable: ${this.libraryDir}`);
    }
  }

  async _ensureDir(dir) {
    try {
      await fsp.mkdir(dir, { recursive: true });
    } catch {
      throw new SkillConsoleError(500, 'library_unreadable', `The target skill directory is not usable: ${dir}`);
    }
  }

  // ---------------------------------------------------------------- entries

  _summary(e) {
    return {
      id: e.id,
      name: e.name,
      description: e.description,
      whenToUse: e.whenToUse,
      modelInvocable: e.modelInvocable,
      userInvocable: e.userInvocable,
      source: e.source,
      origin: e.origin,
      editable: e.editable,
      readOnly: e.readOnly,
      valid: e.valid,
      errors: [...e.errors],
      path: e.path,
      workspace: e.workspace ? { path: e.workspace.path, title: e.workspace.title } : null,
      kind: e.kind,
      shadowedBy: e.shadowedBy ? { ...e.shadowedBy } : null,
      duplicateInLibrary: !!e.duplicateInLibrary,
    };
  }

  _invalidLibraryEntry(fields) {
    const { folder = null, file = null, mtime = null, symlink = false, absDir = null, absFile = null, ...rest } = fields;
    return {
      description: '',
      whenToUse: '',
      modelInvocable: true,
      userInvocable: true,
      source: 'library',
      origin: 'library',
      editable: true,
      readOnly: false,
      valid: false,
      errors: ['invalid_frontmatter'],
      workspace: null,
      shadowedBy: null,
      duplicateInLibrary: false,
      ...rest,
      _slot: 'library',
      _raw: rest.raw,
      _doc: undefined,
      _mtime: mtime,
      _symlink: !!symlink,
      _absDir: absDir,
      _absFile: absFile,
      _folder: folder,
      _file: file,
      _priority: 400,
      _sourceKind: 'library',
    };
  }

  _docLibraryEntry({ id, kind, folder, file, absDir, absFile, raw, doc, mtime }) {
    const valid = doc.errors.length === 0;
    return {
      id,
      name: doc.name || (kind === 'bundle' ? folder : file.replace(/\.md$/i, '')),
      description: doc.description || '',
      whenToUse: doc.whenToUse || '',
      modelInvocable: doc.modelInvocable !== false,
      userInvocable: doc.userInvocable !== false,
      source: 'library',
      origin: 'library',
      editable: true,
      readOnly: false,
      valid,
      errors: valid ? [] : [...doc.errors],
      path: absFile,
      workspace: null,
      kind,
      shadowedBy: null,
      duplicateInLibrary: false,
      _slot: 'library',
      _absFile: absFile,
      _absDir: absDir,
      _folder: folder,
      _file: file,
      _raw: raw,
      _doc: doc,
      _mtime: mtime ? mtime.toISOString() : null,
      _symlink: false,
      _priority: 400,
      _sourceKind: 'library',
    };
  }

  async _scanLibrary() {
    let dirents;
    try {
      dirents = await fsp.readdir(this.libraryDir, { withFileTypes: true });
    } catch (err) {
      if (err && err.code === 'ENOENT') return [];
      throw new SkillConsoleError(500, 'library_unreadable', `The skill library is not readable: ${this.libraryDir}`);
    }
    dirents.sort((a, b) => cmpStr(a.name, b.name));
    const entries = [];
    const unreadable = (what) => new SkillConsoleError(500, 'library_unreadable', `Cannot read library entry: ${what}`);
    for (const d of dirents) {
      const name = d.name;
      if (name.startsWith('.') || isJunkName(name)) continue;
      const abs = path.join(this.libraryDir, name);
      if (d.isSymbolicLink()) {
        const isFlat = /\.md$/i.test(name) && name.length > 3;
        entries.push(
          isFlat
            ? this._invalidLibraryEntry({
                id: encodeLibFileId(name),
                name: name.replace(/\.md$/i, ''),
                kind: 'flat',
                folder: null,
                file: name,
                absDir: null,
                absFile: abs,
                path: abs,
                errors: ['symlink_not_allowed'],
                symlink: true,
              })
            : this._invalidLibraryEntry({
                id: encodeLibDirId(name),
                name,
                kind: 'bundle',
                folder: name,
                file: null,
                absDir: abs,
                absFile: path.join(abs, 'SKILL.md'),
                path: path.join(abs, 'SKILL.md'),
                errors: ['symlink_not_allowed'],
                symlink: true,
              }),
        );
        continue;
      }
      if (d.isDirectory()) {
        const folder = name;
        const skillPath = path.join(abs, 'SKILL.md');
        let st = null;
        try {
          st = await fsp.lstat(skillPath);
        } catch (err) {
          if (err && err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw unreadable(folder);
        }
        if (!st) {
          entries.push(
            this._invalidLibraryEntry({
              id: encodeLibDirId(folder),
              name: folder,
              kind: 'bundle',
              folder,
              file: null,
              absDir: abs,
              absFile: skillPath,
              path: skillPath,
              errors: ['missing_frontmatter'],
            }),
          );
          continue;
        }
        if (st.isSymbolicLink() || !st.isFile()) {
          entries.push(
            this._invalidLibraryEntry({
              id: encodeLibDirId(folder),
              name: folder,
              kind: 'bundle',
              folder,
              file: null,
              absDir: abs,
              absFile: skillPath,
              path: skillPath,
              errors: [st.isSymbolicLink() ? 'symlink_not_allowed' : 'invalid_frontmatter'],
              mtime: st.mtime ? st.mtime.toISOString() : null,
            }),
          );
          continue;
        }
        if (st.size > MAX_SKILL_FILE_BYTES) {
          entries.push(
            this._invalidLibraryEntry({
              id: encodeLibDirId(folder),
              name: folder,
              kind: 'bundle',
              folder,
              file: null,
              absDir: abs,
              absFile: skillPath,
              path: skillPath,
              errors: ['invalid_frontmatter'],
              mtime: st.mtime ? st.mtime.toISOString() : null,
            }),
          );
          continue;
        }
        let raw;
        try {
          raw = await fsp.readFile(skillPath, 'utf8');
        } catch {
          entries.push(
            this._invalidLibraryEntry({
              id: encodeLibDirId(folder),
              name: folder,
              kind: 'bundle',
              folder,
              file: null,
              absDir: abs,
              absFile: skillPath,
              path: skillPath,
              errors: ['invalid_frontmatter'],
              mtime: st.mtime ? st.mtime.toISOString() : null,
            }),
          );
          continue;
        }
        const doc = parseSkillDocument(raw, { fallbackName: folder });
        entries.push(
          this._docLibraryEntry({ id: encodeLibDirId(folder), kind: 'bundle', folder, file: null, absDir: abs, absFile: skillPath, raw, doc, mtime: st.mtime }),
        );
        continue;
      }
      if (d.isFile() && /\.md$/i.test(name) && name.length > 3) {
        let st;
        try {
          st = await fsp.lstat(abs);
        } catch {
          continue;
        }
        const fallbackName = name.replace(/\.md$/i, '');
        const base = {
          id: encodeLibFileId(name),
          kind: 'flat',
          folder: null,
          file: name,
          absDir: null,
          absFile: abs,
          path: abs,
        };
        if (!st.isFile()) continue;
        if (st.size > MAX_SKILL_FILE_BYTES) {
          entries.push(this._invalidLibraryEntry({ ...base, name: fallbackName, errors: ['invalid_frontmatter'], mtime: st.mtime ? st.mtime.toISOString() : null }));
          continue;
        }
        let raw;
        try {
          raw = await fsp.readFile(abs, 'utf8');
        } catch {
          entries.push(this._invalidLibraryEntry({ ...base, name: fallbackName, errors: ['invalid_frontmatter'], mtime: st.mtime ? st.mtime.toISOString() : null }));
          continue;
        }
        const doc = parseSkillDocument(raw, { fallbackName });
        entries.push(this._docLibraryEntry({ ...base, raw, doc, mtime: st.mtime }));
      }
    }
    return entries;
  }

  async _scanReadonlyRoot(rootDir, meta) {
    let dirents;
    try {
      dirents = await fsp.readdir(rootDir, { withFileTypes: true });
    } catch {
      return [];
    }
    dirents.sort((a, b) => cmpStr(a.name, b.name));
    const out = [];
    for (const d of dirents) {
      const name = d.name;
      if (name.startsWith('.') || isJunkName(name)) continue;
      if (d.isSymbolicLink()) continue;
      let kind, absFile, absDir, fallback;
      if (d.isDirectory()) {
        kind = 'bundle';
        absDir = path.join(rootDir, name);
        absFile = path.join(absDir, 'SKILL.md');
        fallback = name;
      } else if (d.isFile() && /\.md$/i.test(name) && name.length > 3) {
        kind = 'flat';
        absDir = null;
        absFile = path.join(rootDir, name);
        fallback = name.replace(/\.md$/i, '');
      } else {
        continue;
      }
      let st;
      try {
        st = await fsp.lstat(absFile);
      } catch {
        continue;
      }
      if (!st.isFile() || st.size > MAX_SKILL_FILE_BYTES) continue;
      let raw;
      try {
        raw = await fsp.readFile(absFile, 'utf8');
      } catch {
        continue;
      }
      const doc = parseSkillDocument(raw, { fallbackName: fallback });
      if (!doc.valid) continue;
      out.push({
        id: encodeExtId(absFile),
        name: doc.name,
        description: doc.description,
        whenToUse: doc.whenToUse,
        modelInvocable: doc.modelInvocable !== false,
        userInvocable: doc.userInvocable !== false,
        source: meta.source,
        origin: meta.origin,
        editable: false,
        readOnly: true,
        valid: true,
        errors: [],
        path: absFile,
        workspace: meta.workspace ?? null,
        kind,
        shadowedBy: null,
        duplicateInLibrary: false,
        _slot: 'external',
        _absFile: absFile,
        _absDir: absDir,
        _folder: kind === 'bundle' ? name : null,
        _file: kind === 'flat' ? name : null,
        _raw: raw,
        _doc: doc,
        _mtime: st.mtime ? st.mtime.toISOString() : null,
        _symlink: false,
        _priority: meta.priority,
        _sourceKind: meta.source,
        _workspaceIndex: meta.workspaceIndex ?? -1,
        _scopeKey: meta.scopeKey ?? null,
      });
    }
    return out;
  }

  async _findProjectRoot(wsPath) {
    let dir = path.resolve(wsPath);
    for (;;) {
      try {
        await fsp.lstat(path.join(dir, '.git'));
        return dir;
      } catch {
        /* keep walking up */
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return path.resolve(wsPath);
  }

  /** Resolve and validate the managed `.dsh/skills` directory of a registered workspace. */
  async _projectSkillsDirForWorkspace(workspacePath) {
    if (typeof workspacePath !== 'string' || workspacePath.trim() === '') {
      throw new SkillConsoleError(400, 'invalid_request', '"workspacePath" is required for project skills');
    }
    const workspaces = await this._safeWorkspaces();
    const found = workspaces.find((w) => samePath(w.path, workspacePath));
    if (!found) {
      throw new SkillConsoleError(403, 'forbidden', 'The workspace is not registered with this DSH host');
    }
    let root;
    try {
      root = await this._findProjectRoot(found.path);
    } catch {
      root = path.resolve(found.path);
    }
    return { root, skillsDir: path.join(root, '.dsh', 'skills'), workspace: { path: found.path, title: found.title || path.basename(path.resolve(found.path)) } };
  }

  /** Managed project skills are listed like the library: invalid entries stay visible and repairable. */
  async _scanProjectRoot(rootDir, meta) {
    let dirents;
    try {
      dirents = await fsp.readdir(rootDir, { withFileTypes: true });
    } catch {
      return [];
    }
    dirents.sort((a, b) => cmpStr(a.name, b.name));
    const out = [];
    const baseFields = {
      description: '',
      whenToUse: '',
      modelInvocable: true,
      userInvocable: true,
      source: meta.source,
      origin: 'workspace',
      editable: true,
      readOnly: false,
      workspace: meta.workspace ?? null,
      shadowedBy: null,
      duplicateInLibrary: false,
      _slot: 'project',
      _projectRoot: rootDir,
      _symlink: false,
      _priority: meta.priority,
      _sourceKind: meta.source,
      _workspaceIndex: meta.workspaceIndex ?? -1,
      _scopeKey: meta.scopeKey ?? null,
    };
    const invalidEntry = (fields, errors, extra = {}) => ({
      ...baseFields,
      description: '',
      whenToUse: '',
      valid: false,
      errors: [...errors],
      ...fields,
      ...extra,
      _raw: extra.raw,
      _doc: undefined,
    });
    for (const d of dirents) {
      const name = d.name;
      if (name.startsWith('.') || isJunkName(name)) continue;
      const abs = path.join(rootDir, name);
      if (d.isSymbolicLink()) {
        out.push(
          invalidEntry(
            { id: encodeProjDirId(rootDir, name), name, kind: 'bundle', _folder: name, _file: null, _absDir: abs, _absFile: path.join(abs, 'SKILL.md'), path: path.join(abs, 'SKILL.md') },
            ['symlink_not_allowed'],
            { symlink: true },
          ),
        );
        continue;
      }
      if (d.isDirectory()) {
        const folder = name;
        const skillPath = path.join(abs, 'SKILL.md');
        let st = null;
        try {
          st = await fsp.lstat(skillPath);
        } catch (err) {
          if (err && err.code !== 'ENOENT' && err.code !== 'ENOTDIR') continue;
        }
        if (!st) {
          out.push(
            invalidEntry(
              { id: encodeProjDirId(rootDir, folder), name: folder, kind: 'bundle', _folder: folder, _file: null, _absDir: abs, _absFile: skillPath, path: skillPath },
              ['missing_frontmatter'],
            ),
          );
          continue;
        }
        if (st.isSymbolicLink() || !st.isFile()) {
          out.push(
            invalidEntry(
              { id: encodeProjDirId(rootDir, folder), name: folder, kind: 'bundle', _folder: folder, _file: null, _absDir: abs, _absFile: skillPath, path: skillPath },
              [st.isSymbolicLink() ? 'symlink_not_allowed' : 'invalid_frontmatter'],
              { mtime: st.mtime ? st.mtime.toISOString() : null },
            ),
          );
          continue;
        }
        if (st.size > MAX_SKILL_FILE_BYTES) {
          out.push(
            invalidEntry(
              { id: encodeProjDirId(rootDir, folder), name: folder, kind: 'bundle', _folder: folder, _file: null, _absDir: abs, _absFile: skillPath, path: skillPath },
              ['invalid_frontmatter'],
              { mtime: st.mtime ? st.mtime.toISOString() : null },
            ),
          );
          continue;
        }
        let raw;
        try {
          raw = await fsp.readFile(skillPath, 'utf8');
        } catch {
          out.push(
            invalidEntry(
              { id: encodeProjDirId(rootDir, folder), name: folder, kind: 'bundle', _folder: folder, _file: null, _absDir: abs, _absFile: skillPath, path: skillPath },
              ['invalid_frontmatter'],
              { mtime: st.mtime ? st.mtime.toISOString() : null },
            ),
          );
          continue;
        }
        const doc = parseSkillDocument(raw, { fallbackName: folder });
        const valid = doc.errors.length === 0;
        out.push({
          ...baseFields,
          id: encodeProjDirId(rootDir, folder),
          name: doc.name || folder,
          description: doc.description || '',
          whenToUse: doc.whenToUse || '',
          modelInvocable: doc.modelInvocable !== false,
          userInvocable: doc.userInvocable !== false,
          valid,
          errors: valid ? [] : [...doc.errors],
          path: skillPath,
          kind: 'bundle',
          _folder: folder,
          _file: null,
          _absDir: abs,
          _absFile: skillPath,
          _raw: raw,
          _doc: doc,
          _mtime: st.mtime ? st.mtime.toISOString() : null,
        });
        continue;
      }
      if (d.isFile() && /\.md$/i.test(name) && name.length > 3) {
        let st;
        try {
          st = await fsp.lstat(abs);
        } catch {
          continue;
        }
        const fallbackName = name.replace(/\.md$/i, '');
        const base = { id: encodeProjFileId(rootDir, name), kind: 'flat', _folder: null, _file: name, _absDir: null, _absFile: abs, path: abs };
        if (!st.isFile()) continue;
        if (st.size > MAX_SKILL_FILE_BYTES) {
          out.push(invalidEntry({ ...base, name: fallbackName }, ['invalid_frontmatter'], { mtime: st.mtime ? st.mtime.toISOString() : null }));
          continue;
        }
        let raw;
        try {
          raw = await fsp.readFile(abs, 'utf8');
        } catch {
          out.push(invalidEntry({ ...base, name: fallbackName }, ['invalid_frontmatter'], { mtime: st.mtime ? st.mtime.toISOString() : null }));
          continue;
        }
        const doc = parseSkillDocument(raw, { fallbackName });
        const valid = doc.errors.length === 0;
        out.push({
          ...baseFields,
          ...base,
          name: doc.name || fallbackName,
          description: doc.description || '',
          whenToUse: doc.whenToUse || '',
          modelInvocable: doc.modelInvocable !== false,
          userInvocable: doc.userInvocable !== false,
          valid,
          errors: valid ? [] : [...doc.errors],
          _raw: raw,
          _doc: doc,
          _mtime: st.mtime ? st.mtime.toISOString() : null,
        });
      }
    }
    return out;
  }

  async _safeWorkspaces() {
    let list;
    try {
      list = await this.getWorkspaces();
    } catch {
      return [];
    }
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const w of list) {
      if (w && typeof w.path === 'string' && w.path.trim() !== '') {
        out.push({ path: w.path, title: typeof w.title === 'string' ? w.title : '' });
      }
    }
    return out;
  }

  async _discoverExternal(workspaces) {
    const entries = [];
    const seenRootDirs = new Set();
    const seenFiles = new Set();
    for (let idx = 0; idx < workspaces.length; idx++) {
      const ws = workspaces[idx];
      let root;
      try {
        root = await this._findProjectRoot(ws.path);
      } catch {
        root = path.resolve(ws.path);
      }
      const scopeKey = normKey(root);
      const wsInfo = { path: ws.path, title: ws.title || path.basename(path.resolve(ws.path)) };
      // `.dsh/skills` is the managed project scope: editable, isolated to this project.
      const dshDir = path.join(root, '.dsh', 'skills');
      const dshKey = normKey(dshDir);
      if (!seenRootDirs.has(dshKey)) {
        seenRootDirs.add(dshKey);
        const list = await this._scanProjectRoot(dshDir, {
          source: 'project-dsh',
          workspace: wsInfo,
          workspaceIndex: idx,
          priority: 100,
          scopeKey,
        });
        for (const e of list) {
          const fk = normKey(e._absFile);
          if (seenFiles.has(fk)) continue;
          seenFiles.add(fk);
          entries.push(e);
        }
      }
      const agentsDir = path.join(root, '.agents', 'skills');
      const agentsKey = normKey(agentsDir);
      if (!seenRootDirs.has(agentsKey)) {
        seenRootDirs.add(agentsKey);
        const list = await this._scanReadonlyRoot(agentsDir, {
          source: 'project-agents',
          origin: 'workspace',
          workspace: wsInfo,
          workspaceIndex: idx,
          priority: 200,
          scopeKey,
        });
        for (const e of list) {
          const fk = normKey(e._absFile);
          if (seenFiles.has(fk)) continue;
          seenFiles.add(fk);
          entries.push(e);
        }
      }
    }
    if (this.agentsHome) {
      const list = await this._scanReadonlyRoot(path.join(this.agentsHome, 'skills'), {
        source: 'user-agents',
        origin: 'user',
        workspace: null,
        workspaceIndex: -1,
        priority: 500,
        scopeKey: null,
      });
      for (const e of list) {
        const fk = normKey(e._absFile);
        if (seenFiles.has(fk)) continue;
        seenFiles.add(fk);
        entries.push(e);
      }
    }
    if (this.bundledSkillDir) {
      const list = await this._scanReadonlyRoot(this.bundledSkillDir, {
        source: 'bundled',
        origin: 'bundled',
        workspace: null,
        workspaceIndex: -1,
        priority: 600,
        scopeKey: null,
      });
      for (const e of list) {
        const fk = normKey(e._absFile);
        if (seenFiles.has(fk)) continue;
        seenFiles.add(fk);
        entries.push(e);
      }
    }
    return entries;
  }

  _registryEntry(s, ws, wsIndex, scopeKey) {
    const cwd = ws.path;
    const workspace = { path: cwd, title: ws.title || path.basename(path.resolve(cwd)) };
    const source = typeof s.source === 'string' && s.source !== '' ? s.source : 'runtime';
    const origin = originFromSource(source);
    const inv = isPlainObject(s.invocation) ? s.invocation : {};
    const modelInvocable = inv.modelInvocable !== undefined ? !!inv.modelInvocable : s.modelInvocable !== false;
    const userInvocable = inv.userInvocable !== undefined ? !!inv.userInvocable : s.userInvocable !== false;
    return {
      id: encodeRegId(s.name, cwd),
      name: s.name,
      description: typeof s.description === 'string' ? s.description : '',
      whenToUse: typeof s.whenToUse === 'string' ? s.whenToUse : '',
      modelInvocable,
      userInvocable,
      source,
      origin,
      editable: false,
      readOnly: true,
      valid: true,
      errors: [],
      path: typeof s.path === 'string' && s.path !== '' ? s.path : null,
      workspace,
      kind: 'virtual',
      shadowedBy: null,
      duplicateInLibrary: false,
      _slot: 'registry',
      _absFile: null,
      _absDir: null,
      _folder: null,
      _file: null,
      _raw: undefined,
      _doc: undefined,
      _mtime: null,
      _symlink: false,
      _priority: sourcePriority(source),
      _sourceKind: source,
      _workspaceIndex: wsIndex,
      _scopeKey: source === 'project-dsh' || source === 'project-agents' ? scopeKey : null,
    };
  }

  async _collectRegistry(workspaces, scannedEntries) {
    if (typeof this.getRegistrySkills !== 'function') return [];
    const scannedKeys = new Set();
    for (const e of scannedEntries) {
      if (!e._absFile) continue;
      for (const k of await this._pathKeys(e._absFile)) scannedKeys.add(k);
    }
    const rootKeys = [];
    for (const ws of workspaces) {
      let root;
      try {
        root = await this._findProjectRoot(ws.path);
      } catch {
        root = path.resolve(ws.path);
      }
      rootKeys.push(normKey(root));
    }
    const out = [];
    const seenNames = new Set();
    for (let i = 0; i < workspaces.length; i++) {
      const ws = workspaces[i];
      let snap;
      try {
        snap = await this.getRegistrySkills(ws.path);
      } catch {
        continue;
      }
      const list = snap && Array.isArray(snap.skills) ? snap.skills : Array.isArray(snap) ? snap : null;
      if (!list) continue;
      for (const s of list) {
        if (!s || typeof s.name !== 'string' || s.name === '') continue;
        if (typeof s.path === 'string' && s.path !== '') {
          let skip = false;
          for (const k of await this._pathKeys(s.path)) {
            if (scannedKeys.has(k)) {
              skip = true;
              break;
            }
          }
          if (skip) continue;
        }
        if (seenNames.has(s.name)) continue;
        seenNames.add(s.name);
        out.push(this._registryEntry(s, ws, i, rootKeys[i]));
      }
    }
    return out;
  }

  async _discoverAll(workspaces = null) {
    const wsList = workspaces || (await this._safeWorkspaces());
    const library = await this._scanLibrary();
    const external = await this._discoverExternal(wsList);
    const registry = await this._collectRegistry(wsList, [...library, ...external]);
    const all = [...library, ...external, ...registry];
    all.forEach((e, i) => {
      e._order = i;
    });
    this._computeRelations(all);
    return all;
  }

  _outranks(o, e) {
    const eWs = e.workspace ? e.workspace.path : null;
    const oWs = o.workspace ? o.workspace.path : null;
    if (eWs != null && oWs != null && !samePath(oWs, eWs)) {
      if (!(e._scopeKey && o._scopeKey && e._scopeKey === o._scopeKey)) return false;
    }
    return o._priority < e._priority;
  }

  _computeRelations(entries) {
    const byName = new Map();
    for (const e of entries) {
      if (!e.name) continue;
      let arr = byName.get(e.name);
      if (!arr) byName.set(e.name, (arr = []));
      arr.push(e);
    }
    const libCounts = new Map();
    for (const e of entries) {
      if (e.source !== 'library') continue;
      libCounts.set(e.name, (libCounts.get(e.name) || 0) + 1);
    }
    for (const e of entries) {
      e.duplicateInLibrary = e.source === 'library' && (libCounts.get(e.name) || 0) > 1;
      e.shadowedBy = null;
    }
    for (const e of entries) {
      if (!e.valid) continue;
      const group = byName.get(e.name) || [];
      let best = null;
      for (const o of group) {
        if (o === e || !o.valid) continue;
        if (!this._outranks(o, e)) continue;
        if (!best || o._priority < best._priority || (o._priority === best._priority && o._order < best._order)) best = o;
      }
      if (best) {
        e.shadowedBy = {
          name: best.name,
          source: best.source,
          workspace: best.workspace ? { path: best.workspace.path, title: best.workspace.title } : null,
        };
      }
    }
  }

  _matchEntry(entry, parsed) {
    if (parsed.kind === 'lib-dir') {
      return entry._slot === 'library' && entry.kind === 'bundle' && entry._folder === parsed.folder && !entry._file;
    }
    if (parsed.kind === 'lib-file') {
      return entry._slot === 'library' && entry.kind === 'flat' && entry._file === parsed.file;
    }
    if (parsed.kind === 'proj-dir') {
      return entry._slot === 'project' && entry.kind === 'bundle' && entry._folder === parsed.folder && !entry._file && Boolean(entry._projectRoot) && samePath(entry._projectRoot, parsed.root);
    }
    if (parsed.kind === 'proj-file') {
      return entry._slot === 'project' && entry.kind === 'flat' && entry._file === parsed.file && Boolean(entry._projectRoot) && samePath(entry._projectRoot, parsed.root);
    }
    if (parsed.kind === 'ext') {
      return entry._slot === 'external' && !!entry._absFile && normKey(entry._absFile) === normKey(parsed.path);
    }
    return false;
  }

  // ---------------------------------------------------------------- reads

  async getState() {
    return this._run(async () => {
      const workspaces = await this._safeWorkspaces();
      const entries = await this._discoverAll(workspaces);
      const skills = entries.map((e) => this._summary(e));
      skills.sort((a, b) => {
        const al = a.source === 'library' ? 0 : 1;
        const bl = b.source === 'library' ? 0 : 1;
        if (al !== bl) return al - bl;
        return cmpStr(a.name.toLowerCase(), b.name.toLowerCase()) || cmpStr(a.name, b.name) || cmpStr(a.source, b.source) || cmpStr(a.id, b.id);
      });
      const projectCount = skills.filter((s) => s.source === 'project-dsh' || s.source === 'project-agents').length;
      const counts = {
        total: skills.length,
        library: skills.filter((s) => s.source === 'library').length,
        project: projectCount,
        external: skills.filter((s) => s.source !== 'library' && s.source !== 'project-dsh' && s.source !== 'project-agents').length,
        invalid: skills.filter((s) => !s.valid).length,
        shadowed: skills.filter((s) => s.shadowedBy !== null).length,
      };
      return {
        generatedAt: new Date().toISOString(),
        libraryDir: this.libraryDir,
        workspaces: workspaces.map((w) => ({ path: w.path, title: w.title })),
        skills,
        counts,
        capabilities: { canEdit: true, canImport: true, canExport: true, maxImportBytes: MAX_IMPORT_BYTES },
      };
    });
  }

  async _walkBundle(absDir, { withData = false, maxFiles = Infinity, maxTotalSize = Infinity } = {}) {
    const out = [];
    let total = 0;
    const walk = async (dirAbs, relBase, isRoot) => {
      let dirents;
      try {
        dirents = await fsp.readdir(dirAbs, { withFileTypes: true });
      } catch (err) {
        if (isRoot) throw err;
        return;
      }
      dirents.sort((a, b) => cmpStr(a.name, b.name));
      for (const d of dirents) {
        const name = d.name;
        if (isJunkName(name)) continue;
        const rel = relBase ? `${relBase}/${name}` : name;
        const abs = path.join(dirAbs, name);
        if (d.isSymbolicLink()) continue;
        if (d.isDirectory()) {
          await walk(abs, rel, false);
          continue;
        }
        if (!d.isFile()) continue;
        let st;
        try {
          st = await fsp.lstat(abs);
        } catch {
          continue;
        }
        if (!st.isFile() || st.isSymbolicLink()) continue;
        if (out.length + 1 > maxFiles) {
          throw new SkillConsoleError(413, 'too_large', `Skill has too many files to export (max ${maxFiles})`);
        }
        total += st.size;
        if (total > maxTotalSize) throw new SkillConsoleError(413, 'too_large', 'Skill is too large to export (max 50 MiB)');
        let data;
        if (withData) {
          try {
            data = await fsp.readFile(abs);
          } catch (err) {
            if (err && err.code === 'ENOENT') continue;
            throw err;
          }
        }
        out.push({ path: rel, size: st.size, ...(withData ? { data } : {}) });
      }
    };
    await walk(absDir, '', true);
    out.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : cmpStr(a.path, b.path)));
    return out;
  }

  async _listBundleFiles(absDir) {
    return this._walkBundle(absDir, {});
  }

  async _buildDetail(entry) {
    const detail = this._summary(entry);
    detail.body = '';
    detail.raw = '';
    let files = [];
    let updatedAt = entry._mtime ?? null;
    if (entry.kind === 'bundle') {
      if (entry._doc) {
        detail.raw = entry._raw ?? '';
        detail.body = entry._doc.body ?? '';
      }
      try {
        const list = await this._listBundleFiles(entry._absDir);
        files = list.map((f) => ({ path: f.path, size: f.size }));
      } catch {
        files = [];
      }
      if (!entry._doc && !updatedAt) {
        try {
          const st = await fsp.lstat(entry._absDir);
          updatedAt = st.mtime ? st.mtime.toISOString() : null;
        } catch {
          updatedAt = null;
        }
      }
    } else if (entry.kind === 'flat') {
      if (entry._doc) {
        detail.raw = entry._raw ?? '';
        detail.body = entry._doc.body ?? '';
      }
      files = [{ path: 'SKILL.md', size: Buffer.byteLength(detail.raw, 'utf8') }];
    }
    detail.files = files;
    detail.updatedAt = updatedAt;
    return detail;
  }

  async _verifyRegistrySkill(name, cwd) {
    if (typeof this.getRegistrySkill !== 'function') return undefined;
    let def;
    try {
      def = await this.getRegistrySkill(name, cwd);
    } catch {
      return undefined;
    }
    if (!def || typeof def !== 'object') return undefined;
    if (typeof def.name === 'string' && def.name !== name) return undefined;
    return def;
  }

  _virtualFields(name, cwd, def, workspace = null) {
    const source = typeof def.source === 'string' && def.source !== '' ? def.source : 'runtime';
    const origin = originFromSource(source);
    const inv = isPlainObject(def.invocation) ? def.invocation : {};
    const modelInvocable = inv.modelInvocable !== undefined ? !!inv.modelInvocable : def.modelInvocable !== false;
    const userInvocable = inv.userInvocable !== undefined ? !!inv.userInvocable : def.userInvocable !== false;
    const description = typeof def.description === 'string' ? def.description : '';
    const whenToUse = typeof def.whenToUse === 'string' ? def.whenToUse : '';
    const body = typeof def.content === 'string' ? def.content : '';
    const skillName = typeof def.name === 'string' && def.name !== '' ? def.name : name;
    const raw = buildSkillContent({ name: skillName, description, whenToUse, modelInvocable, userInvocable, body });
    const summary = {
      id: encodeRegId(name, cwd),
      name: skillName,
      description,
      whenToUse,
      modelInvocable,
      userInvocable,
      source,
      origin,
      editable: false,
      readOnly: true,
      valid: true,
      errors: [],
      path: typeof def.path === 'string' && def.path !== '' ? def.path : null,
      workspace: workspace ? { path: workspace.path, title: workspace.title } : null,
      kind: 'virtual',
      shadowedBy: null,
      duplicateInLibrary: false,
    };
    return { summary, raw, body: body.trim() };
  }

  async _workspaceForCwd(cwd) {
    if (cwd === null || cwd === undefined) return null;
    let title = '';
    try {
      const list = await this._safeWorkspaces();
      const found = list.find((w) => samePath(w.path, cwd));
      if (found && found.title) title = found.title;
    } catch {
      /* title is cosmetic */
    }
    return { path: cwd, title: title || path.basename(path.resolve(cwd)) };
  }

  _virtualDetail(name, cwd, def, workspace = null) {
    const { summary, raw, body } = this._virtualFields(name, cwd, def, workspace);
    return {
      ...summary,
      body,
      raw,
      files: [{ path: 'SKILL.md', size: Buffer.byteLength(raw, 'utf8') }],
      updatedAt: new Date().toISOString(),
    };
  }

  async getDetail(id) {
    return this._run(async () => {
      const parsed = parseSkillId(id);
      if (parsed.kind === 'reg') {
        const def = await this._verifyRegistrySkill(parsed.name, parsed.cwd);
        if (!def) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
        const workspace = await this._workspaceForCwd(parsed.cwd);
        return { skill: this._virtualDetail(parsed.name, parsed.cwd, def, workspace) };
      }
      const all = await this._discoverAll();
      const entry = all.find((e) => this._matchEntry(e, parsed));
      if (!entry) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
      return { skill: await this._buildDetail(entry) };
    });
  }

  // ---------------------------------------------------------------- writes

  async _writeAtomic(filePath, content, tempDir) {
    const tmp = path.join(tempDir || path.dirname(filePath), `.skills-console-${randomSuffix()}.tmp`);
    let written = false;
    try {
      await fsp.writeFile(tmp, content, { encoding: 'utf8', flag: 'wx' });
      written = true;
      await renameWithRetry(tmp, filePath);
      written = false;
    } finally {
      if (written) {
        try {
          await fsp.unlink(tmp);
        } catch {
          /* ignore cleanup failure */
        }
      }
    }
  }

  async _writeFlatAtomic(oldPath, targetPath, content, stageDir = this.libraryDir) {
    const tempPath = path.join(stageDir, `.skills-console-${randomSuffix()}.tmp`);
    try {
      await fsp.writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      throw err;
    }
    try {
      if (samePath(targetPath, oldPath)) {
        await renameWithRetry(tempPath, oldPath);
      } else {
        await renameWithRetry(oldPath, targetPath);
        try {
          await renameWithRetry(tempPath, targetPath);
        } catch (err) {
          try {
            await renameWithRetry(targetPath, oldPath);
          } catch {
            /* rollback best effort */
          }
          throw err;
        }
      }
    } catch (err) {
      try {
        await fsp.unlink(tempPath);
      } catch {
        /* ignore cleanup failure */
      }
      throw err;
    }
  }

  async saveSkill(input) {
    return this._run(() =>
      this._enqueue(async () => {
        if (!isPlainObject(input)) throw new SkillConsoleError(400, 'invalid_request', 'Request body must be a JSON object');
        const rawMode = input.rawContent !== undefined;
        if (rawMode && typeof input.rawContent !== 'string') {
          throw new SkillConsoleError(400, 'invalid_request', 'rawContent must be a string');
        }
        let parsedId = null;
        if (input.id !== undefined && input.id !== null && input.id !== '') {
          if (typeof input.id !== 'string') throw invalidId();
          parsedId = parseSkillId(input.id);
          if (parsedId.kind === 'ext' || parsedId.kind === 'reg') {
            throw new SkillConsoleError(403, 'read_only', 'External skills are read-only');
          }
        }

        // Scope resolution: a project id implies the project scope; new skills opt in
        // with scope:"project" plus a registered workspacePath.
        let project = null;
        if (parsedId && (parsedId.kind === 'proj-dir' || parsedId.kind === 'proj-file')) {
          project = { skillsDir: parsedId.root };
        } else if (!parsedId) {
          const scope = input.scope === undefined || input.scope === null || input.scope === '' ? 'library' : input.scope;
          if (scope !== 'library' && scope !== 'project') {
            throw new SkillConsoleError(400, 'invalid_request', '"scope" must be "library" or "project"');
          }
          if (scope === 'project') {
            const resolved = await this._projectSkillsDirForWorkspace(input.workspacePath);
            project = { skillsDir: resolved.skillsDir };
          }
        }

        const siblingMeta = { source: 'project-dsh', workspace: null, workspaceIndex: -1, priority: 100, scopeKey: project ? normKey(project.skillsDir) : null };
        const siblings = project ? await this._scanProjectRoot(project.skillsDir, siblingMeta) : await this._scanLibrary();
        const locationLabel = project ? 'this project' : 'the library';
        const conflictName = (name) =>
          new SkillConsoleError(409, 'conflict', `A skill named "${name}" already exists in ${locationLabel}`, { fieldErrors: { name: 'conflict' } });

        let existing = null;
        if (parsedId) {
          existing = siblings.find((e) => this._matchEntry(e, parsedId)) || null;
          if (!existing) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${input.id}`);
          if (existing._symlink) throw new SkillConsoleError(403, 'forbidden', 'Symbolic links cannot be edited');
        }

        let name;
        let content;
        if (rawMode) {
          const normalized = normalizeRawContent(input.rawContent);
          const doc = parseSkillDocument(normalized);
          if (doc.errors.length > 0) {
            throw new SkillConsoleError(422, 'invalid_skill', `Invalid skill (${doc.errors.join(', ')})`, {
              fieldErrors: doc.fieldErrors,
              details: { errors: [...doc.errors] },
            });
          }
          name = doc.name;
          content = normalized;
        } else {
          const fieldErrors = {};
          const rawName = input.name;
          if (typeof rawName !== 'string' || rawName === '') fieldErrors.name = 'missing_name';
          else if (isReservedDeviceName(rawName)) fieldErrors.name = 'reserved_name';
          else if (!SKILL_NAME_RE.test(rawName)) fieldErrors.name = 'invalid_name';
          const desc = typeof input.description === 'string' ? input.description.trim() : '';
          if (desc === '') fieldErrors.description = 'missing_description';
          const modelInvocable = input.modelInvocable === undefined ? true : input.modelInvocable;
          if (typeof modelInvocable !== 'boolean') fieldErrors.modelInvocable = 'invalid_invocation';
          const userInvocable = input.userInvocable === undefined ? true : input.userInvocable;
          if (typeof userInvocable !== 'boolean') fieldErrors.userInvocable = 'invalid_invocation';
          if (Object.keys(fieldErrors).length > 0) {
            throw new SkillConsoleError(422, 'invalid_skill', validationMessage(fieldErrors), { fieldErrors });
          }
          name = rawName;
          const whenToUse = typeof input.whenToUse === 'string' ? input.whenToUse.trim() : '';
          const body = typeof input.body === 'string' ? input.body : '';
          const unknownBlocks = existing && existing._doc && existing._doc.errors.length === 0 ? existing._doc.unknownBlocks : [];
          content = buildSkillContent({ name, description: desc, whenToUse, modelInvocable, userInvocable, body, unknownBlocks });
        }

        const targetRoot = project ? project.skillsDir : this.libraryDir;
        const encodeDirId = project ? (folder) => encodeProjDirId(project.skillsDir, folder) : encodeLibDirId;
        const encodeFileId = project ? (file) => encodeProjFileId(project.skillsDir, file) : encodeLibFileId;

        let newId;
        if (!existing) {
          const targetDir = path.join(targetRoot, name);
          if (siblings.some((e) => e.name === name) || (await this._exists(targetDir))) throw conflictName(name);
          if (project) await this._ensureDir(targetRoot);
          else await this._ensureLibraryDir();
          try {
            await fsp.mkdir(targetDir);
          } catch (err) {
            if (err && err.code === 'EEXIST') throw conflictName(name);
            throw err;
          }
          try {
            await this._writeAtomic(path.join(targetDir, 'SKILL.md'), content, targetDir);
          } catch (err) {
            try {
              await fsp.rm(targetDir, { recursive: true, force: true });
            } catch {
              /* ignore cleanup failure */
            }
            throw err;
          }
          newId = encodeDirId(name);
        } else if (existing.kind === 'bundle') {
          const targetDir = existing._absDir;
          const skillPath = path.join(targetDir, 'SKILL.md');
          let st = null;
          try {
            st = await fsp.lstat(skillPath);
          } catch {
            /* missing SKILL.md is repairable */
          }
          if (st && (st.isSymbolicLink() || !st.isFile())) {
            throw new SkillConsoleError(403, 'forbidden', 'The existing SKILL.md is not a regular file');
          }
          if (name !== existing.name && siblings.some((e) => e !== existing && e.name === name)) throw conflictName(name);
          try {
            await this._writeAtomic(skillPath, content, targetDir);
          } catch (err) {
            if (err && err.code === 'ENOENT') throw new SkillConsoleError(404, 'not_found', 'The skill directory no longer exists');
            throw err;
          }
          newId = encodeDirId(existing._folder);
        } else {
          const oldPath = existing._absFile;
          let st = null;
          try {
            st = await fsp.lstat(oldPath);
          } catch {
            /* handled below */
          }
          if (!st || st.isSymbolicLink() || !st.isFile()) {
            throw new SkillConsoleError(403, 'forbidden', 'The existing skill file is not editable');
          }
          const newBase = `${name}.md`;
          const candidatePath = path.join(targetRoot, newBase);
          let targetPath = oldPath;
          if (name !== existing.name && existing._file !== newBase && !samePath(candidatePath, oldPath)) {
            if (await this._exists(candidatePath)) {
              throw new SkillConsoleError(409, 'conflict', `A skill file named "${newBase}" already exists in ${locationLabel}`, { fieldErrors: { name: 'conflict' } });
            }
            if (siblings.some((e) => e !== existing && e.name === name)) throw conflictName(name);
            targetPath = candidatePath;
          }
          if (project) await this._ensureDir(targetRoot);
          else await this._ensureLibraryDir();
          try {
            await this._writeFlatAtomic(oldPath, targetPath, content, targetRoot);
          } catch (err) {
            if (err && err.code === 'ENOENT') throw new SkillConsoleError(404, 'not_found', 'The skill file no longer exists');
            throw err;
          }
          newId = encodeFileId(path.basename(targetPath));
        }

        const fresh = await this._discoverAll();
        const fallbackId = parsedId || (project ? { kind: 'proj-dir', root: project.skillsDir, folder: name } : { kind: 'lib-dir', folder: name });
        const entry = fresh.find((e) => e.id === newId) || fresh.find((e) => this._matchEntry(e, fallbackId));
        if (!entry) throw new SkillConsoleError(500, 'internal_error', 'Saved skill could not be read back');
        return { id: entry.id, skill: this._summary(entry) };
      }),
    );
  }

  async deleteSkill(id) {
    return this._run(() =>
      this._enqueue(async () => {
        const parsed = parseSkillId(id);
        if (parsed.kind === 'ext' || parsed.kind === 'reg') {
          throw new SkillConsoleError(403, 'read_only', 'External skills are read-only');
        }
        if (parsed.kind === 'proj-dir' || parsed.kind === 'proj-file') {
          // Project deletes are revalidated against live discovery so only skills
          // inside a registered workspace's managed .dsh/skills can be removed.
          const entries = await this._discoverAll();
          const entry = entries.find((e) => this._matchEntry(e, parsed)) || null;
          if (!entry || entry._slot !== 'project') throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
          const target = entry.kind === 'bundle' ? entry._absDir : entry._absFile;
          let st;
          try {
            st = await fsp.lstat(target);
          } catch (err) {
            if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
            throw err;
          }
          if (st.isSymbolicLink()) await fsp.unlink(target);
          else if (st.isDirectory()) await fsp.rm(target, { recursive: true, force: false });
          else if (st.isFile()) await fsp.unlink(target);
          else throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
          return { id };
        }
        const child = parsed.kind === 'lib-dir' ? parsed.folder : parsed.file;
        const target = path.join(this.libraryDir, child);
        let st;
        try {
          st = await fsp.lstat(target);
        } catch (err) {
          if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
          throw err;
        }
        if (parsed.kind === 'lib-dir') {
          if (st.isSymbolicLink()) await fsp.unlink(target);
          else if (st.isDirectory()) await fsp.rm(target, { recursive: true, force: false });
          else throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
        } else if (st.isSymbolicLink() || st.isFile()) {
          await fsp.unlink(target);
        } else {
          throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
        }
        return { id };
      }),
    );
  }

  // ---------------------------------------------------------------- import

  async importSkill(fileName, dataBase64, mode = 'skip', options = {}) {
    return this._run(() =>
      this._enqueue(async () => {
        const opts = isPlainObject(options) ? options : {};
        const scope = opts.scope === undefined || opts.scope === null || opts.scope === '' ? 'library' : opts.scope;
        if (scope !== 'library' && scope !== 'project') {
          throw new SkillConsoleError(400, 'invalid_request', '"scope" must be "library" or "project"');
        }
        let project = null;
        if (scope === 'project') {
          const resolved = await this._projectSkillsDirForWorkspace(opts.workspacePath);
          project = { skillsDir: resolved.skillsDir };
        }
        if (typeof fileName !== 'string' || fileName.trim() === '') {
          throw new SkillConsoleError(415, 'unsupported_file', 'fileName is required');
        }
        if (mode === undefined || mode === null || mode === '') mode = 'skip';
        if (mode !== 'skip' && mode !== 'overwrite' && mode !== 'rename') {
          throw new SkillConsoleError(400, 'invalid_request', 'mode must be skip, overwrite, or rename');
        }
        const lower = fileName.toLowerCase();
        const kind = lower.endsWith('.zip') ? 'zip' : lower.endsWith('.md') || lower.endsWith('.markdown') ? 'md' : null;
        if (!kind) throw new SkillConsoleError(415, 'unsupported_file', 'Only .md, .markdown, and .zip files can be imported');
        const buf = decodeImportBase64(dataBase64);
        const utf8 = new TextDecoder('utf-8', { fatal: true });
        let rawSkill;
        let files;
        if (kind === 'md') {
          let text;
          try {
            text = utf8.decode(buf);
          } catch {
            throw new SkillConsoleError(422, 'invalid_skill', 'The skill file must be UTF-8 text');
          }
          rawSkill = normalizeRawContent(text);
          files = [{ path: 'SKILL.md', data: Buffer.from(rawSkill, 'utf8') }];
        } else {
          let extracted;
          try {
            extracted = extractSkillArchive(buf, IMPORT_ZIP_LIMITS);
          } catch (err) {
            throw mapZipError(err);
          }
          const skillEntry = extracted.files.find((f) => f.path === 'SKILL.md');
          if (!skillEntry) throw new SkillConsoleError(422, 'invalid_archive', 'Archive has no SKILL.md');
          let text;
          try {
            text = utf8.decode(skillEntry.data);
          } catch {
            throw new SkillConsoleError(422, 'invalid_skill', 'SKILL.md must be UTF-8 text');
          }
          rawSkill = normalizeRawContent(text);
          files = extracted.files.map((f) => ({ path: f.path, data: f.path === 'SKILL.md' ? Buffer.from(rawSkill, 'utf8') : f.data }));
        }
        const doc = parseSkillDocument(rawSkill);
        if (doc.errors.length > 0) {
          throw new SkillConsoleError(422, 'invalid_skill', `Invalid skill (${doc.errors.join(', ')})`, {
            fieldErrors: doc.fieldErrors,
            details: { errors: [...doc.errors] },
          });
        }
        const originalName = doc.name;
        const targetRoot = project ? project.skillsDir : this.libraryDir;
        const encodeDirId = project ? (folder) => encodeProjDirId(project.skillsDir, folder) : encodeLibDirId;
        const siblingMeta = { source: 'project-dsh', workspace: null, workspaceIndex: -1, priority: 100, scopeKey: project ? normKey(project.skillsDir) : null };
        const siblings = project ? await this._scanProjectRoot(targetRoot, siblingMeta) : await this._scanLibrary();
        const locationLabel = project ? 'this project' : 'the library';
        const targetDir = path.join(targetRoot, originalName);
        const conflicts = siblings.filter((e) => e.name === originalName);
        const targetExists = await this._exists(targetDir);
        const hasConflict = conflicts.length > 0 || targetExists;
        if (!hasConflict) {
          await this._commitImport(originalName, files, [], targetRoot);
          return { status: 'imported', id: encodeDirId(originalName), name: originalName, filesCount: files.length };
        }
        if (mode === 'skip') {
          return { status: 'skipped', reason: 'conflict', id: null, name: originalName, filesCount: 0 };
        }
        if (mode === 'overwrite') {
          const replacePaths = [...new Set(conflicts.map((e) => (e.kind === 'bundle' ? e._absDir : e._absFile)).filter(Boolean))];
          if (targetExists && !replacePaths.some((p) => samePath(p, targetDir))) {
            throw new SkillConsoleError(409, 'conflict', `The ${locationLabel === 'the library' ? 'library' : 'project'} path for "${originalName}" is occupied by a different entry`, {
              fieldErrors: { name: 'conflict' },
            });
          }
          await this._commitImport(originalName, files, replacePaths, targetRoot);
          return {
            status: conflicts.length > 0 ? 'overwritten' : 'imported',
            id: encodeDirId(originalName),
            name: originalName,
            filesCount: files.length,
          };
        }
        // rename
        let candidate = null;
        for (let n = 2; n < 2 + MAX_RENAME_ATTEMPTS; n++) {
          const tryName = `${originalName}-${n}`;
          if (siblings.some((e) => e.name === tryName)) continue;
          if (await this._exists(path.join(targetRoot, tryName))) continue;
          if (await this._exists(path.join(targetRoot, `${tryName}.md`))) continue;
          candidate = tryName;
          break;
        }
        if (!candidate) throw new SkillConsoleError(409, 'conflict', 'No free name is available for renaming', { fieldErrors: { name: 'conflict' } });
        const renamedRaw = renameSkillInRaw(rawSkill, candidate);
        const renamedDoc = parseSkillDocument(renamedRaw);
        if (renamedDoc.errors.length > 0 || renamedDoc.name !== candidate) {
          throw new SkillConsoleError(500, 'internal_error', 'Failed to rewrite the imported skill name');
        }
        const renamedFiles = files.map((f) => (f.path === 'SKILL.md' ? { path: 'SKILL.md', data: Buffer.from(renamedRaw, 'utf8') } : f));
        await this._commitImport(candidate, renamedFiles, [], targetRoot);
        return {
          status: 'renamed',
          id: encodeDirId(candidate),
          name: candidate,
          filesCount: renamedFiles.length,
          renamedFrom: originalName,
        };
      }),
    );
  }

  async _commitImport(targetName, files, replacePaths = [], targetRoot = this.libraryDir) {
    await this._ensureDir(targetRoot);
    const stage = await fsp.mkdtemp(path.join(targetRoot, '.skills-console-stage-'));
    const backups = [];
    try {
      const stageResolved = path.resolve(stage);
      for (const f of files) {
        const check = normalizeZipEntryName(f.path);
        if (!check.ok || check.isDirectory) {
          throw new SkillConsoleError(422, 'invalid_archive', `Invalid file path in import: ${f.path}`);
        }
        const dest = path.join(stage, ...check.path.split('/'));
        const resolved = path.resolve(dest);
        if (resolved !== stageResolved && !resolved.startsWith(stageResolved + path.sep)) {
          throw new SkillConsoleError(422, 'invalid_archive', 'Invalid file path in import');
        }
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.writeFile(dest, f.data);
      }
      for (let i = 0; i < replacePaths.length; i++) {
        const src = replacePaths[i];
        if (!(await this._exists(src))) continue;
        const bak = path.join(targetRoot, `.skills-console-backup-${randomSuffix()}-${i}`);
        await renameWithRetry(src, bak);
        backups.push({ src, bak });
      }
      await renameWithRetry(stage, path.join(targetRoot, targetName));
    } catch (err) {
      try {
        await fsp.rm(stage, { recursive: true, force: true });
      } catch {
        /* ignore cleanup failure */
      }
      for (const b of backups.reverse()) {
        try {
          if ((await this._exists(b.bak)) && !(await this._exists(b.src))) await renameWithRetry(b.bak, b.src);
        } catch {
          /* rollback best effort */
        }
      }
      throw err;
    }
    for (const b of backups) {
      try {
        await fsp.rm(b.bak, { recursive: true, force: true });
      } catch {
        /* a leftover backup is hidden and harmless */
      }
    }
  }

  // ---------------------------------------------------------------- clone

  async cloneSkill(input) {
    return this._run(() =>
      this._enqueue(async () => {
        if (!isPlainObject(input)) throw new SkillConsoleError(400, 'invalid_request', 'Request body must be a JSON object');
        if (typeof input.id !== 'string' || input.id === '') throw invalidId('Missing skill id');
        const desiredName = typeof input.name === 'string' ? input.name.trim() : '';
        if (desiredName === '') {
          throw new SkillConsoleError(422, 'invalid_skill', 'Invalid skill (name: missing_name)', { fieldErrors: { name: 'missing_name' } });
        }
        if (isReservedDeviceName(desiredName)) {
          throw new SkillConsoleError(422, 'invalid_skill', 'Invalid skill (name: reserved_name)', { fieldErrors: { name: 'reserved_name' } });
        }
        if (!SKILL_NAME_RE.test(desiredName)) {
          throw new SkillConsoleError(422, 'invalid_skill', 'Invalid skill (name: invalid_name)', { fieldErrors: { name: 'invalid_name' } });
        }
        const parsed = parseSkillId(input.id);
        let sourceName;
        let files;
        if (parsed.kind === 'reg') {
          const def = await this._verifyRegistrySkill(parsed.name, parsed.cwd);
          if (!def) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${input.id}`);
          const workspace = await this._workspaceForCwd(parsed.cwd);
          const virtualFields = this._virtualFields(parsed.name, parsed.cwd, def, workspace);
          if (!SKILL_NAME_RE.test(virtualFields.summary.name)) {
            throw new SkillConsoleError(422, 'invalid_skill', 'The virtual skill name cannot be cloned');
          }
          sourceName = virtualFields.summary.name;
          files = [{ path: 'SKILL.md', data: Buffer.from(virtualFields.raw, 'utf8') }];
        } else {
          const all = await this._discoverAll();
          const entry = all.find((e) => this._matchEntry(e, parsed));
          if (!entry) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${input.id}`);
          if (!entry.valid) {
            throw new SkillConsoleError(422, 'invalid_skill', `Skill "${entry.name}" is invalid and cannot be copied`, {
              details: { errors: [...entry.errors] },
            });
          }
          sourceName = entry.name;
          files = await this._collectExportFiles(entry);
        }

        const scope = input.scope === undefined || input.scope === null || input.scope === '' ? 'library' : input.scope;
        if (scope !== 'library' && scope !== 'project') {
          throw new SkillConsoleError(400, 'invalid_request', '"scope" must be "library" or "project"');
        }
        let project = null;
        if (scope === 'project') {
          const resolved = await this._projectSkillsDirForWorkspace(input.workspacePath);
          project = { skillsDir: resolved.skillsDir };
        }
        const targetRoot = project ? project.skillsDir : this.libraryDir;
        const siblingMeta = { source: 'project-dsh', workspace: null, workspaceIndex: -1, priority: 100, scopeKey: project ? normKey(project.skillsDir) : null };
        const siblings = project ? await this._scanProjectRoot(targetRoot, siblingMeta) : await this._scanLibrary();
        const locationLabel = project ? 'this project' : 'the library';
        const targetDir = path.join(targetRoot, desiredName);
        const conflict = () =>
          new SkillConsoleError(409, 'conflict', `A skill named "${desiredName}" already exists in ${locationLabel}`, {
            fieldErrors: { name: 'conflict' },
          });
        if (siblings.some((e) => e.name === desiredName) || (await this._exists(targetDir))) {
          throw conflict();
        }

        if (!files.some((f) => f.path === 'SKILL.md')) {
          throw new SkillConsoleError(422, 'invalid_skill', 'The source skill has no SKILL.md');
        }
        if (desiredName !== sourceName) {
          files = files.map((f) => {
            if (f.path !== 'SKILL.md') return f;
            const raw = normalizeRawContent(f.data.toString('utf8'));
            const doc = parseSkillDocument(raw);
            if (doc.errors.length > 0) {
              throw new SkillConsoleError(422, 'invalid_skill', 'The source skill cannot be renamed', {
                fieldErrors: doc.fieldErrors,
              });
            }
            const renamed = normalizeRawContent(renameSkillInRaw(raw, desiredName));
            const checked = parseSkillDocument(renamed);
            if (checked.errors.length > 0) {
              throw new SkillConsoleError(422, 'invalid_skill', 'The copied skill is invalid', {
                fieldErrors: checked.fieldErrors,
              });
            }
            return { path: 'SKILL.md', data: Buffer.from(renamed, 'utf8') };
          });
        }

        await this._ensureDir(targetRoot);
        const staging = path.join(targetRoot, `.skills-console-${randomSuffix()}.tmp`);
        try {
          await fsp.mkdir(staging);
        } catch (err) {
          if (err && err.code === 'EEXIST') throw conflict();
          throw err;
        }
        try {
          for (const f of files) {
            const checked = normalizeZipEntryName(f.path);
            if (!checked.ok || checked.isDirectory) {
              throw new SkillConsoleError(422, 'invalid_skill', `Invalid resource path: ${f.path}`);
            }
            if (isJunkName(path.posix.basename(checked.path))) continue;
            const dest = path.join(staging, ...checked.path.split('/'));
            await fsp.mkdir(path.dirname(dest), { recursive: true });
            await fsp.writeFile(dest, f.data, { flag: 'wx' });
          }
          if (await this._exists(targetDir)) throw conflict();
          await renameWithRetry(staging, targetDir);
        } catch (err) {
          try {
            await fsp.rm(staging, { recursive: true, force: true });
          } catch {
            /* ignore cleanup failure */
          }
          if (err && err.code === 'EEXIST') throw conflict();
          throw err;
        }

        const id = project ? encodeProjDirId(project.skillsDir, desiredName) : encodeLibDirId(desiredName);
        const fresh = (project ? await this._scanProjectRoot(targetRoot, siblingMeta) : await this._scanLibrary()).find((e) => e.id === id) || null;
        return {
          id,
          name: desiredName,
          filesCount: files.length,
          skill: fresh ? this._summary(fresh) : null,
        };
      }),
    );
  }

  // ---------------------------------------------------------------- export

  async _collectExportFiles(entry) {
    if (entry.kind === 'flat') {
      let st;
      try {
        st = await fsp.lstat(entry._absFile);
      } catch {
        throw new SkillConsoleError(404, 'not_found', 'The skill file is no longer available');
      }
      if (!st.isFile() || st.isSymbolicLink()) throw new SkillConsoleError(404, 'not_found', 'The skill file is no longer available');
      if (st.size > EXPORT_ZIP_LIMITS.maxTotalSize) throw new SkillConsoleError(413, 'too_large', 'Skill is too large to export (max 50 MiB)');
      let data;
      try {
        data = await fsp.readFile(entry._absFile);
      } catch {
        throw new SkillConsoleError(404, 'not_found', 'The skill file is no longer available');
      }
      return [{ path: 'SKILL.md', data }];
    }
    const list = await this._walkBundle(entry._absDir, {
      withData: true,
      maxFiles: EXPORT_ZIP_LIMITS.maxFiles,
      maxTotalSize: EXPORT_ZIP_LIMITS.maxTotalSize,
    });
    if (!list.some((f) => f.path === 'SKILL.md')) throw new SkillConsoleError(422, 'invalid_skill', 'Bundle has no SKILL.md');
    return list.map((f) => ({ path: f.path, data: f.data }));
  }

  async exportSkill(id) {
    return this._run(async () => {
      const parsed = parseSkillId(id);
      let name;
      let files;
      if (parsed.kind === 'reg') {
        const def = await this._verifyRegistrySkill(parsed.name, parsed.cwd);
        if (!def) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
        const workspace = await this._workspaceForCwd(parsed.cwd);
        const v = this._virtualFields(parsed.name, parsed.cwd, def, workspace);
        name = v.summary.name;
        if (!SKILL_NAME_RE.test(name)) throw new SkillConsoleError(422, 'invalid_skill', 'The virtual skill name cannot be exported');
        files = [{ path: 'SKILL.md', data: Buffer.from(v.raw, 'utf8') }];
      } else {
        const all = await this._discoverAll();
        const entry = all.find((e) => this._matchEntry(e, parsed));
        if (!entry) throw new SkillConsoleError(404, 'not_found', `Skill not found: ${id}`);
        if (!entry.valid) {
          throw new SkillConsoleError(422, 'invalid_skill', `Skill "${entry.name}" is invalid and cannot be exported`, {
            details: { errors: [...entry.errors] },
          });
        }
        name = entry.name;
        if (!SKILL_NAME_RE.test(name)) throw new SkillConsoleError(422, 'invalid_skill', 'The skill name cannot be exported');
        files = await this._collectExportFiles(entry);
      }
      const zipEntries = [];
      for (const f of files) {
        const check = normalizeZipEntryName(f.path);
        if (!check.ok || check.isDirectory) throw new SkillConsoleError(422, 'invalid_skill', `Invalid resource path: ${f.path}`);
        zipEntries.push({ name: `${name}/${check.path}`, data: f.data });
      }
      if (!zipEntries.some((e) => e.name === `${name}/SKILL.md`)) {
        throw new SkillConsoleError(422, 'invalid_skill', 'Skill has no SKILL.md to export');
      }
      let buffer;
      try {
        buffer = createZip(zipEntries);
      } catch (err) {
        if (err instanceof ZipError) throw mapZipError(err);
        throw err;
      }
      return { filename: `${name}.zip`, buffer, name, filesCount: zipEntries.length };
    });
  }
}
