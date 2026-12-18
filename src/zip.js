// Zero-dependency ZIP reader/writer (store + deflate, UTF-8 names, no ZIP64/encryption/symlinks).
import zlib from 'node:zlib';
import { isReservedDeviceName } from './frontmatter.js';

export class ZipError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ZipError';
    this.code = code; // invalid_archive | too_large
  }
}

export const IMPORT_ZIP_LIMITS = Object.freeze({
  maxFiles: 200,
  maxFileSize: 10 * 1024 * 1024,
  maxTotalSize: 30 * 1024 * 1024,
});
export const EXPORT_ZIP_LIMITS = Object.freeze({
  maxFiles: 400,
  maxTotalSize: 50 * 1024 * 1024,
});

const JUNK_NAMES = new Set(['__MACOSX', '.DS_Store', 'Thumbs.db']);
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function isJunkName(name) {
  return JUNK_NAMES.has(name);
}

export function isJunkPath(relPath) {
  return String(relPath).split('/').some((seg) => JUNK_NAMES.has(seg));
}

/**
 * Validate and normalize one archive path. Backslashes become '/', '.' segments drop.
 * Returns { ok, path, isDirectory } or { ok:false, reason }.
 */
export function normalizeZipEntryName(rawName) {
  if (typeof rawName !== 'string' || rawName === '') return { ok: false, reason: 'empty_entry_name' };
  let name = rawName.replace(/\\/g, '/');
  const isDirectory = name.endsWith('/');
  if (isDirectory) name = name.replace(/\/+$/, '');
  if (name === '') return { ok: false, reason: 'empty_entry_name' };
  if (/[\u0000-\u001f\u007f]/.test(name)) return { ok: false, reason: 'control_character' };
  if (name.startsWith('/')) return { ok: false, reason: 'absolute_path' };
  if (/^[A-Za-z]:/.test(name)) return { ok: false, reason: 'drive_path' };
  const parts = name.split('/');
  const clean = [];
  for (const part of parts) {
    if (part === '') return { ok: false, reason: 'empty_segment' };
    if (part === '.') continue;
    if (part === '..') return { ok: false, reason: 'path_traversal' };
    if (part.endsWith('.') || part.endsWith(' ')) return { ok: false, reason: 'trailing_dot_or_space' };
    if (part.includes(':')) return { ok: false, reason: 'colon_in_name' };
    // Characters Windows cannot store in a file name; such a skill could not be imported there.
    if (/[<>"|?*]/.test(part)) return { ok: false, reason: 'illegal_character' };
    if (isReservedDeviceName(part)) return { ok: false, reason: 'reserved_name' };
    clean.push(part);
  }
  if (clean.length === 0) return { ok: false, reason: 'empty_entry_name' };
  return { ok: true, path: clean.join('/'), isDirectory };
}

function dosDateTime(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  let year = d.getFullYear();
  let month = d.getMonth() + 1;
  let day = d.getDate();
  let hours = d.getHours();
  let minutes = d.getMinutes();
  let seconds = Math.floor(d.getSeconds() / 2);
  if (year < 1980) {
    year = 1980;
    month = 1;
    day = 1;
    hours = 0;
    minutes = 0;
    seconds = 0;
  } else if (year > 2107) {
    year = 2107;
  }
  return {
    time: ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f),
    date: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
}

const UTF8_FLAG = 0x0800;
const UNIX_MODE_FILE = 0o100644;

/** Build a ZIP archive from [{ name, data, mtime? }]. */
export function createZip(entries, options = {}) {
  if (!Array.isArray(entries)) throw new ZipError('invalid_archive', 'entries must be an array');
  const now = options.mtime instanceof Date ? options.mtime : new Date();
  const chunks = [];
  const central = [];
  let offset = 0;
  if (entries.length > 0xffff) throw new ZipError('too_large', 'Too many entries for a ZIP archive');
  for (const entry of entries) {
    const norm = normalizeZipEntryName(entry.name);
    if (!norm.ok || norm.isDirectory) throw new ZipError('invalid_archive', `Invalid archive entry name: ${entry.name}`);
    const nameBuf = Buffer.from(norm.path, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '');
    if (data.length > 0xfffffffe) throw new ZipError('too_large', 'Archive entry is too large');
    const crc = crc32(data);
    let method = 8;
    let payload;
    try {
      payload = zlib.deflateRawSync(data, { level: 6 });
    } catch {
      payload = null;
    }
    if (!payload || payload.length >= data.length) {
      method = 0;
      payload = data;
    }
    const { time, date } = dosDateTime(entry.mtime instanceof Date ? entry.mtime : now);
    const shared = { flags: UTF8_FLAG, method, time, date, crc, compSize: payload.length, uncompSize: data.length };
    if (offset > 0xffffffff || payload.length > 0xffffffff) throw new ZipError('too_large', 'Archive is too large');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(shared.flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(shared.compSize, 18);
    local.writeUInt32LE(shared.uncompSize, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(shared.flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(shared.compSize, 20);
    cd.writeUInt32LE(shared.uncompSize, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(((UNIX_MODE_FILE << 16) | 0) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  }
  const cdOffset = offset;
  const cdChunks = Buffer.concat(central);
  if (entries.length > 0xffff || cdOffset > 0xffffffff || cdChunks.length > 0xffffffff) {
    throw new ZipError('too_large', 'Archive is too large (ZIP64 is not supported)');
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdChunks.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdChunks, eocd]);
}

function decodeZipName(buf, flags) {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  try {
    return utf8.decode(buf);
  } catch {
    /* fall through to GBK, then latin1 */
  }
  try {
    const gbk = new TextDecoder('gbk', { fatal: true });
    return gbk.decode(buf);
  } catch {
    return buf.toString('latin1');
  }
}

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) !== 0x06054b50) continue;
    const commentLen = buf.readUInt16LE(i + 20);
    if (i + 22 + commentLen === buf.length) return i;
  }
  return -1;
}

function hasZip64Extra(extra) {
  let p = 0;
  while (p + 4 <= extra.length) {
    const id = extra.readUInt16LE(p);
    const size = extra.readUInt16LE(p + 2);
    if (id === 0x0001) return true;
    p += 4 + size;
  }
  return false;
}

/**
 * Read and validate a ZIP archive.
 * Returns { entries: [{ path, data }], directories: string[], fileCount }.
 */
export function readZip(input, limitOptions = {}) {
  if (!Buffer.isBuffer(input)) {
    if (input instanceof Uint8Array) input = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
    else throw new ZipError('invalid_archive', 'Archive data must be a Buffer');
  }
  const buf = input;
  const maxFiles = Number.isFinite(limitOptions.maxFiles) ? limitOptions.maxFiles : IMPORT_ZIP_LIMITS.maxFiles;
  const maxFileSize = Number.isFinite(limitOptions.maxFileSize) ? limitOptions.maxFileSize : IMPORT_ZIP_LIMITS.maxFileSize;
  const maxTotalSize = Number.isFinite(limitOptions.maxTotalSize) ? limitOptions.maxTotalSize : IMPORT_ZIP_LIMITS.maxTotalSize;
  if (buf.length < 22) throw new ZipError('invalid_archive', 'Not a ZIP archive');
  const eocdPos = findEocd(buf);
  if (eocdPos < 0) throw new ZipError('invalid_archive', 'Not a ZIP archive or truncated end of central directory');
  const diskNo = buf.readUInt16LE(eocdPos + 4);
  const cdDisk = buf.readUInt16LE(eocdPos + 6);
  const entriesOnDisk = buf.readUInt16LE(eocdPos + 8);
  const entriesTotal = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (diskNo !== 0 || cdDisk !== 0 || entriesOnDisk !== entriesTotal) {
    throw new ZipError('invalid_archive', 'Multi-disk ZIP archives are not supported');
  }
  if (entriesTotal === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('invalid_archive', 'ZIP64 archives are not supported');
  }
  if (eocdPos >= 20 && buf.readUInt32LE(eocdPos - 20) === 0x07064b50) {
    throw new ZipError('invalid_archive', 'ZIP64 archives are not supported');
  }
  if (cdOffset + cdSize > eocdPos || cdOffset + cdSize > buf.length) {
    throw new ZipError('invalid_archive', 'Central directory is out of bounds');
  }
  if (entriesTotal > Math.max(maxFiles * 4, 1000)) {
    throw new ZipError('too_large', `Archive has too many entries (max ${maxFiles} files)`);
  }
  let p = cdOffset;
  const entries = [];
  const filePaths = new Set();
  const dirPaths = new Set();
  const explicitPaths = new Set();
  let extractedTotal = 0;
  let declaredTotal = 0;

  const addAncestors = (dirPath) => {
    const parts = dirPath.split('/');
    for (let i = 1; i < parts.length; i++) dirPaths.add(parts.slice(0, i).join('/'));
  };

  for (let n = 0; n < entriesTotal; n++) {
    if (p + 46 > buf.length) throw new ZipError('invalid_archive', 'Truncated central directory');
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError('invalid_archive', 'Bad central directory signature');
    const versionMadeBy = buf.readUInt16LE(p + 4);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const diskStart = buf.readUInt16LE(p + 34);
    const externalAttrs = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    const recEnd = p + 46 + nameLen + extraLen + commentLen;
    if (recEnd > buf.length) throw new ZipError('invalid_archive', 'Truncated central directory entry');
    const nameBuf = buf.subarray(p + 46, p + 46 + nameLen);
    const extra = buf.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
    p = recEnd;
    if (diskStart !== 0) throw new ZipError('invalid_archive', 'Multi-disk ZIP archives are not supported');
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff || hasZip64Extra(extra)) {
      throw new ZipError('invalid_archive', 'ZIP64 archives are not supported');
    }
    if (flags & 0x0001 || flags & 0x0040) throw new ZipError('invalid_archive', 'Encrypted ZIP entries are not supported');
    if (method !== 0 && method !== 8) throw new ZipError('invalid_archive', `Unsupported ZIP compression method: ${method}`);
    const rawMode = externalAttrs >>> 16;
    const fileType = rawMode & 0o170000;
    if (fileType === 0o120000) throw new ZipError('invalid_archive', 'Symbolic links are not allowed in ZIP archives');
    if (fileType !== 0 && fileType !== 0o100000 && fileType !== 0o040000) {
      throw new ZipError('invalid_archive', 'Unsupported ZIP entry type');
    }
    const name = decodeZipName(nameBuf, flags);
    const norm = normalizeZipEntryName(name);
    if (!norm.ok) throw new ZipError('invalid_archive', `Invalid archive entry path (${norm.reason}): ${name}`);
    const rel = norm.path;
    const isDir = norm.isDirectory || fileType === 0o040000;
    if (explicitPaths.has(rel)) throw new ZipError('invalid_archive', `Duplicate archive entry: ${rel}`);
    explicitPaths.add(rel);

    if (localOffset + 30 > buf.length) throw new ZipError('invalid_archive', 'Truncated local file header');
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new ZipError('invalid_archive', 'Bad local file header signature');
    const localFlags = buf.readUInt16LE(localOffset + 6);
    const localMethod = buf.readUInt16LE(localOffset + 8);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    if (localFlags & 0x0001 || localFlags & 0x0040) throw new ZipError('invalid_archive', 'Encrypted ZIP entries are not supported');
    if (localMethod !== method) throw new ZipError('invalid_archive', 'Local and central compression methods differ');
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) throw new ZipError('invalid_archive', 'Entry data is out of bounds');

    if (isDir) {
      if (filePaths.has(rel)) throw new ZipError('invalid_archive', `Archive entry is both a file and a directory: ${rel}`);
      dirPaths.add(rel);
      addAncestors(rel);
      continue;
    }
    if (dirPaths.has(rel)) throw new ZipError('invalid_archive', `Archive entry is both a file and a directory: ${rel}`);
    entries.push({ path: rel, comp: buf.subarray(dataStart, dataEnd), method, crc, compSize, uncompSize });
    filePaths.add(rel);
    addAncestors(rel);
    declaredTotal += uncompSize;
  }
  if (p !== cdOffset + cdSize && p > buf.length) throw new ZipError('invalid_archive', 'Central directory size mismatch');
  if (entries.length > maxFiles) throw new ZipError('too_large', `Archive has too many files (max ${maxFiles})`);

  const out = [];
  for (const entry of entries) {
    const rel = entry.path;
    for (let i = rel.indexOf('/'); i >= 0; i = rel.indexOf('/', i + 1)) {
      if (filePaths.has(rel.slice(0, i))) {
        throw new ZipError('invalid_archive', `Archive entry is both a file and a directory: ${rel.slice(0, i)}`);
      }
    }
    if (entry.compSize !== entry.comp.length) throw new ZipError('invalid_archive', 'Compressed size mismatch');
    if (entry.uncompSize > maxFileSize) throw new ZipError('too_large', `File exceeds limit: ${rel}`);
    if (declaredTotal > maxTotalSize) throw new ZipError('too_large', 'Archive exceeds the extracted size limit');
    let data;
    if (entry.method === 0) {
      if (entry.compSize !== entry.uncompSize) throw new ZipError('invalid_archive', `Stored entry size mismatch: ${rel}`);
      data = Buffer.from(entry.comp);
    } else {
      const remaining = Math.min(maxFileSize, maxTotalSize - extractedTotal);
      if (remaining < 0) throw new ZipError('too_large', 'Archive exceeds the extracted size limit');
      try {
        data = zlib.inflateRawSync(entry.comp, { maxOutputLength: Math.max(1, remaining) });
      } catch (err) {
        if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || err.name === 'RangeError' || err instanceof RangeError)) {
          throw new ZipError('too_large', `Archive entry expands beyond the limit: ${rel}`);
        }
        throw new ZipError('invalid_archive', `Cannot inflate archive entry: ${rel}`);
      }
    }
    if (data.length !== entry.uncompSize) throw new ZipError('invalid_archive', `Uncompressed size mismatch: ${rel}`);
    if (data.length > maxFileSize) throw new ZipError('too_large', `File exceeds limit: ${rel}`);
    extractedTotal += data.length;
    if (extractedTotal > maxTotalSize) throw new ZipError('too_large', 'Archive exceeds the extracted size limit');
    if (crc32(data) !== entry.crc) throw new ZipError('invalid_archive', `CRC mismatch: ${rel}`);
    out.push({ path: rel, data });
  }
  return { entries: out, directories: [...dirPaths].sort(), fileCount: out.length };
}

/** Read an archive that holds exactly one skill. Returns files relative to the skill root. */
export function extractSkillArchive(input, limits = {}) {
  const { entries } = readZip(input, limits);
  const files = entries.filter((e) => !isJunkPath(e.path));
  if (files.length === 0) throw new ZipError('invalid_archive', 'Archive contains no skill files');
  const hasRootSkill = files.some((f) => f.path === 'SKILL.md');
  if (hasRootSkill) {
    const nestedRoots = files.filter((f) => {
      const parts = f.path.split('/');
      return parts.length === 2 && parts[1] === 'SKILL.md';
    });
    if (nestedRoots.length > 0) throw new ZipError('invalid_archive', 'Archive contains multiple skill roots');
    return { files: files.map((f) => ({ path: f.path, data: f.data })), rootPrefix: '' };
  }
  const topSegments = new Set(files.map((f) => f.path.split('/')[0]));
  if (topSegments.size !== 1) throw new ZipError('invalid_archive', 'Archive must contain one skill at its root or inside one folder');
  const folder = [...topSegments][0];
  if (!files.some((f) => f.path === `${folder}/SKILL.md`)) {
    throw new ZipError('invalid_archive', 'Archive has no SKILL.md at its root or inside one enclosing folder');
  }
  const prefix = `${folder}/`;
  return {
    files: files.map((f) => ({ path: f.path.slice(prefix.length), data: f.data })),
    rootPrefix: prefix,
  };
}
