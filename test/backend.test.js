import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fsp, mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { randomBytes } from 'node:crypto';
import * as fm from '../src/frontmatter.js';
import { createZip, readZip, extractSkillArchive, normalizeZipEntryName, crc32, ZipError } from '../src/zip.js';
import { SkillConsoleService, SkillConsoleError, encodeLibDirId, encodeLibFileId, encodeExtId, encodeProjDirId, encodeProjFileId, encodeRegId, parseSkillId } from '../src/service.js';
import { createApiHandler, API_PREFIX, MAX_BODY_BYTES } from '../src/http.js';
import * as plugin from '../index.js';

const ROOT = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-skills-backend-'));
after(async () => {
  await fsp.rm(ROOT, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

let caseCounter = 0;
async function newCaseDir(label = 'case') {
  const dir = await fsp.mkdtemp(path.join(ROOT, `${label}-${++caseCounter}-`));
  return dir;
}

async function writeDeep(file, content) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, content);
}

function skillText({ name, description = 'A test skill.', whenToUse = '', body = 'Do the thing.', extra = '', modelInvocable = true, userInvocable = true, eol = '\n' }) {
  const lines = ['---', `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(description)}`];
  if (whenToUse) lines.push(`whenToUse: ${JSON.stringify(whenToUse)}`);
  lines.push(`disable-model-invocation: ${modelInvocable ? 'false' : 'true'}`, `user-invocable: ${userInvocable ? 'true' : 'false'}`);
  if (extra) lines.push(extra);
  lines.push('---', '', body);
  return lines.join(eol) + eol;
}

async function expectError(fn, expected = {}) {
  let caught;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, 'expected the call to reject');
  if (expected.status !== undefined) assert.equal(caught.status, expected.status, `status for ${caught.code}: ${caught.message}`);
  if (expected.code !== undefined) assert.equal(caught.code, expected.code, `code (${caught.message})`);
  if (expected.fieldErrors) {
    for (const [k, v] of Object.entries(expected.fieldErrors)) assert.equal(caught.fieldErrors?.[k], v, `fieldErrors.${k}`);
  }
  return caught;
}

async function pathExists(p) {
  try {
    await fsp.lstat(p);
    return true;
  } catch {
    return false;
  }
}

async function makeDirLink(target, linkPath) {
  await fsp.mkdir(path.dirname(linkPath), { recursive: true });
  try {
    await fsp.symlink(path.resolve(target), linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOSYS', 'EINVAL', 'UNKNOWN'].includes(err.code)) return false;
    throw err;
  }
}

/**
 * Raw ZIP builder for adversarial samples.
 * entry: { name: string|Buffer, data?: Buffer, payload?: Buffer, method?, localMethod?, flags?,
 *          crc?, compSize?, uncompSize?, externalAttrs?, versionMadeBy?, extra?, localOffset? }
 */
function buildRawZip(entries, eocd = {}) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.isBuffer(e.name) ? e.name : Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? '');
    const method = e.method === undefined ? 8 : e.method;
    let payload;
    if (e.payload !== undefined) payload = e.payload;
    else if (method === 8) payload = zlib.deflateRawSync(data, { level: 9 });
    else payload = data;
    const flags = e.flags === undefined ? 0x0800 : e.flags;
    const crc = e.crc === undefined ? crc32(data) : e.crc;
    const uncompSize = e.uncompSize === undefined ? data.length : e.uncompSize;
    const compSize = e.compSize === undefined ? payload.length : e.compSize;
    const extra = e.extra || Buffer.alloc(0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(e.localMethod === undefined ? method : e.localMethod, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compSize, 18);
    local.writeUInt32LE(uncompSize, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(extra.length, 28);
    chunks.push(local, nameBuf, extra, payload);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(e.versionMadeBy === undefined ? (3 << 8) | 20 : e.versionMadeBy, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compSize, 20);
    cd.writeUInt32LE(uncompSize, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(extra.length, 30);
    cd.writeUInt32LE(e.externalAttrs === undefined ? (0o100644 << 16) >>> 0 : e.externalAttrs >>> 0, 38);
    cd.writeUInt32LE(e.localOffset === undefined ? offset : e.localOffset, 42);
    central.push(cd, nameBuf, extra);
    offset += local.length + nameBuf.length + extra.length + payload.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocdBuf = Buffer.alloc(22);
  eocdBuf.writeUInt32LE(0x06054b50, 0);
  eocdBuf.writeUInt16LE(0, 4);
  eocdBuf.writeUInt16LE(0, 6);
  eocdBuf.writeUInt16LE(eocd.entriesOnDisk === undefined ? entries.length : eocd.entriesOnDisk, 8);
  eocdBuf.writeUInt16LE(eocd.entriesTotal === undefined ? entries.length : eocd.entriesTotal, 10);
  eocdBuf.writeUInt32LE(eocd.cdSize === undefined ? centralBuf.length : eocd.cdSize, 12);
  eocdBuf.writeUInt32LE(eocd.cdOffset === undefined ? offset : eocd.cdOffset, 16);
  return Buffer.concat([...chunks, centralBuf, eocdBuf]);
}

function zipFile(name, data) {
  return { name, data: Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8') };
}

function b64(buf) {
  return Buffer.from(buf).toString('base64');
}

function makeEnvStub(workspaces = []) {
  return { workspaces, registry: {}, registrySkills: null, registrySkillImpl: null, getRegistryCalls: [], throwWorkspaces: false };
}

async function makeEnv(overrides = {}) {
  const dir = await newCaseDir('env');
  const libraryDir = path.join(dir, 'home', 'skills');
  const agentsHome = path.join(dir, 'agents-home');
  const bundledSkillDir = path.join(dir, 'bundled-skills');
  await fsp.mkdir(libraryDir, { recursive: true });
  await fsp.mkdir(path.join(agentsHome, 'skills'), { recursive: true });
  await fsp.mkdir(bundledSkillDir, { recursive: true });
  const state = makeEnvStub();
  Object.assign(state, overrides.state || {});
  const service = new SkillConsoleService({
    libraryDir: overrides.libraryDir || libraryDir,
    agentsHome: overrides.agentsHome === null ? undefined : overrides.agentsHome || agentsHome,
    bundledSkillDir: overrides.bundledSkillDir === null ? undefined : overrides.bundledSkillDir || bundledSkillDir,
    getWorkspaces: async () => {
      if (state.throwWorkspaces) throw new Error('workspace registry unavailable');
      return state.workspaces;
    },
    getRegistrySkills: async (cwd) => {
      state.getRegistryCalls.push(cwd);
      if (overrides.throwRegistry) throw new Error('skills registry unavailable');
      if (typeof state.registrySkills === 'function') return state.registrySkills(cwd);
      return { skills: state.registry[cwd] || [], complete: true };
    },
    getRegistrySkill: async (name, cwd) => {
      if (typeof state.registrySkillImpl === 'function') return state.registrySkillImpl(name, cwd);
      const list = state.registry[cwd] || [];
      const found = list.find((s) => s.name === name);
      if (!found) return undefined;
      return { ...found, content: found.content || `Body for ${name}` };
    },
  });
  return { dir, libraryDir, agentsHome, bundledSkillDir, agentsSkillsDir: path.join(agentsHome, 'skills'), service, state };
}

function ownerPeer() {
  return { principal: { kind: 'owner' } };
}

// ---------------------------------------------------------------- frontmatter

test('frontmatter: YAML scalar forms, block scalars, chomping and flags', () => {
  const raw = [
    '---',
    'name: "quoted-skill"',
    'description: "Line\\nbreak \\"quoted\\" \\u4e2d\\u6587"',
    'whenToUse: >-',
    '  Before opening',
    '  a pull request',
    'user-invocable: Off',
    'disable-model-invocation: YES',
    '---',
    '',
    'Body text',
    '',
  ].join('\n');
  const doc = fm.parseSkillDocument(raw);
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.valid, true);
  assert.equal(doc.name, 'quoted-skill');
  assert.equal(doc.description, 'Line\nbreak "quoted" 中文');
  assert.equal(doc.whenToUse, 'Before opening a pull request');
  assert.equal(doc.userInvocable, false);
  assert.equal(doc.modelInvocable, false);
  assert.equal(doc.body, 'Body text');

  const single = fm.parseSkillDocument("---\nname: 'single-skill'\ndescription: 'it''s fine # not a comment'\n---\nbody");
  assert.deepEqual(single.errors, []);
  assert.equal(single.description, "it's fine # not a comment");

  const plainMulti = fm.parseSkillDocument('---\nname: plain-skill\ndescription: first line\n  second line\n\n  new paragraph # comment\n---\n');
  assert.deepEqual(plainMulti.errors, []);
  assert.equal(plainMulti.description, 'first line second line\nnew paragraph');

  const literal = fm.parseSkillDocument('---\nname: literal-skill\ndescription: |\n  line one\n  line two\n\nuser-invocable: 0\n---\n');
  assert.deepEqual(literal.errors, []);
  assert.equal(literal.description, 'line one\nline two');
  assert.equal(literal.userInvocable, false);

  // Chomping and folding are checked on the raw scalar, before field trimming.
  assert.equal(fm.parseYamlValue('|', ['  line one', '  line two', '']).value, 'line one\nline two\n');
  assert.equal(fm.parseYamlValue('|-', ['  only line', '']).value, 'only line');
  assert.equal(fm.parseYamlValue('|+', ['  kept', '', '']).value, 'kept\n\n\n');
  assert.equal(fm.parseYamlValue('|2', ['  explicit', '  indent']).value, 'explicit\nindent\n');
  assert.equal(fm.parseYamlValue('>', ['  line one', '  line two', '', '  para two', '']).value, 'line one line two\npara two\n');
  assert.equal(fm.parseYamlValue('>-', ['  line one', '  line two']).value, 'line one line two');
  assert.equal(fm.parseYamlValue('>', ['  line one', '', '  para two']).value, 'line one\npara two\n');
  assert.equal(fm.parseYamlValue('"a\\tb"', []).value, 'a\tb');
  assert.equal(fm.parseYamlValue("'a''b'", []).value, "a'b");

  const strip = fm.parseSkillDocument('---\nname: strip-skill\ndescription: |-\n  only line\nwhenToUse: |+\n  kept\n\n---\n');
  assert.equal(strip.description, 'only line');
  assert.equal(strip.whenToUse, 'kept');

  for (const [value, expected] of [
    ['true', true],
    ['FALSE', false],
    ['yes', true],
    ['No', false],
    ['on', true],
    ['OFF', false],
    ['1', true],
    ['0', false],
  ]) {
    const d = fm.parseSkillDocument(`---\nname: flags-skill\ndescription: d\nuser-invocable: ${value}\n---\n`);
    assert.deepEqual(d.errors, [], `flag ${value}`);
    assert.equal(d.userInvocable, expected, `flag ${value}`);
  }
});

test('frontmatter: error codes, fieldErrors and best-effort body', () => {
  const missing = fm.parseSkillDocument('Just markdown\n\nno frontmatter');
  assert.deepEqual(missing.errors, ['missing_frontmatter']);
  assert.equal(missing.body, 'Just markdown\n\nno frontmatter');
  assert.equal(missing.valid, false);

  const unclosed = fm.parseSkillDocument('---\nname: x\ndescription: d\nbody text');
  assert.deepEqual(unclosed.errors, ['unclosed_frontmatter']);
  assert.equal(unclosed.body, 'name: x\ndescription: d\nbody text');

  const noName = fm.parseSkillDocument('---\ndescription: d\n---\n');
  assert.deepEqual(noName.errors, ['missing_name']);
  assert.equal(noName.fieldErrors.name, 'missing_name');

  const badName = fm.parseSkillDocument('---\nname: Bad_Name\ndescription: d\n---\n');
  assert.deepEqual(badName.errors, ['invalid_name']);
  assert.equal(badName.fieldErrors.name, 'invalid_name');

  const reserved = fm.parseSkillDocument('---\nname: con\ndescription: d\n---\n');
  assert.ok(reserved.errors.includes('invalid_name'));
  assert.equal(reserved.fieldErrors.name, 'reserved_name');
  for (const device of ['prn', 'aux', 'nul', 'com1', 'com9', 'lpt1', 'lpt9']) {
    assert.equal(fm.parseSkillDocument(`---\nname: ${device}\ndescription: d\n---\n`).fieldErrors.name, 'reserved_name', device);
  }
  assert.equal(fm.parseSkillDocument('---\nname: com10\ndescription: d\n---\n').valid, true);

  const noDesc = fm.parseSkillDocument('---\nname: some-skill\ndescription: ""\n---\n');
  assert.deepEqual(noDesc.errors, ['missing_description']);
  assert.equal(noDesc.fieldErrors.description, 'missing_description');

  const badFlag = fm.parseSkillDocument('---\nname: some-skill\ndescription: d\nuser-invocable: maybe\n---\n');
  assert.deepEqual(badFlag.errors, ['invalid_invocation']);
  assert.equal(badFlag.fieldErrors['user-invocable'], 'invalid_invocation');
  assert.equal(badFlag.userInvocable, true);

  const badQuote = fm.parseSkillDocument('---\nname: "unterminated\ndescription: d\n---\n');
  assert.ok(badQuote.errors.includes('invalid_frontmatter'));

  const stray = fm.parseSkillDocument('---\nname: stray-skill\ndescription: d\nthis is not yaml\n---\n');
  assert.ok(stray.errors.includes('invalid_frontmatter'));

  const crlf = fm.parseSkillDocument('---\r\nname: crlf-skill\r\ndescription: Windows lines\r\n---\r\n\r\nBody\r\n');
  assert.deepEqual(crlf.errors, []);
  assert.equal(crlf.name, 'crlf-skill');
  assert.equal(crlf.body, 'Body');
});

test('frontmatter: unknown blocks survive structured formatting and name rewriting', () => {
  const raw = [
    '---',
    'name: "orig-skill"',
    'description: "Original description"',
    'license: MIT',
    'metadata:',
    '  owner: team-a',
    '  nested:',
    '    - one',
    '    - two',
    '  quoted: "keep: this"',
    'user-invocable: false',
    '---',
    '',
    '# Heading',
    '',
    'Original body.',
    '',
  ].join('\n');
  const doc = fm.parseSkillDocument(raw);
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.unknownBlocks.length, 2);
  assert.equal(doc.unknownBlocks[0].key, 'license');
  assert.equal(
    doc.unknownBlocks[1].text,
    ['metadata:', '  owner: team-a', '  nested:', '    - one', '    - two', '  quoted: "keep: this"'].join('\n'),
  );

  const rebuilt = fm.buildSkillContent({
    name: 'orig-skill',
    description: 'New description',
    whenToUse: 'When testing',
    modelInvocable: false,
    userInvocable: true,
    body: 'New body.',
    unknownBlocks: doc.unknownBlocks,
  });
  assert.ok(rebuilt.includes('description: "New description"\n'));
  assert.ok(rebuilt.includes('name: "orig-skill"\n'));
  assert.ok(rebuilt.includes('disable-model-invocation: true\n'));
  assert.ok(rebuilt.includes('whenToUse: "When testing"\n'));
  const metadataBlock = ['metadata:', '  owner: team-a', '  nested:', '    - one', '    - two', '  quoted: "keep: this"'].join('\n');
  assert.ok(rebuilt.includes(metadataBlock));
  assert.ok(rebuilt.includes('license: MIT'));
  assert.ok(rebuilt.endsWith('---\n\nNew body.\n'));
  const reparsed = fm.parseSkillDocument(rebuilt);
  assert.deepEqual(reparsed.errors, []);
  assert.equal(reparsed.body, 'New body.');
  assert.equal(reparsed.modelInvocable, false);
  assert.equal(reparsed.unknownBlocks.length, 2);
  assert.equal(reparsed.unknownBlocks[0].text, 'license: MIT');
  assert.equal(reparsed.unknownBlocks[1].text, metadataBlock);

  const renamed = fm.renameSkillInRaw(raw, 'renamed-skill');
  assert.ok(renamed.includes('name: "renamed-skill"\n'));
  assert.ok(renamed.includes('description: "Original description"\n'));
  assert.ok(renamed.includes('user-invocable: false\n'));
  assert.ok(renamed.includes(metadataBlock));
  assert.ok(renamed.includes('license: MIT'));
  assert.ok(renamed.endsWith('---\n\n# Heading\n\nOriginal body.\n'));
  assert.equal(fm.parseSkillDocument(renamed).name, 'renamed-skill');

  // Leading comments before name survive the rename; CRLF becomes LF + trailing newline.
  const commented = '---\n# keep comment\nname: old-name\ndescription: d\nmetadata:\n  a: 1\n---\nbody';
  const r2 = fm.renameSkillInRaw(commented.replace(/\n/g, '\r\n'), 'new-name');
  assert.equal(
    r2,
    '---\n# keep comment\nname: "new-name"\ndescription: d\nmetadata:\n  a: 1\n---\nbody\n',
  );

  assert.equal(fm.normalizeRawContent('---\r\nname: x\r\n---'), '---\nname: x\n---\n');
  assert.equal(fm.normalizeRawContent('a\n'), 'a\n');
});

// ---------------------------------------------------------------- zip

test('zip: roundtrip, method choice, UTF-8 flag, Unix mode and Chinese names', () => {
  const compressible = Buffer.alloc(4096, 0x61);
  const random = randomBytes(512);
  const entries = [
    { name: 'demo/zeros.bin', data: compressible },
    { name: 'demo/SKILL.md', data: 'hello skill\n' },
    { name: 'demo/random.bin', data: random },
    { name: 'demo/empty.txt', data: Buffer.alloc(0) },
    { name: 'demo/资源/参考 文档.md', data: '中文内容' },
  ];
  const zip = createZip(entries);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  // first entry uses deflate + UTF-8 flag
  assert.equal(zip.readUInt16LE(6) & 0x0800, 0x0800);
  assert.equal(zip.readUInt16LE(8), 8);
  const read = readZip(zip);
  assert.equal(read.fileCount, entries.length);
  for (const e of entries) {
    const found = read.entries.find((x) => x.path === e.name);
    assert.ok(found, `entry ${e.name}`);
    assert.deepEqual(found.data, Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data), e.name);
  }
  // central directory: made-by Unix (3), external attrs carry 0o100644
  const eocd = zip.length - 22;
  const cdOffset = zip.readUInt32LE(eocd + 16);
  assert.equal(zip.readUInt32LE(cdOffset), 0x02014b50);
  assert.equal(zip.readUInt16LE(cdOffset + 4) >> 8, 3);
  assert.equal(zip.readUInt32LE(cdOffset + 38) >>> 16, 0o100644);

  // Random data does not compress: store fallback (method 0) for that entry.
  const storeOnly = createZip([{ name: 'r.bin', data: random }]);
  assert.equal(storeOnly.readUInt16LE(8), 0);
  // Highly compressible data: deflate.
  const deflated = createZip([{ name: 'z.bin', data: compressible }]);
  assert.equal(deflated.readUInt16LE(8), 8);
  assert.ok(deflated.length < compressible.length);

  assert.throws(() => readZip(Buffer.from('not a zip at all, definitely not')), (err) => err instanceof ZipError && err.code === 'invalid_archive');
  assert.throws(() => readZip(zip.subarray(0, 40)), (err) => err instanceof ZipError && err.code === 'invalid_archive');
});

test('zip: rejects dangerous paths, duplicates and file/directory conflicts', () => {
  for (const bad of ['../evil.md', 'a/../../evil.md', '/abs.md', 'C:/drive.md', 'c:\\drive.md', 'a/b:ads.txt', 'CON.txt', 'dir/Lpt1', 'dir/name. ', 'dir/name.', 'dir/tab\tname', 'dir/nul', 'a//b']) {
    assert.equal(normalizeZipEntryName(bad).ok, false, `expected rejection: ${JSON.stringify(bad)}`);
  }
  assert.equal(normalizeZipEntryName('ok\\windows\\path.md').path, 'ok/windows/path.md');
  assert.equal(normalizeZipEntryName('./leading/dot.md').path, 'leading/dot.md');
  assert.equal(normalizeZipEntryName('folder/').isDirectory, true);

  const traversal = buildRawZip([{ name: '../evil.txt', data: 'x' }]);
  assert.throws(() => readZip(traversal), (err) => err instanceof ZipError && err.code === 'invalid_archive');
  const ads = buildRawZip([{ name: 'a/file:stream', data: 'x' }]);
  assert.throws(() => readZip(ads), (err) => err instanceof ZipError && err.code === 'invalid_archive');
  const reserved = buildRawZip([{ name: 'COM1', data: 'x' }]);
  assert.throws(() => readZip(reserved), (err) => err instanceof ZipError && err.code === 'invalid_archive');
  const backslashTraversal = buildRawZip([{ name: '..\\evil.txt', data: 'x' }]);
  assert.throws(() => readZip(backslashTraversal), (err) => err instanceof ZipError && err.code === 'invalid_archive');

  const duplicate = buildRawZip([
    { name: 'a.txt', data: '1' },
    { name: 'a.txt', data: '2' },
  ]);
  assert.throws(() => readZip(duplicate), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /Duplicate/.test(err.message));

  const fileDir = buildRawZip([
    { name: 'a', data: 'file' },
    { name: 'a/b.txt', data: 'inside' },
  ]);
  assert.throws(() => readZip(fileDir), (err) => err instanceof ZipError && err.code === 'invalid_archive');

  const dirFile = buildRawZip([
    { name: 'a/', data: '', externalAttrs: (0o040755 << 16) >>> 0 },
    { name: 'a', data: 'file' },
  ]);
  assert.throws(() => readZip(dirFile), (err) => err instanceof ZipError && err.code === 'invalid_archive');
});

test('zip: rejects encrypted, symlink, unsupported methods, zip64 and bad local headers', () => {
  const encrypted = buildRawZip([{ name: 'a.txt', data: 'x', flags: 0x0001 }]);
  assert.throws(() => readZip(encrypted), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /Encrypted/.test(err.message));

  const symlink = buildRawZip([{ name: 'link', data: '/etc/passwd', externalAttrs: (0o120777 << 16) >>> 0 }]);
  assert.throws(() => readZip(symlink), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /Symbolic/.test(err.message));

  const bzip = buildRawZip([{ name: 'a.txt', data: 'x', method: 12, payload: Buffer.from('xxxx'), localMethod: 12 }]);
  assert.throws(() => readZip(bzip), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /Unsupported/.test(err.message));

  const zip64Count = buildRawZip([{ name: 'a.txt', data: 'x' }], { entriesTotal: 0xffff, entriesOnDisk: 0xffff });
  assert.throws(() => readZip(zip64Count), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /ZIP64/.test(err.message));

  const extra64 = Buffer.alloc(4 + 8);
  extra64.writeUInt16LE(0x0001, 0);
  extra64.writeUInt16LE(8, 2);
  const zip64Extra = buildRawZip([{ name: 'a.txt', data: 'x', extra: extra64 }]);
  assert.throws(() => readZip(zip64Extra), (err) => err instanceof ZipError && err.code === 'invalid_archive');

  const badLocal = buildRawZip([{ name: 'a.txt', data: 'x' }]);
  badLocal.writeUInt32LE(0xdeadbeef, 0);
  assert.throws(() => readZip(badLocal), (err) => err instanceof ZipError && err.code === 'invalid_archive');

  const badCrc = buildRawZip([{ name: 'a.txt', data: 'x', crc: 12345 }]);
  assert.throws(() => readZip(badCrc), (err) => err instanceof ZipError && err.code === 'invalid_archive' && /CRC/.test(err.message));
});

test('zip: file count / size limits and deflate bomb protection', () => {
  const many = createZip(Array.from({ length: 4 }, (_, i) => ({ name: `f${i}.txt`, data: 'x' })));
  assert.throws(() => readZip(many, { maxFiles: 3 }), (err) => err instanceof ZipError && err.code === 'too_large');

  const big = createZip([{ name: 'big.txt', data: Buffer.alloc(5000, 0x61) }]);
  assert.throws(() => readZip(big, { maxFileSize: 1000 }), (err) => err instanceof ZipError && err.code === 'too_large');

  const two = createZip([
    { name: 'a.txt', data: Buffer.alloc(800, 0x61) },
    { name: 'b.txt', data: Buffer.alloc(800, 0x62) },
  ]);
  assert.throws(() => readZip(two, { maxTotalSize: 1000 }), (err) => err instanceof ZipError && err.code === 'too_large');
  // Same archive passes with default (larger) limits.
  assert.equal(readZip(two).fileCount, 2);

  // Bomb: central directory lies about the uncompressed size; inflate hits maxOutputLength.
  const zeros = Buffer.alloc(12 * 1024 * 1024, 0);
  const bomb = buildRawZip([{ name: 'bomb.bin', data: zeros, uncompSize: 64 }]);
  assert.ok(bomb.length < 200 * 1024, `bomb archive should be small (${bomb.length})`);
  assert.throws(
    () => readZip(bomb, { maxFiles: 10, maxFileSize: 1024 * 1024, maxTotalSize: 4 * 1024 * 1024 }),
    (e) => e instanceof ZipError && e.code === 'too_large',
  );

  // Honest size over the declared per-file limit is rejected before inflating.
  const honest = buildRawZip([{ name: 'big.txt', data: Buffer.alloc(2000, 0x61) }]);
  assert.throws(
    () => readZip(honest, { maxFileSize: 1000, maxTotalSize: 5000 }),
    (e) => e instanceof ZipError && e.code === 'too_large',
  );
});

test('zip: UTF-8, GBK and latin1 filename decoding; single skill root detection', () => {
  // UTF-8 name with the flag set.
  const utf8Name = buildRawZip([{ name: '中文/参考.md', data: 'x', flags: 0x0800 }]);
  assert.equal(readZip(utf8Name).entries[0].path, '中文/参考.md');

  // GBK bytes for "参考.md" without the UTF-8 flag: B2 CE BF BC 2E 6D 64.
  const gbkName = buildRawZip([{ name: Buffer.from([0xb2, 0xce, 0xbf, 0xbc, 0x2e, 0x6d, 0x64]), data: 'x', flags: 0 }]);
  assert.equal(readZip(gbkName).entries[0].path, '参考.md');

  // Single latin1 byte 0xE9 is neither valid UTF-8 nor valid GBK; latin1 fallback wins.
  const latinName = buildRawZip([{ name: Buffer.from([0xe9, 0x2e, 0x6d, 0x64]), data: 'x', flags: 0 }]);
  assert.equal(readZip(latinName).entries[0].path, 'é.md');

  const sk = (name) => skillText({ name });
  const root = extractSkillArchive(
    createZip([
      zipFile('SKILL.md', sk('root-skill')),
      zipFile('references/a.md', 'ref'),
      zipFile('__MACOSX/._SKILL.md', 'junk'),
      zipFile('.DS_Store', 'junk'),
      zipFile('Thumbs.db', 'junk'),
    ]),
  );
  assert.equal(root.rootPrefix, '');
  assert.deepEqual(root.files.map((f) => f.path).sort(), ['SKILL.md', 'references/a.md']);

  const wrapped = extractSkillArchive(
    createZip([
      zipFile('my-folder/SKILL.md', sk('wrapped-skill')),
      zipFile('my-folder/scripts/run.sh', 'echo hi'),
      zipFile('__MACOSX/whatever', 'junk'),
      zipFile('my-folder/.DS_Store', 'junk'),
    ]),
  );
  assert.equal(wrapped.rootPrefix, 'my-folder/');
  assert.deepEqual(wrapped.files.map((f) => f.path).sort(), ['SKILL.md', 'scripts/run.sh']);

  assert.throws(
    () => extractSkillArchive(zipFile ? createZip([zipFile('other/readme.md', 'no skill')]) : null),
    (e) => e instanceof ZipError && e.code === 'invalid_archive',
  );
  assert.throws(
    () =>
      extractSkillArchive(
        createZip([zipFile('SKILL.md', sk('one')), zipFile('nested/SKILL.md', sk('two'))]),
      ),
    (e) => e instanceof ZipError && e.code === 'invalid_archive' && /multiple skill roots/.test(e.message),
  );
  assert.throws(
    () => extractSkillArchive(createZip([zipFile('a/SKILL.md', sk('one')), zipFile('b/SKILL.md', sk('two'))])),
    (e) => e instanceof ZipError && e.code === 'invalid_archive',
  );
  assert.throws(
    () => extractSkillArchive(createZip([zipFile('a/b/SKILL.md', sk('deep'))])),
    (e) => e instanceof ZipError && e.code === 'invalid_archive',
  );
  assert.throws(
    () => extractSkillArchive(createZip([zipFile('__MACOSX/._x', 'junk')])),
    (e) => e instanceof ZipError && e.code === 'invalid_archive',
  );
});

// ---------------------------------------------------------------- service: library CRUD

test('service: create, state, detail, structured update preserving unknown blocks, raw save', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    let state = await service.getState();
    assert.equal(state.libraryDir, path.resolve(libraryDir));
    assert.equal(state.skills.length, 0);
    assert.deepEqual(state.counts, { total: 0, library: 0, project: 0, external: 0, invalid: 0, shadowed: 0 });
    assert.deepEqual(state.capabilities, { canEdit: true, canImport: true, canExport: true, maxImportBytes: 10485760 });
    assert.ok(!Number.isNaN(Date.parse(state.generatedAt)));

    const saved = await service.saveSkill({
      name: 'code-review',
      description: 'Review a change for correctness and missing tests.',
      whenToUse: 'Before opening a pull request',
      body: '## Steps\n\n1. Read the diff.',
      modelInvocable: true,
      userInvocable: false,
    });
    assert.equal(saved.id, 'lib:dir:code-review');
    assert.equal(saved.skill.valid, true);
    assert.equal(saved.skill.kind, 'bundle');
    assert.equal(saved.skill.source, 'library');
    assert.equal(saved.skill.origin, 'library');
    assert.equal(saved.skill.editable, true);
    assert.equal(saved.skill.readOnly, false);
    assert.equal(saved.skill.userInvocable, false);
    assert.equal(saved.skill.modelInvocable, true);
    assert.equal(saved.skill.whenToUse, 'Before opening a pull request');
    assert.equal(saved.skill.workspace, null);
    assert.equal(saved.skill.shadowedBy, null);
    assert.equal(saved.skill.duplicateInLibrary, false);
    assert.deepEqual(saved.skill.errors, []);
    assert.equal(saved.skill.path, path.join(libraryDir, 'code-review', 'SKILL.md'));

    const file = path.join(libraryDir, 'code-review', 'SKILL.md');
    const text = await fsp.readFile(file, 'utf8');
    assert.ok(text.includes('name: "code-review"\n'));
    assert.ok(text.includes('description: "Review a change for correctness and missing tests."\n'));
    assert.ok(text.includes('whenToUse: "Before opening a pull request"\n'));
    assert.ok(text.includes('disable-model-invocation: false\n'));
    assert.ok(text.includes('user-invocable: false\n'));
    assert.ok(text.endsWith('---\n\n## Steps\n\n1. Read the diff.\n'));
    assert.ok(!text.includes('\r'));

    state = await service.getState();
    assert.deepEqual(state.counts, { total: 1, library: 1, project: 0, external: 0, invalid: 0, shadowed: 0 });

    const detail = (await service.getDetail(saved.id)).skill;
    assert.equal(detail.body, '## Steps\n\n1. Read the diff.');
    assert.equal(detail.raw, text);
    assert.deepEqual(detail.files, [{ path: 'SKILL.md', size: Buffer.byteLength(text, 'utf8') }]);
    assert.ok(!Number.isNaN(Date.parse(detail.updatedAt)));
    assert.equal(detail.description, 'Review a change for correctness and missing tests.');

    // Add unknown frontmatter blocks (with nested metadata), then structured-save: they must survive.
    const withMeta = text.replace(
      '---\n\n## Steps',
      'license: MIT\nmetadata:\n  owner: team-a\n  nested:\n    - one\n    - two\n  quoted: "keep: this"\n---\n\n## Steps',
    );
    await fsp.writeFile(file, withMeta);
    const updated = await service.saveSkill({
      id: saved.id,
      name: 'code-review',
      description: 'Updated description',
      whenToUse: 'During review',
      body: 'New body',
      modelInvocable: false,
      userInvocable: true,
    });
    assert.equal(updated.id, 'lib:dir:code-review');
    const afterText = await fsp.readFile(file, 'utf8');
    const metaBlock = ['metadata:', '  owner: team-a', '  nested:', '    - one', '    - two', '  quoted: "keep: this"'].join('\n');
    assert.ok(afterText.includes(metaBlock));
    assert.ok(afterText.includes('license: MIT'));
    assert.ok(afterText.includes('description: "Updated description"\n'));
    assert.ok(afterText.includes('whenToUse: "During review"\n'));
    assert.ok(afterText.includes('disable-model-invocation: true\n'));
    assert.ok(afterText.includes('user-invocable: true\n'));
    assert.ok(afterText.endsWith('---\n\nNew body\n'));
    assert.equal((await service.getDetail(saved.id)).skill.modelInvocable, false);
    assert.equal((await service.getDetail(saved.id)).skill.body, 'New body');

    // Raw save: CRLF normalized to LF, trailing newline added, content otherwise verbatim.
    const raw = '---\r\nname: "code-review"\r\ndescription: >-\r\n  raw   description\r\nmetadata:\r\n  owner: raw-team\r\n# comment\r\n---\r\n\r\nRaw body   \r\n';
    const rawSaved = await service.saveSkill({ id: saved.id, rawContent: raw });
    assert.equal(rawSaved.id, 'lib:dir:code-review');
    const rawText = await fsp.readFile(file, 'utf8');
    assert.equal(
      rawText,
      '---\nname: "code-review"\ndescription: >-\n  raw   description\nmetadata:\n  owner: raw-team\n# comment\n---\n\nRaw body   \n',
    );
    const rawDetail = (await service.getDetail(saved.id)).skill;
    assert.equal(rawDetail.description, 'raw   description');
    assert.equal(rawDetail.raw, rawText);
    assert.equal(rawDetail.body, 'Raw body');

    // Raw validation failure leaves the file byte-identical.
    const before = await fsp.readFile(file, 'utf8');
    await expectError(
      () => service.saveSkill({ id: saved.id, rawContent: '---\nname: "bad name"\ndescription: ""\nuser-invocable: sometimes\n---\n' }),
      { status: 422, code: 'invalid_skill', fieldErrors: { name: 'invalid_name', description: 'missing_description', 'user-invocable': 'invalid_invocation' } },
    );
    assert.equal(await fsp.readFile(file, 'utf8'), before);

    await expectError(() => service.saveSkill({ id: saved.id, rawContent: '---\nname: aux\ndescription: d\n---\n' }), {
      status: 422,
      code: 'invalid_skill',
      fieldErrors: { name: 'reserved_name' },
    });
    await expectError(() => service.saveSkill({ name: 'CON', description: 'd' }), { status: 422, code: 'invalid_skill', fieldErrors: { name: 'reserved_name' } });
    await expectError(() => service.saveSkill({ name: 'bad name', description: '' }), {
      status: 422,
      code: 'invalid_skill',
      fieldErrors: { name: 'invalid_name', description: 'missing_description' },
    });
    await expectError(() => service.saveSkill({ name: 'ok-name', description: 'd', modelInvocable: 'yes', userInvocable: 1 }), {
      status: 422,
      code: 'invalid_skill',
      fieldErrors: { modelInvocable: 'invalid_invocation', userInvocable: 'invalid_invocation' },
    });
    assert.equal(await fsp.readFile(file, 'utf8'), before);
    assert.equal((await service.getState()).skills.length, 1);
    assert.equal(await pathExists(path.join(libraryDir, 'ok-name')), false);

    // A structured save into a fresh name creates a bundle; ids are never derived from client paths.
    const second = await service.saveSkill({ name: 'second-skill', description: 'Second', body: 'Second body' });
    assert.equal(second.id, 'lib:dir:second-skill');
    state = await service.getState();
    assert.deepEqual(state.skills.map((s) => s.name), ['code-review', 'second-skill']);
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('service: library conflicts, bundle rename, flat CRUD and flat rename', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    const created = await service.saveSkill({ name: 'alpha', description: 'Alpha skill', body: 'Alpha body' });
    assert.equal(created.id, 'lib:dir:alpha');

    const conflict = await expectError(() => service.saveSkill({ name: 'alpha', description: 'dup' }), { status: 409, code: 'conflict' });
    assert.equal(conflict.fieldErrors.name, 'conflict');

    // Occupied <libraryDir>/<name> without a skill: 409, occupant untouched.
    await fsp.mkdir(path.join(libraryDir, 'occupied'), { recursive: true });
    await fsp.writeFile(path.join(libraryDir, 'occupied', 'notes.txt'), 'mine');
    const occupied = await expectError(() => service.saveSkill({ name: 'occupied', description: 'x' }), { status: 409, code: 'conflict' });
    assert.equal(occupied.fieldErrors.name, 'conflict');
    assert.equal(await fsp.readFile(path.join(libraryDir, 'occupied', 'notes.txt'), 'utf8'), 'mine');
    assert.equal(await pathExists(path.join(libraryDir, 'occupied', 'SKILL.md')), false);

    // Bundle rename keeps the directory and the id.
    const renamed = await service.saveSkill({ id: created.id, name: 'alpha-v2', description: 'Alpha v2', body: 'v2 body' });
    assert.equal(renamed.id, 'lib:dir:alpha');
    assert.equal(renamed.skill.name, 'alpha-v2');
    assert.equal(await pathExists(path.join(libraryDir, 'alpha', 'SKILL.md')), true);
    assert.equal(await pathExists(path.join(libraryDir, 'alpha-v2')), false);

    await service.saveSkill({ name: 'beta', description: 'Beta' });
    const beforeAlpha = await fsp.readFile(path.join(libraryDir, 'alpha', 'SKILL.md'), 'utf8');
    await expectError(() => service.saveSkill({ id: renamed.id, name: 'beta', description: 'clash' }), { status: 409, code: 'conflict' });
    assert.equal(await fsp.readFile(path.join(libraryDir, 'alpha', 'SKILL.md'), 'utf8'), beforeAlpha);

    // Flat file discovery.
    const flatText = skillText({ name: 'flat-one', description: 'Flat one', body: 'Flat body' });
    await writeDeep(path.join(libraryDir, 'flat-one.md'), flatText);
    let state = await service.getState();
    let flatSummary = state.skills.find((s) => s.id === 'lib:file:flat-one.md');
    assert.ok(flatSummary);
    assert.equal(flatSummary.kind, 'flat');
    assert.equal(flatSummary.valid, true);
    assert.equal(flatSummary.name, 'flat-one');
    assert.equal(flatSummary.path, path.join(libraryDir, 'flat-one.md'));
    const flatDetail = (await service.getDetail('lib:file:flat-one.md')).skill;
    assert.equal(flatDetail.body, 'Flat body');
    assert.equal(flatDetail.raw, flatText);
    assert.deepEqual(flatDetail.files, [{ path: 'SKILL.md', size: Buffer.byteLength(flatText, 'utf8') }]);

    // Flat edit without a name change stays in place.
    const flatEdited = await service.saveSkill({ id: 'lib:file:flat-one.md', name: 'flat-one', description: 'Flat edited', body: 'Flat edited body' });
    assert.equal(flatEdited.id, 'lib:file:flat-one.md');
    assert.equal(await pathExists(path.join(libraryDir, 'flat-one.md')), true);

    // Flat rename: new file, old file gone, response carries the new id.
    const flatRenamed = await service.saveSkill({ id: 'lib:file:flat-one.md', name: 'flat-two', description: 'Flat two', body: 'Flat two body' });
    assert.equal(flatRenamed.id, 'lib:file:flat-two.md');
    assert.equal(flatRenamed.skill.name, 'flat-two');
    assert.equal(await pathExists(path.join(libraryDir, 'flat-one.md')), false);
    assert.equal(await pathExists(path.join(libraryDir, 'flat-two.md')), true);
    await expectError(() => service.getDetail('lib:file:flat-one.md'), { status: 404, code: 'not_found' });
    assert.equal((await service.getDetail('lib:file:flat-two.md')).skill.body, 'Flat two body');

    // Rename onto an existing skill name: 409, original file intact.
    await writeDeep(path.join(libraryDir, 'flat-three.md'), skillText({ name: 'flat-three', description: 'Three' }));
    const beforeTwo = await fsp.readFile(path.join(libraryDir, 'flat-two.md'), 'utf8');
    await expectError(() => service.saveSkill({ id: 'lib:file:flat-two.md', name: 'flat-three', description: 'x' }), { status: 409, code: 'conflict' });
    assert.equal(await fsp.readFile(path.join(libraryDir, 'flat-two.md'), 'utf8'), beforeTwo);

    // Rename target file occupied by a differently named skill: still 409 (path not free).
    await writeDeep(path.join(libraryDir, 'flat-four.md'), skillText({ name: 'other-name', description: 'Four' }));
    await expectError(() => service.saveSkill({ id: 'lib:file:flat-two.md', name: 'flat-four', description: 'x' }), { status: 409, code: 'conflict' });
    assert.equal(await fsp.readFile(path.join(libraryDir, 'flat-two.md'), 'utf8'), beforeTwo);
    assert.equal(await fsp.readFile(path.join(libraryDir, 'flat-four.md'), 'utf8'), skillText({ name: 'other-name', description: 'Four' }));

    // Invalid flat file (no frontmatter): listed, editable, repairable; a name change renames the file.
    await writeDeep(path.join(libraryDir, 'broken-flat.md'), 'not a skill at all\n');
    state = await service.getState();
    const broken = state.skills.find((s) => s.id === 'lib:file:broken-flat.md');
    assert.ok(broken);
    assert.equal(broken.valid, false);
    assert.equal(broken.editable, true);
    assert.ok(broken.errors.includes('missing_frontmatter'));
    assert.equal(broken.name, 'broken-flat');
    const brokenDetail = (await service.getDetail('lib:file:broken-flat.md')).skill;
    assert.equal(brokenDetail.raw, 'not a skill at all\n');
    assert.equal(brokenDetail.body, 'not a skill at all');
    const repaired = await service.saveSkill({ id: 'lib:file:broken-flat.md', name: 'fixed-flat', description: 'Repaired', body: 'Fresh' });
    assert.equal(repaired.id, 'lib:file:fixed-flat.md');
    assert.equal(repaired.skill.valid, true);
    assert.equal(repaired.skill.name, 'fixed-flat');
    assert.equal(await pathExists(path.join(libraryDir, 'broken-flat.md')), false);
    assert.equal(await pathExists(path.join(libraryDir, 'fixed-flat.md')), true);
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('service: invalid library entries, repair, deletion, read-only ids and id validation', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    await fsp.mkdir(path.join(libraryDir, 'no-skill'), { recursive: true });
    await writeDeep(path.join(libraryDir, 'bad-header', 'SKILL.md'), 'no frontmatter here\n\nJust text body\n');
    await writeDeep(path.join(libraryDir, 'bad-name', 'SKILL.md'), '---\nname: Bad_Name\ndescription: "Bad name"\n---\n\nbody\n');
    const goodText = skillText({ name: 'good-one', description: 'Good one', body: 'Good body' });
    await writeDeep(path.join(libraryDir, 'good-one', 'SKILL.md'), goodText);
    await writeDeep(path.join(libraryDir, 'good-one', 'references', 'ref.md'), 'Reference');
    await writeDeep(path.join(libraryDir, 'good-one', '.DS_Store'), 'junk');
    await writeDeep(path.join(libraryDir, 'good-one', 'Thumbs.db'), 'junk');
    await fsp.mkdir(path.join(libraryDir, 'Thumbs.db'), { recursive: true });
    await writeDeep(path.join(libraryDir, '.hidden-dir', 'SKILL.md'), skillText({ name: 'hidden', description: 'x' }));
    await writeDeep(path.join(libraryDir, '.hidden.md'), skillText({ name: 'hidden-two', description: 'x' }));
    await writeDeep(path.join(libraryDir, '.system', 'sys', 'SKILL.md'), skillText({ name: 'sys-skill', description: 'sys' }));
    await writeDeep(path.join(libraryDir, 'notes.txt'), 'not a skill');

    let state = await service.getState();
    assert.deepEqual(state.skills.map((s) => s.id).sort(), ['lib:dir:bad-header', 'lib:dir:bad-name', 'lib:dir:good-one', 'lib:dir:no-skill']);
    assert.deepEqual(state.counts, { total: 4, library: 4, project: 0, external: 0, invalid: 3, shadowed: 0 });
    const noSkill = state.skills.find((s) => s.id === 'lib:dir:no-skill');
    assert.equal(noSkill.valid, false);
    assert.equal(noSkill.editable, true);
    assert.ok(noSkill.errors.includes('missing_frontmatter'));
    assert.equal(noSkill.name, 'no-skill');
    assert.equal(noSkill.path, path.join(libraryDir, 'no-skill', 'SKILL.md'));

    let d = (await service.getDetail('lib:dir:no-skill')).skill;
    assert.equal(d.raw, '');
    assert.equal(d.body, '');
    assert.deepEqual(d.files, []);

    d = (await service.getDetail('lib:dir:bad-header')).skill;
    assert.equal(d.raw, 'no frontmatter here\n\nJust text body\n');
    assert.equal(d.body, 'no frontmatter here\n\nJust text body');
    assert.ok(d.errors.includes('missing_frontmatter'));
    assert.equal(d.valid, false);

    d = (await service.getDetail('lib:dir:bad-name')).skill;
    assert.equal(d.name, 'Bad_Name');
    assert.ok(d.errors.includes('invalid_name'));
    assert.equal(d.body, 'body');

    d = (await service.getDetail('lib:dir:good-one')).skill;
    assert.deepEqual(d.files, [
      { path: 'SKILL.md', size: Buffer.byteLength(goodText, 'utf8') },
      { path: 'references/ref.md', size: 'Reference'.length },
    ]);

    // Repair a bundle that is missing SKILL.md using the directory it already owns.
    const repaired = await service.saveSkill({ id: 'lib:dir:no-skill', name: 'repaired-skill', description: 'Now valid', body: 'Repaired body' });
    assert.equal(repaired.id, 'lib:dir:no-skill');
    assert.equal(repaired.skill.valid, true);
    assert.equal(repaired.skill.name, 'repaired-skill');
    assert.equal(await pathExists(path.join(libraryDir, 'no-skill', 'SKILL.md')), true);

    // Raw save on an invalid entry validates first and leaves the original file untouched.
    await expectError(() => service.saveSkill({ id: 'lib:dir:bad-header', rawContent: 'still bad' }), { status: 422, code: 'invalid_skill' });
    assert.equal(await fsp.readFile(path.join(libraryDir, 'bad-header', 'SKILL.md'), 'utf8'), 'no frontmatter here\n\nJust text body\n');

    const repairedName = await service.saveSkill({ id: 'lib:dir:bad-name', name: 'good-name', description: 'Fixed', body: 'fixed body' });
    assert.equal(repairedName.id, 'lib:dir:bad-name');
    assert.equal(repairedName.skill.valid, true);
    assert.equal(repairedName.skill.name, 'good-name');

    await expectError(() => service.getDetail('lib:dir:missing'), { status: 404, code: 'not_found' });
    await expectError(() => service.saveSkill({ id: 'lib:dir:missing', name: 'new-thing', description: 'd' }), { status: 404, code: 'not_found' });
    await expectError(() => service.deleteSkill('lib:file:missing.md'), { status: 404, code: 'not_found' });
    await expectError(() => service.deleteSkill('lib:dir:good-name'), { status: 404, code: 'not_found' });

    // Delete a bundle: whole directory including resources; deleting again is 404.
    const res = await service.deleteSkill('lib:dir:good-one');
    assert.equal(res.id, 'lib:dir:good-one');
    assert.equal(await pathExists(path.join(libraryDir, 'good-one')), false);
    await expectError(() => service.deleteSkill('lib:dir:good-one'), { status: 404, code: 'not_found' });

    // Path-escape attempts are rejected as invalid ids; the library root stays intact.
    for (const badId of [
      'lib:dir:.',
      'lib:dir:..',
      'lib:dir:..%2Fgood-one',
      'lib:dir:a%2Fb',
      'lib:dir:%2E%2E',
      'lib:file:..%2Fgood-one.md',
      'lib:dir:.system',
      'lib:dir:CON',
      'lib:dir:a%00b',
      'lib:dir:a%5Cb',
      'lib:file:not-markdown.txt',
      'lib:dir:a:b',
    ]) {
      await expectError(() => service.deleteSkill(badId), { status: 400, code: 'invalid_id' });
    }
    assert.equal(await pathExists(libraryDir), true);
    // Renaming a bundle changes the frontmatter name but keeps its directory.
    assert.equal(await pathExists(path.join(libraryDir, 'bad-name', 'SKILL.md')), true);
    assert.equal(await pathExists(path.join(libraryDir, 'good-name')), false);
    assert.equal(await pathExists(path.join(libraryDir, '.system', 'sys', 'SKILL.md')), true);
    assert.equal((await service.getState()).skills.some((s) => s.id === 'lib:dir:.system' || s.name === 'sys-skill'), false);

    // External ids are read-only for save and delete.
    const outsideSkill = path.join(env.dir, 'outside', 'SKILL.md');
    await writeDeep(outsideSkill, skillText({ name: 'outside-skill', description: 'Outside' }));
    const extId = encodeExtId(outsideSkill);
    await expectError(() => service.deleteSkill(extId), { status: 403, code: 'read_only' });
    await expectError(() => service.saveSkill({ id: extId, name: 'hack', description: 'x' }), { status: 403, code: 'read_only' });
    assert.equal(await pathExists(outsideSkill), true);
    const regId = encodeRegId('virtual', env.dir);
    await expectError(() => service.deleteSkill(regId), { status: 403, code: 'read_only' });
    await expectError(() => service.saveSkill({ id: regId, rawContent: skillText({ name: 'virtual', description: 'x' }) }), { status: 403, code: 'read_only' });

    // Malformed ids.
    for (const badId of ['bogus:id', 'ext:not*base64', 'reg:' + Buffer.from('not json').toString('base64url'), 'lib:dir:%E0%A4%A', 'ext:abc', 'reg:' + Buffer.from('{"name":"x","cwd":5}').toString('base64url'), 42, '', null]) {
      await expectError(() => service.getDetail(badId), { status: 400, code: 'invalid_id' });
    }
    await expectError(() => service.saveSkill({ id: 'bogus', name: 'x', description: 'd' }), { status: 400, code: 'invalid_id' });
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('service: external roots, project root detection, shadowing and duplicateInLibrary', async () => {
  const dir = await newCaseDir('ext');
  try {
    const project = path.join(dir, 'project');
    const nested = path.join(project, 'sub', 'deeper');
    const nogit = path.join(dir, 'nogit');
    const libraryDir = path.join(dir, 'lib');
    const agentsHome = path.join(dir, 'agents-home');
    const bundled = path.join(dir, 'bundled');
    await fsp.mkdir(path.join(project, '.git'), { recursive: true });
    await fsp.mkdir(nested, { recursive: true });
    await fsp.mkdir(nogit, { recursive: true });
    await fsp.mkdir(libraryDir, { recursive: true });

    const dshShared = path.join(project, '.dsh', 'skills', 'shared', 'SKILL.md');
    await writeDeep(dshShared, skillText({ name: 'shared-skill', description: 'Project DSH shared', body: 'Project DSH body' }));
    await writeDeep(path.join(project, '.dsh', 'skills', 'dsh-only', 'SKILL.md'), skillText({ name: 'dsh-only', description: 'Project DSH only' }));
    await writeDeep(path.join(project, '.dsh', 'skills', 'invalid-one', 'SKILL.md'), 'broken');
    const ignoredDir = path.join(dir, 'ignored-target');
    await writeDeep(path.join(ignoredDir, 'SKILL.md'), skillText({ name: 'linked-skill', description: 'Should not be followed' }));
    // A directory link inside a read-only root must not be followed.
    await makeDirLink(ignoredDir, path.join(project, '.dsh', 'skills', 'linked-dir'));
    await writeDeep(path.join(project, '.agents', 'skills', 'shared', 'SKILL.md'), skillText({ name: 'shared-skill', description: 'Project agents shared' }));
    await writeDeep(path.join(project, '.agents', 'skills', 'agents-only.md'), skillText({ name: 'agents-only', description: 'Project agents flat' }));
    await writeDeep(path.join(nogit, '.dsh', 'skills', 'nogit-skill', 'SKILL.md'), skillText({ name: 'nogit-skill', description: 'Fallback to workspace dir' }));
    await writeDeep(path.join(agentsHome, 'skills', 'shared', 'SKILL.md'), skillText({ name: 'shared-skill', description: 'User agents shared' }));
    await writeDeep(path.join(agentsHome, 'skills', 'user-only', 'SKILL.md'), skillText({ name: 'user-only', description: 'User agents only' }));
    await writeDeep(path.join(bundled, 'bundled-skill', 'SKILL.md'), skillText({ name: 'bundled-skill', description: 'Bundled only' }));
    await writeDeep(path.join(bundled, 'bundled-shared', 'SKILL.md'), skillText({ name: 'bundled-shared', description: 'Bundled shared' }));

    await writeDeep(path.join(libraryDir, 'shared-skill', 'SKILL.md'), skillText({ name: 'shared-skill', description: 'Library shared' }));
    await writeDeep(path.join(libraryDir, 'lib-only.md'), skillText({ name: 'lib-only', description: 'Library flat' }));
    await writeDeep(path.join(libraryDir, 'dup-skill', 'SKILL.md'), skillText({ name: 'dup-skill', description: 'Dup bundle' }));
    await writeDeep(path.join(libraryDir, 'dup-flat.md'), skillText({ name: 'dup-skill', description: 'Dup flat' }));
    await writeDeep(path.join(libraryDir, 'bundled-shared', 'SKILL.md'), skillText({ name: 'bundled-shared', description: 'Library wins' }));
    await writeDeep(path.join(libraryDir, 'user-only', 'SKILL.md'), skillText({ name: 'user-only', description: 'Library wins' }));

    const service = new SkillConsoleService({
      libraryDir,
      agentsHome,
      bundledSkillDir: bundled,
      getWorkspaces: () => [
        { path: project, title: 'Project' },
        { path: nested, title: 'Nested' },
        { path: nogit, title: 'No git' },
      ],
    });
    const state = await service.getState();
    const by = (name, source) => state.skills.find((s) => s.name === name && s.source === source);
    const all = (name) => state.skills.filter((s) => s.name === name);

    // Library entries are listed first.
    const firstNonLibrary = state.skills.findIndex((s) => s.source !== 'library');
    assert.ok(firstNonLibrary > 0);
    assert.ok(state.skills.slice(0, firstNonLibrary).every((s) => s.source === 'library'));
    assert.ok(state.skills.slice(firstNonLibrary).every((s) => s.source !== 'library'));

    const dsh = by('shared-skill', 'project-dsh');
    assert.ok(dsh);
    assert.equal(dsh.origin, 'workspace');
    assert.deepEqual(dsh.workspace, { path: project, title: 'Project' });
    assert.equal(dsh.kind, 'bundle');
    // Managed project skills are editable inside their own project.
    assert.equal(dsh.editable, true);
    assert.equal(dsh.readOnly, false);
    assert.equal(dsh.valid, true);
    assert.equal(dsh.shadowedBy, null);
    assert.equal(dsh.id, encodeProjDirId(path.join(project, '.dsh', 'skills'), 'shared'));
    assert.equal(dsh.path, dshShared);
    // The project root was scanned once even though two workspaces live inside it.
    assert.equal(all('shared-skill').filter((s) => s.source === 'project-dsh').length, 1);
    assert.equal(all('shared-skill').filter((s) => s.source === 'project-agents').length, 1);
    assert.equal(all('dsh-only').length, 1);

    const agentsShared = by('shared-skill', 'project-agents');
    assert.deepEqual(agentsShared.shadowedBy, {
      name: 'shared-skill',
      source: 'project-dsh',
      workspace: { path: project, title: 'Project' },
    });
    const libShared = by('shared-skill', 'library');
    assert.deepEqual(libShared.shadowedBy, {
      name: 'shared-skill',
      source: 'project-dsh',
      workspace: { path: project, title: 'Project' },
    });
    const userShared = by('shared-skill', 'user-agents');
    assert.equal(userShared.workspace, null);
    assert.equal(userShared.origin, 'user');
    assert.equal(userShared.kind, 'bundle');
    assert.deepEqual(userShared.shadowedBy, {
      name: 'shared-skill',
      source: 'project-dsh',
      workspace: { path: project, title: 'Project' },
    });

    assert.ok(by('dsh-only', 'project-dsh'));
    const agentsOnly = by('agents-only', 'project-agents');
    assert.ok(agentsOnly);
    assert.equal(agentsOnly.kind, 'flat');
    assert.equal(agentsOnly.origin, 'workspace');
    assert.deepEqual(agentsOnly.workspace, { path: project, title: 'Project' });
    assert.equal(agentsOnly.editable, false);

    const nogitSkill = by('nogit-skill', 'project-dsh');
    assert.ok(nogitSkill);
    assert.deepEqual(nogitSkill.workspace, { path: nogit, title: 'No git' });
    assert.equal(nogitSkill.origin, 'workspace');

    assert.ok(by('bundled-skill', 'bundled'));
    assert.equal(by('bundled-skill', 'bundled').origin, 'bundled');
    assert.equal(by('bundled-skill', 'bundled').workspace, null);

    // Library shadows lower-priority user-agents and bundled; never the other way around.
    assert.equal(by('user-only', 'user-agents').shadowedBy.source, 'library');
    assert.equal(by('user-only', 'library').shadowedBy, null);
    assert.equal(by('bundled-shared', 'bundled').shadowedBy.source, 'library');
    assert.equal(by('bundled-shared', 'library').shadowedBy, null);

    // Invalid read-only entries are skipped; library flat skill is valid.
    assert.equal(state.skills.some((s) => s.name === 'linked-skill'), false);
    assert.equal(state.skills.some((s) => s.source === 'library' && s.name === 'lib-only' && s.kind === 'flat' && s.valid), true);
    assert.equal(state.skills.filter((s) => s.source === 'library' && !s.valid).length, 0);

    // Same-name library bundle + flat: both flagged, neither claims to shadow the other.
    const dups = all('dup-skill');
    assert.equal(dups.length, 2);
    for (const d of dups) {
      assert.equal(d.duplicateInLibrary, true);
      assert.equal(d.shadowedBy, null);
    }
    for (const s of state.skills.filter((x) => x.source === 'library' && x.name !== 'dup-skill')) assert.equal(s.duplicateInLibrary, false);

    // Counts agree with the list.
    assert.equal(state.counts.total, state.skills.length);
    assert.equal(state.counts.library, state.skills.filter((s) => s.source === 'library').length);
    assert.equal(state.counts.project, state.skills.filter((s) => s.source === 'project-dsh' || s.source === 'project-agents').length);
    assert.equal(state.counts.external, state.counts.total - state.counts.library - state.counts.project);
    assert.equal(state.counts.invalid, state.skills.filter((s) => !s.valid).length);
    assert.equal(state.counts.shadowed, state.skills.filter((s) => s.shadowedBy !== null).length);
    assert.equal(state.counts.shadowed, 5);
    assert.equal(state.counts.library, 6);

    // ext detail re-resolves through fresh discovery; arbitrary paths are rejected.
    const detail = (await service.getDetail(dsh.id)).skill;
    assert.equal(detail.body, 'Project DSH body');
    assert.equal(detail.raw, await fsp.readFile(dshShared, 'utf8'));
    assert.deepEqual(detail.workspace, { path: project, title: 'Project' });
    const arbitrary = path.join(dir, 'elsewhere', 'SKILL.md');
    await writeDeep(arbitrary, skillText({ name: 'elsewhere', description: 'Not discovered' }));
    await expectError(() => service.getDetail(encodeExtId(arbitrary)), { status: 404, code: 'not_found' });
    await expectError(() => service.exportSkill(encodeExtId(arbitrary)), { status: 404, code: 'not_found' });

    // Deleting the external file makes its ext id disappear after re-scan.
    await fsp.rm(path.dirname(dshShared), { recursive: true });
    await expectError(() => service.getDetail(dsh.id), { status: 404, code: 'not_found' });
    await expectError(() => service.exportSkill(dsh.id), { status: 404, code: 'not_found' });

    // A failing workspace registry degrades to an empty workspace list.
    const failing = new SkillConsoleService({
      libraryDir,
      agentsHome,
      bundledSkillDir: bundled,
      getWorkspaces: () => {
        throw new Error('workspace registry is not ready');
      },
    });
    const fallbackState = await failing.getState();
    assert.equal(fallbackState.skills.some((s) => s.source === 'project-dsh' || s.source === 'project-agents'), false);
    assert.ok(fallbackState.skills.some((s) => s.source === 'library'));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('service: registry-only virtual skills, ext verification, export and lazy registry failures', async () => {
  const env = await makeEnv();
  try {
    const { service, dir } = env;
    const wsA = path.join(dir, 'wsA');
    const wsB = path.join(dir, 'wsB');
    await fsp.mkdir(path.join(wsA, '.git'), { recursive: true });
    await fsp.mkdir(wsB, { recursive: true });
    const onDiskPath = path.join(wsA, '.dsh', 'skills', 'on-disk', 'SKILL.md');
    await writeDeep(onDiskPath, skillText({ name: 'on-disk', description: 'On disk', body: 'On disk body' }));
    env.state.workspaces = [
      { path: wsA, title: 'A' },
      { path: wsB, title: 'B' },
    ];
    const scannedSummary = {
      name: 'on-disk',
      description: 'Registry copy',
      whenToUse: '',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'project-dsh',
      provider: 'filesystem',
      path: onDiskPath,
    };
    const runtimeSummary = {
      name: 'runtime-helper',
      description: 'A runtime virtual skill',
      whenToUse: 'When stuck',
      invocation: { modelInvocable: false, userInvocable: true },
      source: 'runtime',
      provider: 'runtime-provider',
    };
    const userDshSummary = {
      name: 'virt-user',
      description: 'User virtual',
      whenToUse: '',
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'user-dsh',
      provider: 'other-provider',
    };
    const projVirtual = {
      name: 'proj-virtual',
      description: 'Project virtual',
      whenToUse: '',
      invocation: { modelInvocable: true, userInvocable: false },
      source: 'project-dsh',
      provider: 'other-provider',
    };
    env.state.registry = {
      [wsA]: [scannedSummary, runtimeSummary, userDshSummary],
      [wsB]: [runtimeSummary, projVirtual],
    };
    let state = await service.getState();
    assert.equal(state.skills.filter((s) => s.name === 'on-disk').length, 1);
    assert.equal(state.skills.find((s) => s.name === 'on-disk').source, 'project-dsh');
    assert.equal(state.skills.filter((s) => s.name === 'runtime-helper').length, 1);

    const virtual = state.skills.find((s) => s.name === 'runtime-helper');
    assert.equal(virtual.id, encodeRegId('runtime-helper', wsA));
    assert.equal(JSON.parse(Buffer.from(virtual.id.slice(4), 'base64url').toString('utf8')).name, 'runtime-helper');
    assert.equal(JSON.parse(Buffer.from(virtual.id.slice(4), 'base64url').toString('utf8')).cwd, wsA);
    assert.equal(virtual.kind, 'virtual');
    assert.equal(virtual.source, 'runtime');
    assert.equal(virtual.origin, 'other');
    assert.equal(virtual.editable, false);
    assert.equal(virtual.readOnly, true);
    assert.equal(virtual.valid, true);
    assert.equal(virtual.path, null);
    assert.deepEqual(virtual.workspace, { path: wsA, title: 'A' });
    assert.equal(virtual.modelInvocable, false);
    assert.equal(virtual.userInvocable, true);
    assert.equal(virtual.whenToUse, 'When stuck');

    const virtUser = state.skills.find((s) => s.name === 'virt-user');
    assert.equal(virtUser.source, 'user-dsh');
    assert.equal(virtUser.origin, 'user');
    assert.deepEqual(virtUser.workspace, { path: wsA, title: 'A' });

    const projVirt = state.skills.find((s) => s.name === 'proj-virtual');
    assert.equal(projVirt.source, 'project-dsh');
    assert.equal(projVirt.origin, 'workspace');
    assert.deepEqual(projVirt.workspace, { path: wsB, title: 'B' });
    assert.equal(projVirt.userInvocable, false);

    const stateDetail = (await service.getDetail(virtual.id)).skill;
    assert.equal(stateDetail.body, 'Body for runtime-helper');
    assert.ok(stateDetail.raw.includes('name: "runtime-helper"\n'));
    assert.ok(stateDetail.raw.includes('description: "A runtime virtual skill"\n'));
    assert.ok(stateDetail.raw.includes('whenToUse: "When stuck"\n'));
    assert.ok(stateDetail.raw.includes('disable-model-invocation: true\n'));
    assert.ok(stateDetail.raw.includes('user-invocable: true\n'));
    assert.ok(stateDetail.raw.endsWith('---\n\nBody for runtime-helper\n'));
    assert.equal(stateDetail.kind, 'virtual');
    assert.deepEqual(stateDetail.files, [{ path: 'SKILL.md', size: Buffer.byteLength(stateDetail.raw, 'utf8') }]);
    assert.ok(!Number.isNaN(Date.parse(stateDetail.updatedAt)));

    // Registry ids are verified against the live registry, not against the id payload.
    await expectError(() => service.getDetail(encodeRegId('runtime-helper', path.join(dir, 'not-a-workspace'))), { status: 404, code: 'not_found' });
    await expectError(() => service.getDetail(encodeRegId('no-such-skill', wsA)), { status: 404, code: 'not_found' });
    env.state.registrySkillImpl = async () => ({ name: 'someone-else', description: 'spoof', content: 'x' });
    await expectError(() => service.getDetail(virtual.id), { status: 404, code: 'not_found' });
    env.state.registrySkillImpl = async () => {
      throw new Error('provider exploded');
    };
    await expectError(() => service.getDetail(virtual.id), { status: 404, code: 'not_found' });
    env.state.registrySkillImpl = null;

    // Managed project skills resolve through fresh discovery via proj ids.
    const projId = encodeProjDirId(path.join(wsA, '.dsh', 'skills'), 'on-disk');
    const onDiskDetail = (await service.getDetail(projId)).skill;
    assert.equal(onDiskDetail.body, 'On disk body');
    assert.equal(onDiskDetail.kind, 'bundle');
    assert.deepEqual(onDiskDetail.workspace, { path: wsA, title: 'A' });
    const libSaved = await service.saveSkill({ name: 'library-skill', description: 'Lib', body: 'Lib body' });
    await expectError(() => service.getDetail(encodeExtId(path.join(env.libraryDir, 'library-skill', 'SKILL.md'))), { status: 404, code: 'not_found' });
    assert.equal(libSaved.id, 'lib:dir:library-skill');

    // Export of a virtual registry skill synthesizes SKILL.md.
    const exported = await service.exportSkill(virtual.id);
    assert.equal(exported.filename, 'runtime-helper.zip');
    const zipped = readZip(exported.buffer);
    assert.deepEqual(zipped.entries.map((e) => e.path), ['runtime-helper/SKILL.md']);
    assert.equal(zipped.entries[0].data.toString('utf8'), stateDetail.raw);

    // Export of a managed project skill packs its bundle files.
    const extExport = await service.exportSkill(projId);
    assert.equal(extExport.filename, 'on-disk.zip');
    assert.deepEqual(readZip(extExport.buffer).entries.map((e) => e.path), ['on-disk/SKILL.md']);

    // Registry failures are tolerated by /state.
    env.state.registrySkills = () => {
      throw new Error('skills registry exploded');
    };
    const tolerant = await service.getState();
    assert.ok(tolerant.skills.some((s) => s.name === 'library-skill'));
    assert.equal(tolerant.skills.some((s) => s.kind === 'virtual'), false);
    env.state.registrySkills = null;
    env.state.throwWorkspaces = true;
    const noWorkspaces = await service.getState();
    assert.equal(noWorkspaces.skills.some((s) => s.source === 'project-dsh'), false);
    assert.ok(noWorkspaces.skills.some((s) => s.name === 'library-skill'));

    // Remove the project skill from disk: its detail and export disappear.
    await fsp.rm(path.dirname(onDiskPath), { recursive: true });
    await expectError(() => service.getDetail(projId), { status: 404, code: 'not_found' });
    await expectError(() => service.exportSkill(projId), { status: 404, code: 'not_found' });
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('service: URL-encoded library ids, symlink entries, unreadable library and concurrent writes', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir, dir } = env;
    await writeDeep(path.join(libraryDir, 'my skill', 'SKILL.md'), skillText({ name: 'my-skill', description: 'Spaced folder', body: 'Spaced body' }));
    await writeDeep(path.join(libraryDir, 'my flat.md'), skillText({ name: 'my-flat', description: 'Spaced flat', body: 'Flat body' }));

    let state = await service.getState();
    const dirId = 'lib:dir:my%20skill';
    const fileId = 'lib:file:my%20flat.md';
    assert.ok(state.skills.some((s) => s.id === dirId && s.name === 'my-skill'));
    assert.ok(state.skills.some((s) => s.id === fileId && s.name === 'my-flat'));
    assert.equal((await service.getDetail(dirId)).skill.body, 'Spaced body');
    assert.equal((await service.getDetail(fileId)).skill.body, 'Flat body');

    await expectError(() => service.getDetail('lib:dir:my skill'), { status: 400, code: 'invalid_id' });
    await expectError(() => service.getDetail('lib:dir:my-skill'), { status: 404, code: 'not_found' });
    // A non-canonical percent encoding still decodes to the same direct child.
    assert.equal((await service.getDetail('lib:dir:my%20skill')).skill.name, 'my-skill');
    assert.equal(parseSkillId(dirId).folder, 'my skill');

    const edited = await service.saveSkill({ id: dirId, name: 'my-skill', description: 'Edited spaced folder', body: 'Edited' });
    assert.equal(edited.id, dirId);
    assert.equal(await pathExists(path.join(libraryDir, 'my skill', 'SKILL.md')), true);

    // Symlinked library entry: listed invalid, never followed, editable is refused, delete removes only the link.
    const outside = path.join(dir, 'outside-skill');
    await writeDeep(path.join(outside, 'SKILL.md'), skillText({ name: 'outside-skill', description: 'Outside', body: 'Secret external body' }));
    await writeDeep(path.join(outside, 'secret.txt'), 'do not touch');
    const linkPath = path.join(libraryDir, 'linked-bundle');
    if (await makeDirLink(outside, linkPath)) {
      state = await service.getState();
      const linked = state.skills.find((s) => s.id === 'lib:dir:linked-bundle');
      assert.ok(linked);
      assert.equal(linked.valid, false);
      assert.equal(linked.editable, true);
      assert.ok(linked.errors.includes('symlink_not_allowed'));
      const linkedDetail = (await service.getDetail('lib:dir:linked-bundle')).skill;
      assert.equal(linkedDetail.raw, '');
      assert.equal(linkedDetail.body, '');
      assert.equal(linkedDetail.valid, false);
      await expectError(() => service.saveSkill({ id: 'lib:dir:linked-bundle', name: 'outside-skill', description: 'hijack' }), { status: 403, code: 'forbidden' });
      await expectError(() => service.exportSkill('lib:dir:linked-bundle'), { status: 422, code: 'invalid_skill' });
      assert.equal(await fsp.readFile(path.join(outside, 'SKILL.md'), 'utf8'), skillText({ name: 'outside-skill', description: 'Outside', body: 'Secret external body' }));
      const deleted = await service.deleteSkill('lib:dir:linked-bundle');
      assert.equal(deleted.id, 'lib:dir:linked-bundle');
      assert.equal(await pathExists(linkPath), false);
      assert.equal(await pathExists(path.join(outside, 'SKILL.md')), true);
      assert.equal(await pathExists(path.join(outside, 'secret.txt')), true);
    }

    // In-process write serialization: only one of three concurrent creates of the same name wins.
    const payload = { name: 'race-skill', description: 'Race', body: 'body' };
    const results = await Promise.allSettled([
      service.saveSkill(payload),
      service.saveSkill({ ...payload, description: 'Race 2' }),
      service.saveSkill({ ...payload, description: 'Race 3' }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(rejected.length, 2);
    for (const r of rejected) {
      assert.equal(r.reason.code, 'conflict');
      assert.equal(r.reason.status, 409);
    }
    state = await service.getState();
    assert.equal(state.skills.filter((s) => s.name === 'race-skill').length, 1);
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }

  // Library that exists but cannot be read as a directory -> 500 library_unreadable.
  const broken = await makeEnv();
  try {
    await fsp.rm(broken.libraryDir, { recursive: true, force: true });
    await fsp.writeFile(broken.libraryDir, 'I am a file, not a library');
    await expectError(() => broken.service.getState(), { status: 500, code: 'library_unreadable' });
    await expectError(() => broken.service.saveSkill({ name: 'fresh-skill', description: 'd' }), { status: 500, code: 'library_unreadable' });
    await expectError(() => broken.service.importSkill('x.md', b64(skillText({ name: 'fresh-skill', description: 'd' })), 'skip'), { status: 500, code: 'library_unreadable' });
    // Missing library directory is simply empty; saving recreates it.
    await fsp.rm(broken.libraryDir);
    let state = await broken.service.getState();
    assert.deepEqual(state.counts, { total: 0, library: 0, project: 0, external: 0, invalid: 0, shadowed: 0 });
    const created = await broken.service.saveSkill({ name: 'fresh-skill', description: 'Fresh' });
    assert.equal(created.id, 'lib:dir:fresh-skill');
    state = await broken.service.getState();
    assert.equal(state.skills.length, 1);
  } finally {
    await fsp.rm(broken.dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- import / export

test('import/export: markdown import, validation, skip/overwrite/rename', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    const md = [
      '---',
      'name: md-skill',
      'description: Imported from markdown',
      'license: MIT',
      'metadata:',
      '  owner: importer',
      '  nested:',
      '    - x',
      '---',
      '',
      '# Guide',
      '',
      'Steps here.',
      '',
    ].join('\r\n');
    const imported = await service.importSkill('MD-SKILL.MD', b64(md), 'skip');
    assert.deepEqual(imported, { status: 'imported', id: 'lib:dir:md-skill', name: 'md-skill', filesCount: 1 });
    const stored = await fsp.readFile(path.join(libraryDir, 'md-skill', 'SKILL.md'), 'utf8');
    assert.equal(stored, md.replace(/\r\n/g, '\n'));
    assert.ok(!stored.includes('\r'));
    const detail = (await service.getDetail(imported.id)).skill;
    assert.equal(detail.body, '# Guide\n\nSteps here.');
    assert.ok(detail.raw.includes('metadata:\n  owner: importer\n  nested:\n    - x'));

    // Export round-trip: <name>/SKILL.md with identical bytes.
    const exported = await service.exportSkill(imported.id);
    assert.equal(exported.filename, 'md-skill.zip');
    const entries = readZip(exported.buffer).entries;
    assert.deepEqual(entries.map((e) => e.path), ['md-skill/SKILL.md']);
    assert.equal(entries[0].data.toString('utf8'), stored);

    // Validation failures.
    await expectError(() => service.importSkill('bad.md', b64('no frontmatter here'), 'skip'), { status: 422, code: 'invalid_skill' });
    await expectError(() => service.importSkill('reserved.md', b64('---\nname: nul\ndescription: d\n---\n'), 'skip'), {
      status: 422,
      code: 'invalid_skill',
      fieldErrors: { name: 'reserved_name' },
    });
    assert.equal(await pathExists(path.join(libraryDir, 'nul')), false);
    await expectError(() => service.importSkill('tool.txt', b64(md), 'skip'), { status: 415, code: 'unsupported_file' });
    await expectError(() => service.importSkill('', b64(md), 'skip'), { status: 415, code: 'unsupported_file' });
    await expectError(() => service.importSkill('x.md', b64(md), 'replace'), { status: 400, code: 'invalid_request' });
    await expectError(() => service.importSkill('x.md', 'not base64!', 'skip'), { status: 400, code: 'invalid_request' });
    await expectError(() => service.importSkill('x.md', 'abc', 'skip'), { status: 400, code: 'invalid_request' });
    await expectError(() => service.importSkill('x.md', '', 'skip'), { status: 400, code: 'invalid_request' });
    await expectError(() => service.importSkill('x.md', 123, 'skip'), { status: 400, code: 'invalid_request' });
    // Base64 size guard runs before decoding.
    const tooLongB64 = 'A'.repeat(Math.ceil((10 * 1024 * 1024 + 3) / 3) * 4);
    await expectError(() => service.importSkill('huge.md', tooLongB64, 'skip'), { status: 413, code: 'too_large' });
    // Actual decoded bytes just over the limit.
    const overBuf = Buffer.alloc(10 * 1024 * 1024 + 1, 0x61);
    await expectError(() => service.importSkill('huge.zip', overBuf.toString('base64'), 'skip'), { status: 413, code: 'too_large' });
    // Invalid UTF-8 markdown.
    await expectError(() => service.importSkill('badutf.md', Buffer.from([0xff, 0xfe, 0x00, 0x80]).toString('base64'), 'skip'), {
      status: 422,
      code: 'invalid_skill',
    });

    // skip: conflict by name; original stays byte-identical. Default mode is skip.
    const modified = md.replace('Imported from markdown', 'Changed description').replace('Steps here.', 'Changed body.');
    const skipped = await service.importSkill('md-skill.md', b64(modified), 'skip');
    assert.equal(skipped.status, 'skipped');
    assert.equal(skipped.reason, 'conflict');
    assert.equal(skipped.id, null);
    assert.equal(await fsp.readFile(path.join(libraryDir, 'md-skill', 'SKILL.md'), 'utf8'), stored);
    const skippedDefault = await service.importSkill('md-skill.md', b64(modified));
    assert.equal(skippedDefault.status, 'skipped');
    assert.equal(skippedDefault.reason, 'conflict');

    // skip: target directory occupied by non-skill data.
    await writeDeep(path.join(libraryDir, 'occupied-import', 'notes.txt'), 'keep me');
    const skippedOccupied = await service.importSkill('occupied-import.md', b64(skillText({ name: 'occupied-import', description: 'd' })), 'skip');
    assert.equal(skippedOccupied.status, 'skipped');
    assert.equal(await fsp.readFile(path.join(libraryDir, 'occupied-import', 'notes.txt'), 'utf8'), 'keep me');
    assert.equal(await pathExists(path.join(libraryDir, 'occupied-import', 'SKILL.md')), false);

    // overwrite: same-named bundle is replaced.
    const overwritten = await service.importSkill('md-skill.md', b64(modified), 'overwrite');
    assert.deepEqual(overwritten, { status: 'overwritten', id: 'lib:dir:md-skill', name: 'md-skill', filesCount: 1 });
    const replaced = await fsp.readFile(path.join(libraryDir, 'md-skill', 'SKILL.md'), 'utf8');
    assert.ok(replaced.includes('description: Changed description'));
    assert.ok(replaced.endsWith('Changed body.\n'));
    assert.ok(replaced.includes('  owner: importer'));

    // overwrite: a same-named flat file is removed and the bundle takes the name.
    await writeDeep(path.join(libraryDir, 'flat-target.md'), skillText({ name: 'flat-target', description: 'Old flat', body: 'old' }));
    await writeDeep(path.join(libraryDir, 'unrelated.md'), 'not a skill, broken, should survive');
    const overwrittenFlat = await service.importSkill(
      'flat-target.md',
      b64(skillText({ name: 'flat-target', description: 'Now bundle', body: 'new bundle' })),
      'overwrite',
    );
    assert.equal(overwrittenFlat.status, 'overwritten');
    assert.equal(overwrittenFlat.id, 'lib:dir:flat-target');
    assert.equal(await pathExists(path.join(libraryDir, 'flat-target.md')), false);
    assert.equal(await pathExists(path.join(libraryDir, 'flat-target', 'SKILL.md')), true);
    assert.equal(await fsp.readFile(path.join(libraryDir, 'unrelated.md'), 'utf8'), 'not a skill, broken, should survive');

    // overwrite must not delete a different skill that occupies <libraryDir>/<name>.
    const occupantText = skillText({ name: 'different-skill', description: 'Occupant', body: 'Occupant body' });
    await writeDeep(path.join(libraryDir, 'collide', 'SKILL.md'), occupantText);
    const collideErr = await expectError(
      () => service.importSkill('collide.md', b64(skillText({ name: 'collide', description: 'Imported' })), 'overwrite'),
      { status: 409, code: 'conflict' },
    );
    assert.equal(collideErr.fieldErrors.name, 'conflict');
    assert.equal(await fsp.readFile(path.join(libraryDir, 'collide', 'SKILL.md'), 'utf8'), occupantText);
    assert.equal(await pathExists(path.join(libraryDir, 'collide-2')), false);

    // overwrite must not delete a differently named invalid directory either.
    await writeDeep(path.join(libraryDir, 'invalid-collide', 'SKILL.md'), '---\nname: other-invalid\ndescription: d\nuser-invocable: bogus\n---\nbody\n');
    await expectError(() => service.importSkill('invalid-collide.md', b64(skillText({ name: 'invalid-collide', description: 'x' })), 'overwrite'), {
      status: 409,
      code: 'conflict',
    });
    assert.equal(await pathExists(path.join(libraryDir, 'invalid-collide', 'SKILL.md')), true);

    // overwrite CAN replace a same-named invalid directory.
    await writeDeep(path.join(libraryDir, 'invalid-same', 'SKILL.md'), '---\nname: invalid-same\ndescription: d\nuser-invocable: bogus\n---\nbody\n');
    const overwrittenInvalid = await service.importSkill(
      'invalid-same.md',
      b64(skillText({ name: 'invalid-same', description: 'Replaced invalid' })),
      'overwrite',
    );
    assert.equal(overwrittenInvalid.status, 'overwritten');
    assert.equal((await service.getDetail('lib:dir:invalid-same')).skill.valid, true);

    // overwrite with no conflict is a plain import.
    const plainOverwrite = await service.importSkill('fresh-md.md', b64(skillText({ name: 'fresh-md', description: 'Fresh' })), 'overwrite');
    assert.equal(plainOverwrite.status, 'imported');

    // rename: rewirites only the name; unknown blocks, comments and body survive.
    const rawMeta = [
      '---',
      '# keep comment',
      'name: rename-me',
      'description: Rename source',
      'custom-block:',
      '  nested:',
      '    - a',
      '    - b',
      'user-invocable: false',
      '---',
      '',
      'Rename body with  spaces',
      '',
    ].join('\n');
    const first = await service.importSkill('rename-me.md', b64(rawMeta), 'rename');
    assert.equal(first.status, 'imported');
    assert.equal(first.name, 'rename-me');
    const second = await service.importSkill('rename-me.md', b64(rawMeta), 'rename');
    assert.deepEqual(second, { status: 'renamed', id: 'lib:dir:rename-me-2', name: 'rename-me-2', filesCount: 1, renamedFrom: 'rename-me' });
    const renamedText = await fsp.readFile(path.join(libraryDir, 'rename-me-2', 'SKILL.md'), 'utf8');
    assert.equal(renamedText, rawMeta.replace('name: rename-me', 'name: "rename-me-2"'));
    assert.ok(renamedText.includes('custom-block:\n  nested:\n    - a\n    - b'));
    assert.ok(renamedText.includes('# keep comment'));
    assert.ok(renamedText.endsWith('---\n\nRename body with  spaces\n'));
    const third = await service.importSkill('rename-me.md', b64(rawMeta), 'rename');
    assert.equal(third.name, 'rename-me-3');
    assert.equal(third.renamedFrom, 'rename-me');
    assert.equal(third.status, 'renamed');

    // rename skips candidates whose directory exists (non-skill data) or whose flat file/name is taken.
    await fsp.mkdir(path.join(libraryDir, 'rename-me-4'), { recursive: true });
    await writeDeep(path.join(libraryDir, 'rename-me-5.md'), skillText({ name: 'rename-me-5', description: 'flat five' }));
    const fourth = await service.importSkill('rename-me.md', b64(rawMeta), 'rename');
    assert.equal(fourth.name, 'rename-me-6');
    assert.equal(fourth.status, 'renamed');
    assert.equal(await pathExists(path.join(libraryDir, 'rename-me-4', 'SKILL.md')), false);

    // rename applies when only the target folder is occupied by a non-skill entry.
    await writeDeep(path.join(libraryDir, 'only-folder', 'notes.txt'), 'occupied');
    const folderOnly = await service.importSkill('only-folder.md', b64(skillText({ name: 'only-folder', description: 'Folder only' })), 'rename');
    assert.equal(folderOnly.status, 'renamed');
    assert.equal(folderOnly.name, 'only-folder-2');
    assert.equal(folderOnly.renamedFrom, 'only-folder');
    assert.equal(await fsp.readFile(path.join(libraryDir, 'only-folder', 'notes.txt'), 'utf8'), 'occupied');
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('import/export: zip resources roundtrip, junk filtering, store entries and enclosing folder', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    const skText = skillText({
      name: 'zip-skill',
      description: 'Zip imported',
      body: '# Zip skill\n\nUse resources.',
      extra: 'metadata:\n  owner: zip-team\n  tags:\n    - one\n    - two',
      eol: '\r\n',
    });
    const binary = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    const refText = '# 参考\n\n中文参考内容。\n';
    const archive = createZip([
      zipFile('zip-skill/SKILL.md', skText),
      zipFile('zip-skill/references/参考 说明.md', refText),
      zipFile('zip-skill/scripts/run.bin', binary),
      zipFile('zip-skill/assets/empty.bin', Buffer.alloc(0)),
      zipFile('__MACOSX/._SKILL.md', 'junk'),
      zipFile('__MACOSX/zip-skill/._x', 'junk'),
      zipFile('zip-skill/.DS_Store', 'junk'),
      zipFile('zip-skill/Thumbs.db', 'junk'),
    ]);
    const result = await service.importSkill('zip-skill.zip', b64(archive), 'skip');
    assert.deepEqual(result, { status: 'imported', id: 'lib:dir:zip-skill', name: 'zip-skill', filesCount: 4 });
    const root = path.join(libraryDir, 'zip-skill');
    const normalized = skText.replace(/\r\n/g, '\n');
    assert.equal(await fsp.readFile(path.join(root, 'SKILL.md'), 'utf8'), normalized);
    assert.deepEqual(await fsp.readFile(path.join(root, 'references', '参考 说明.md')), Buffer.from(refText));
    assert.deepEqual(await fsp.readFile(path.join(root, 'scripts', 'run.bin')), binary);
    assert.deepEqual(await fsp.readFile(path.join(root, 'assets', 'empty.bin')), Buffer.alloc(0));
    assert.equal(await pathExists(path.join(root, '.DS_Store')), false);
    assert.equal(await pathExists(path.join(root, 'Thumbs.db')), false);
    assert.equal(await pathExists(path.join(libraryDir, '__MACOSX')), false);

    const detail = (await service.getDetail(result.id)).skill;
    assert.equal(detail.raw, normalized);
    assert.equal(detail.description, 'Zip imported');
    assert.equal(detail.body, '# Zip skill\n\nUse resources.');
    assert.deepEqual(detail.files, [
      { path: 'SKILL.md', size: Buffer.byteLength(normalized, 'utf8') },
      { path: 'assets/empty.bin', size: 0 },
      { path: 'references/参考 说明.md', size: Buffer.byteLength(refText, 'utf8') },
      { path: 'scripts/run.bin', size: 256 },
    ]);

    // Export: <name>/ prefix, UTF-8 names, resources byte-identical, no junk.
    const exported = await service.exportSkill(result.id);
    assert.equal(exported.filename, 'zip-skill.zip');
    const out = readZip(exported.buffer);
    assert.deepEqual(out.entries.map((e) => e.path).sort(), [
      'zip-skill/SKILL.md',
      'zip-skill/assets/empty.bin',
      'zip-skill/references/参考 说明.md',
      'zip-skill/scripts/run.bin',
    ]);
    for (const e of out.entries) {
      const rel = e.path.slice('zip-skill/'.length);
      assert.deepEqual(e.data, await fsp.readFile(path.join(root, ...rel.split('/'))), e.path);
    }

    // Single enclosing folder: files are re-rooted at the skill folder.
    const wrapped = createZip([
      zipFile('enclosing/SKILL.md', skillText({ name: 'wrapped-skill', description: 'Wrapped', body: 'Wrapped body' })),
      zipFile('enclosing/docs/guide.txt', 'guide'),
      zipFile('enclosing/docs/deep/nested.json', '{"a":1}'),
      zipFile('__MACOSX/enclosing/._x', 'junk'),
      zipFile('enclosing/.DS_Store', 'junk'),
    ]);
    const wrappedResult = await service.importSkill('wrapped.zip', b64(wrapped), 'skip');
    assert.deepEqual(wrappedResult, { status: 'imported', id: 'lib:dir:wrapped-skill', name: 'wrapped-skill', filesCount: 3 });
    assert.equal(await fsp.readFile(path.join(libraryDir, 'wrapped-skill', 'docs', 'guide.txt'), 'utf8'), 'guide');
    assert.equal(await fsp.readFile(path.join(libraryDir, 'wrapped-skill', 'docs', 'deep', 'nested.json'), 'utf8'), '{"a":1}');
    assert.equal(await pathExists(path.join(libraryDir, 'wrapped-skill', 'enclosing')), false);

    // Stored (method 0), non-UTF-8-flagged ASCII entry names are accepted.
    const storedZip = buildRawZip([
      {
        name: 'stored-skill/SKILL.md',
        data: Buffer.from(skillText({ name: 'stored-skill', description: 'Stored' })),
        method: 0,
        flags: 0,
      },
    ]);
    const storedResult = await service.importSkill('stored.zip', b64(storedZip), 'skip');
    assert.equal(storedResult.id, 'lib:dir:stored-skill');
    assert.equal((await service.getDetail(storedResult.id)).skill.valid, true);
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('import: invalid archives, traversal/symlinks, file-count and size limits including zip bombs', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir } = env;
    const validSkill = skillText({ name: 'embedded-skill', description: 'Embedded' });
    const validBuf = Buffer.from(validSkill);
    const noSkill = createZip([zipFile('only/readme.md', 'no skill here')]);
    await expectError(() => service.importSkill('no-skill.zip', b64(noSkill), 'skip'), { status: 422, code: 'invalid_archive' });
    await expectError(() => service.importSkill('archive.rar', b64(noSkill), 'skip'), { status: 415, code: 'unsupported_file' });
    await expectError(() => service.importSkill('garbage.zip', b64('this is not a zip archive'), 'skip'), { status: 422, code: 'invalid_archive' });
    await expectError(() => service.importSkill('truncated.zip', b64(noSkill.subarray(0, 30)), 'skip'), { status: 422, code: 'invalid_archive' });

    const multiRoot = createZip([zipFile('SKILL.md', validSkill), zipFile('extra/SKILL.md', validSkill)]);
    await expectError(() => service.importSkill('multi.zip', b64(multiRoot), 'skip'), { status: 422, code: 'invalid_archive' });
    const twoTop = createZip([zipFile('a/SKILL.md', validSkill), zipFile('b/other.txt', 'x')]);
    await expectError(() => service.importSkill('two.zip', b64(twoTop), 'skip'), { status: 422, code: 'invalid_archive' });
    const deepOnly = createZip([zipFile('a/b/SKILL.md', validSkill)]);
    await expectError(() => service.importSkill('deep.zip', b64(deepOnly), 'skip'), { status: 422, code: 'invalid_archive' });

    const traversal = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: '../escaped.txt', data: Buffer.from('evil') },
    ]);
    await expectError(() => service.importSkill('traversal.zip', b64(traversal), 'skip'), { status: 422, code: 'invalid_archive' });
    assert.equal(await pathExists(path.join(libraryDir, '..', 'escaped.txt')), false);
    const absolute = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: '/tmp/evil.txt', data: Buffer.from('evil') },
    ]);
    await expectError(() => service.importSkill('absolute.zip', b64(absolute), 'skip'), { status: 422, code: 'invalid_archive' });
    const symlinkZip = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: 'link.txt', data: Buffer.from('/etc/passwd'), externalAttrs: (0o120777 << 16) >>> 0 },
    ]);
    await expectError(() => service.importSkill('symlink.zip', b64(symlinkZip), 'skip'), { status: 422, code: 'invalid_archive' });
    const encrypted = buildRawZip([{ name: 'SKILL.md', data: validBuf, flags: 0x0801 }]);
    await expectError(() => service.importSkill('encrypted.zip', b64(encrypted), 'skip'), { status: 422, code: 'invalid_archive' });
    const badMethod = buildRawZip([{ name: 'SKILL.md', data: validBuf, method: 12, payload: Buffer.from('zz'), localMethod: 12 }]);
    await expectError(() => service.importSkill('method.zip', b64(badMethod), 'skip'), { status: 422, code: 'invalid_archive' });
    const duplicate = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: 'references/dup.txt', data: Buffer.from('a') },
      { name: 'references/dup.txt', data: Buffer.from('b') },
    ]);
    await expectError(() => service.importSkill('dup.zip', b64(duplicate), 'skip'), { status: 422, code: 'invalid_archive' });
    const fileDir = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: 'x', data: Buffer.from('a') },
      { name: 'x/y.txt', data: Buffer.from('b') },
    ]);
    await expectError(() => service.importSkill('filedir.zip', b64(fileDir), 'skip'), { status: 422, code: 'invalid_archive' });
    assert.equal(await pathExists(path.join(libraryDir, 'embedded-skill')), false);

    // Valid archive structure, invalid SKILL.md frontmatter -> 422 invalid_skill (not invalid_archive).
    const badSkill = createZip([
      zipFile('SKILL.md', '---\nname: "bad name"\ndescription: ""\n---\n'),
      zipFile('scripts/a.sh', 'echo hi'),
    ]);
    const badErr = await expectError(() => service.importSkill('bad-skill.zip', b64(badSkill), 'skip'), { status: 422, code: 'invalid_skill' });
    assert.equal(badErr.fieldErrors.name, 'invalid_name');
    assert.equal(badErr.fieldErrors.description, 'missing_description');
    assert.equal(await pathExists(path.join(libraryDir, 'bad-skill')), false);

    // 201 files (SKILL.md + 200 resources) exceeds the 200-file limit -> 413 too_large.
    const manyEntries = [zipFile('SKILL.md', validSkill)];
    for (let i = 0; i < 200; i++) manyEntries.push(zipFile(`f${String(i).padStart(3, '0')}.txt`, 'x'));
    const manyZip = createZip(manyEntries);
    await expectError(() => service.importSkill('many.zip', b64(manyZip), 'skip'), { status: 413, code: 'too_large' });
    assert.equal(await pathExists(path.join(libraryDir, 'embedded-skill')), false);

    // Declared total 32 MiB exceeds the 30 MiB extracted-total limit -> 413 too_large.
    const huge = Buffer.alloc(8 * 1024 * 1024, 0x61);
    const totalZip = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: 'a.bin', data: huge },
      { name: 'b.bin', data: huge },
      { name: 'c.bin', data: huge },
      { name: 'd.bin', data: huge },
    ]);
    assert.ok(totalZip.length < 4 * 1024 * 1024, 'deflated total-limit sample stays small');
    await expectError(() => service.importSkill('total.zip', b64(totalZip), 'skip'), { status: 413, code: 'too_large' });

    // Zip bomb: the central directory understates the size; inflate output is capped -> 413 too_large.
    const zeros = Buffer.alloc(12 * 1024 * 1024, 0);
    const bombPayload = zlib.deflateRawSync(zeros, { level: 9 });
    const bomb = buildRawZip([
      { name: 'SKILL.md', data: validBuf },
      { name: 'bomb.bin', data: zeros, payload: bombPayload, uncompSize: 64, compSize: bombPayload.length, crc: 1 },
    ]);
    assert.ok(bomb.length < 200 * 1024, 'bomb sample stays small');
    await expectError(() => service.importSkill('bomb.zip', b64(bomb), 'skip'), { status: 413, code: 'too_large' });
    assert.equal(await pathExists(path.join(libraryDir, 'embedded-skill')), false);

    // No partial entries from any failed import; no staging/backup leftovers.
    const state = await service.getState();
    assert.equal(state.skills.length, 0);
    const leftovers = (await fsp.readdir(libraryDir)).filter((n) => n.startsWith('.skills-console-'));
    assert.deepEqual(leftovers, []);
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('export: flat skills, invalid entries, junk/symlink skipping and export limits', async () => {
  const env = await makeEnv();
  try {
    const { service, libraryDir, dir } = env;
    const flatText = skillText({ name: 'flat-export', description: 'Flat export', body: 'Flat export body' });
    await writeDeep(path.join(libraryDir, 'flat-file.md'), flatText);
    const flatOut = await service.exportSkill('lib:file:flat-file.md');
    assert.equal(flatOut.filename, 'flat-export.zip');
    let entries = readZip(flatOut.buffer).entries;
    assert.deepEqual(entries.map((e) => e.path), ['flat-export/SKILL.md']);
    assert.equal(entries[0].data.toString('utf8'), flatText);

    await fsp.mkdir(path.join(libraryDir, 'missing-skill'), { recursive: true });
    const invalidErr = await expectError(() => service.exportSkill('lib:dir:missing-skill'), { status: 422, code: 'invalid_skill' });
    assert.ok(invalidErr);
    await expectError(() => service.exportSkill('lib:dir:nope'), { status: 404, code: 'not_found' });
    await expectError(() => service.exportSkill('nonsense'), { status: 400, code: 'invalid_id' });
    await service.deleteSkill('lib:file:flat-file.md');
    await expectError(() => service.exportSkill('lib:file:flat-file.md'), { status: 404, code: 'not_found' });

    // Junk files and directory links inside a valid bundle are skipped on export and in detail.files.
    const packText = skillText({ name: 'pack-skill', description: 'Pack', body: 'Pack body' });
    await writeDeep(path.join(libraryDir, 'pack-skill', 'SKILL.md'), packText);
    await writeDeep(path.join(libraryDir, 'pack-skill', 'refs', 'a.md'), 'ref-a');
    await writeDeep(path.join(libraryDir, 'pack-skill', '.DS_Store'), 'junk');
    await writeDeep(path.join(libraryDir, 'pack-skill', 'refs', 'Thumbs.db'), 'junk');
    await writeDeep(path.join(libraryDir, 'pack-skill', '__MACOSX', 'x.txt'), 'junk');
    const outsideData = path.join(dir, 'outside-data');
    await writeDeep(path.join(outsideData, 'secret.txt'), 'top-secret-resource');
    await makeDirLink(outsideData, path.join(libraryDir, 'pack-skill', 'linked-out'));
    const packOut = await service.exportSkill('lib:dir:pack-skill');
    assert.equal(packOut.filename, 'pack-skill.zip');
    entries = readZip(packOut.buffer).entries.map((e) => e.path).sort();
    assert.deepEqual(entries, ['pack-skill/SKILL.md', 'pack-skill/refs/a.md']);
    assert.equal(packOut.buffer.includes(Buffer.from('top-secret-resource')), false);
    const packDetail = (await service.getDetail('lib:dir:pack-skill')).skill;
    assert.deepEqual(packDetail.files.map((f) => f.path), ['SKILL.md', 'refs/a.md']);
    assert.equal(packDetail.files.some((f) => f.path.includes('linked-out')), false);

    // 400-file limit: SKILL.md + 400 resource files = 401 -> 413 too_large.
    const manyRoot = path.join(libraryDir, 'many-files');
    await writeDeep(path.join(manyRoot, 'SKILL.md'), skillText({ name: 'many-files', description: 'Many' }));
    await Promise.all(Array.from({ length: 400 }, (_, i) => fsp.writeFile(path.join(manyRoot, `f${String(i).padStart(3, '0')}.txt`), 'x')));
    await expectError(() => service.exportSkill('lib:dir:many-files'), { status: 413, code: 'too_large' });

    // 50 MiB total limit: two large files trip the size accounting.
    const hugeRoot = path.join(libraryDir, 'huge-export');
    await writeDeep(path.join(hugeRoot, 'SKILL.md'), skillText({ name: 'huge-export', description: 'Huge' }));
    for (const name of ['big1.bin', 'big2.bin']) {
      const fh = await fsp.open(path.join(hugeRoot, name), 'w');
      await fh.truncate(26 * 1024 * 1024);
      await fh.close();
    }
    await expectError(() => service.exportSkill('lib:dir:huge-export'), { status: 413, code: 'too_large' });
  } finally {
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- HTTP

function startHttpServer(handler, getPeer = () => ownerPeer()) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res, getPeer(req))).catch((err) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      if (!res.writableEnded) res.end(String((err && err.stack) || err));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        server,
        port,
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function httpRequest(base, { method = 'GET', path: urlPath = '/', headers = {}, body, chunks, agent } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlPath, base);
    const options = { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { ...headers } };
    if (agent !== undefined) options.agent = agent;
    const req = http.request(options, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(parts);
        let json;
        try {
          json = JSON.parse(buf.toString('utf8'));
        } catch {
          /* binary or non-JSON response */
        }
        resolve({ status: res.statusCode, headers: res.headers, buf, json });
      });
    });
    req.on('error', reject);
    if (chunks) {
      for (const c of chunks) req.write(c);
      req.end();
    } else if (body !== undefined) {
      req.end(body);
    } else {
      req.end();
    }
  });
}

test('http: owner-only auth, routing, methods, origin checks and content type', async () => {
  const env = await makeEnv();
  let currentPeer = ownerPeer();
  const handler = createApiHandler(env.service, { logger: { error() {} } });
  const srv = await startHttpServer(handler, () => currentPeer);
  try {
    const { base } = srv;
    let r = await httpRequest(base, { path: `${API_PREFIX}/state` });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.ok(Array.isArray(r.json.skills));
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.match(r.headers['content-type'], /^application\/json/);

    // Non-owner / unauthenticated peers are rejected by the handler itself.
    currentPeer = { principal: { kind: 'guest' } };
    r = await httpRequest(base, { path: `${API_PREFIX}/state` });
    assert.equal(r.status, 403);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.error.code, 'forbidden');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    r = await httpRequest(base, { path: `${API_PREFIX}/unknown` });
    assert.equal(r.status, 403);
    r = await httpRequest(base, { method: 'POST', path: `${API_PREFIX}/save`, headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'forbidden');
    currentPeer = { principal: { kind: 'owner' }, id: 'not-enough-without-principal-check' };
    assert.equal((await httpRequest(base, { path: `${API_PREFIX}/state` })).status, 200);
    for (const peer of [null, undefined, {}, { principal: null }, { principal: {} }, { principal: { kind: 'user' } }]) {
      currentPeer = peer;
      r = await httpRequest(base, { path: `${API_PREFIX}/state` });
      assert.equal(r.status, 403, `peer ${JSON.stringify(peer)}`);
      assert.equal(r.json.error.code, 'forbidden');
    }
    currentPeer = ownerPeer();

    // Routing: unknown paths 404, prefix stripping only at a path boundary.
    r = await httpRequest(base, { path: `${API_PREFIX}/nope` });
    assert.equal(r.status, 404);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.error.code, 'not_found');
    for (const p of [API_PREFIX, `${API_PREFIX}/`, `${API_PREFIX}/state/`, '/other/state', `${API_PREFIX}state`, '/state', `${API_PREFIX}/STATE`]) {
      r = await httpRequest(base, { path: p });
      assert.equal(r.status, 404, p);
      assert.equal(r.json.error.code, 'not_found', p);
    }

    // Wrong method -> 405 with Allow.
    for (const [method, p, allow, withBody] of [
      ['POST', '/state', 'GET', true],
      ['POST', '/detail', 'GET', true],
      ['POST', '/export', 'GET', true],
      ['GET', '/save', 'POST', false],
      ['GET', '/delete', 'POST', false],
      ['GET', '/import', 'POST', false],
      ['PUT', '/state', 'GET', true],
      ['OPTIONS', '/state', 'GET', false],
      ['DELETE', '/save', 'POST', false],
      ['PATCH', '/import', 'POST', true],
    ]) {
      r = await httpRequest(base, { method, path: `${API_PREFIX}${p}`, headers: { 'content-type': 'application/json' }, body: withBody ? '{}' : undefined });
      assert.equal(r.status, 405, `${method} ${p}`);
      assert.equal(r.headers.allow, allow, `${method} ${p} allow`);
      assert.equal(r.json.error.code, 'method_not_allowed');
      assert.equal(r.headers['cache-control'], 'no-store');
    }

    const saveUrl = `${API_PREFIX}/save`;
    const makeBody = (name) => JSON.stringify({ name, description: `Skill ${name}`, body: 'HTTP body' });
    const jsonHeaders = (body, extra = {}) => ({ 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...extra });

    // Foreign or null Origin -> 403, before Content-Type/body validation.
    let body = makeBody('origin-denied');
    for (const origin of ['http://evil.example', 'null', 'file:///C:/x', 'http://127.0.0.1:1', 'http://localhost']) {
      r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { origin }), body });
      assert.equal(r.status, 403, `origin ${origin}`);
      assert.equal(r.json.error.code, 'forbidden');
    }
    assert.equal((await env.service.getState()).skills.some((s) => s.name === 'origin-denied'), false);

    // Same-origin Origin passes.
    body = makeBody('http-origin-ok');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { origin: base }), body });
    assert.equal(r.status, 200);
    assert.equal(r.json.id, 'lib:dir:http-origin-ok');

    // Sec-Fetch-Site: same-origin / none pass; cross-site / same-site are rejected.
    body = makeBody('fetch-site-ok');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { 'sec-fetch-site': 'same-origin' }), body });
    assert.equal(r.status, 200);
    body = makeBody('fetch-site-none');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { 'sec-fetch-site': 'none' }), body });
    assert.equal(r.status, 200);
    for (const site of ['cross-site', 'same-site']) {
      body = makeBody(`fetch-site-${site}`);
      r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { 'sec-fetch-site': site }), body });
      assert.equal(r.status, 403, site);
      assert.equal(r.json.error.code, 'forbidden');
      assert.equal((await env.service.getState()).skills.some((s) => s.name === `fetch-site-${site}`), false);
    }
    // A foreign Origin is rejected even when Sec-Fetch-Site claims same-origin.
    body = makeBody('origin-spoof');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { origin: 'http://evil.example', 'sec-fetch-site': 'same-origin' }), body });
    assert.equal(r.status, 403);

    // GET routes are not subject to the POST origin rule.
    r = await httpRequest(base, { path: `${API_PREFIX}/export?id=${encodeURIComponent('lib:dir:http-origin-ok')}`, headers: { origin: 'http://evil.example' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'application/zip');

    // Content-Type must be application/json (parameters allowed).
    body = makeBody('ct-missing');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: { 'content-length': String(Buffer.byteLength(body)) }, body });
    assert.equal(r.status, 415);
    assert.equal(r.json.error.code, 'unsupported_file');
    body = makeBody('ct-text');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: jsonHeaders(body, { 'content-type': 'text/plain' }), body });
    assert.equal(r.status, 415);
    assert.equal(r.json.error.code, 'unsupported_file');
    body = makeBody('ct-charset');
    r = await httpRequest(base, { method: 'POST', path: saveUrl, headers: { 'content-type': 'Application/JSON; charset=utf-8' }, body });
    assert.equal(r.status, 200);
    assert.equal(r.json.id, 'lib:dir:ct-charset');
    // The Content-Type gate applies to every POST route.
    r = await httpRequest(base, { method: 'POST', path: `${API_PREFIX}/delete`, headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ id: 'lib:dir:ct-charset' }) });
    assert.equal(r.status, 415);
    assert.equal((await env.service.getState()).skills.some((s) => s.name === 'ct-charset'), true);
    r = await httpRequest(base, { method: 'POST', path: `${API_PREFIX}/import`, headers: { 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(r.status, 415);
    assert.equal(r.json.error.code, 'unsupported_file');
  } finally {
    await srv.close();
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

test('http: JSON parsing, body limits, save/detail/import/export/delete and error masking', async () => {
  const env = await makeEnv();
  const logs = [];
  const handler = createApiHandler(env.service, { logger: { error: (...args) => logs.push(args) } });
  const srv = await startHttpServer(handler);
  try {
    const { base } = srv;
    const post = (p, body, extraHeaders = {}) =>
      httpRequest(base, {
        method: 'POST',
        path: `${API_PREFIX}${p}`,
        headers: { 'content-type': 'application/json', ...extraHeaders },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    const get = (p, extraHeaders = {}) => httpRequest(base, { path: `${API_PREFIX}${p}`, headers: extraHeaders });

    // Malformed / invalid JSON bodies.
    for (const bad of ['not json at all', '[]', 'null', '"str"', '42', '{bad']) {
      let r = await post('/save', bad);
      assert.equal(r.status, 400, bad);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.error.code, 'invalid_request');
      assert.equal(r.headers['cache-control'], 'no-store');
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
    }
    let r = await httpRequest(base, { method: 'POST', path: `${API_PREFIX}/save`, headers: { 'content-type': 'application/json', 'content-length': '0' } });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await httpRequest(base, { method: 'POST', path: `${API_PREFIX}/save`, headers: { 'content-type': 'application/json' } });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');

    // Save through HTTP.
    const saveBody = {
      name: 'http-saved',
      description: 'Saved over HTTP',
      whenToUse: 'Always',
      body: '## HTTP body\n\nHello.',
      modelInvocable: true,
      userInvocable: false,
    };
    r = await post('/save', saveBody);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.id, 'lib:dir:http-saved');
    assert.equal(r.json.skill.name, 'http-saved');
    assert.equal(r.json.skill.valid, true);
    const id = r.json.id;

    // Validation and conflict error shapes.
    r = await post('/save', { name: 'Bad Name', description: '' });
    assert.equal(r.status, 422);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.error.code, 'invalid_skill');
    assert.equal(r.json.error.fieldErrors.name, 'invalid_name');
    assert.equal(r.json.error.fieldErrors.description, 'missing_description');
    r = await post('/save', { name: 'http-saved', description: 'dup' });
    assert.equal(r.status, 409);
    assert.equal(r.json.error.code, 'conflict');
    assert.equal(r.json.error.fieldErrors.name, 'conflict');
    assert.ok(r.json.error.message.includes('http-saved'));

    // Detail with URL-encoded query id.
    r = await get(`/detail?id=${encodeURIComponent(id)}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.skill.body, '## HTTP body\n\nHello.');
    assert.equal(r.json.skill.userInvocable, false);
    assert.equal(r.json.skill.raw.startsWith('---\nname: "http-saved"\n'), true);
    r = await get('/detail');
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await get('/detail?id=');
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await get('/detail?id=' + encodeURIComponent('bogus:id'));
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_id');
    r = await get('/detail?id=' + encodeURIComponent('lib:dir:does-not-exist'));
    assert.equal(r.status, 404);
    assert.equal(r.json.error.code, 'not_found');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');

    // Import markdown and zip.
    const importText = skillText({ name: 'http-import', description: 'Imported via HTTP', body: 'Imported body' });
    r = await post('/import', { fileName: 'http-import.md', dataBase64: b64(importText), mode: 'skip' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.result, { status: 'imported', id: 'lib:dir:http-import', name: 'http-import', filesCount: 1 });
    const zipBuf = createZip([
      zipFile('http-zip/SKILL.md', skillText({ name: 'http-zip', description: 'Zip via HTTP', body: 'Zip body' })),
      zipFile('http-zip/references/ref.md', 'ref text'),
    ]);
    r = await post('/import', { fileName: 'http-zip.zip', dataBase64: b64(zipBuf), mode: 'rename' });
    assert.equal(r.status, 200);
    assert.equal(r.json.result.status, 'imported');
    assert.equal(r.json.result.filesCount, 2);
    r = await post('/import', { fileName: 'http-zip.zip', dataBase64: b64(zipBuf) });
    assert.equal(r.status, 200);
    assert.equal(r.json.result.status, 'skipped');
    assert.equal(r.json.result.reason, 'conflict');
    r = await post('/import', { fileName: 'http-zip.zip', dataBase64: b64(zipBuf), mode: 'rename' });
    assert.equal(r.status, 200);
    assert.equal(r.json.result.status, 'renamed');
    assert.equal(r.json.result.name, 'http-zip-2');
    assert.equal(r.json.result.renamedFrom, 'http-zip');

    // Export over HTTP returns the zip with attachment headers.
    r = await get(`/export?id=${encodeURIComponent('lib:dir:http-zip')}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'application/zip');
    assert.equal(r.headers['content-disposition'], 'attachment; filename="http-zip.zip"');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(Number(r.headers['content-length']), r.buf.length);
    const exportedEntries = readZip(r.buf).entries;
    assert.deepEqual(exportedEntries.map((e) => e.path).sort(), ['http-zip/SKILL.md', 'http-zip/references/ref.md']);
    assert.equal(exportedEntries.find((e) => e.path.endsWith('ref.md')).data.toString('utf8'), 'ref text');
    // Export errors are JSON with security headers.
    r = await get('/export?id=' + encodeURIComponent('lib:dir:nope'));
    assert.equal(r.status, 404);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.error.code, 'not_found');
    assert.equal(r.headers['cache-control'], 'no-store');
    r = await get('/export');
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    await fsp.mkdir(path.join(env.libraryDir, 'broken-export'), { recursive: true });
    r = await get('/export?id=' + encodeURIComponent('lib:dir:broken-export'));
    assert.equal(r.status, 422);
    assert.equal(r.json.error.code, 'invalid_skill');

    // Delete.
    r = await post('/delete', { id: 'lib:dir:http-import' });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.id, 'lib:dir:http-import');
    r = await post('/delete', { id: 'lib:dir:http-import' });
    assert.equal(r.status, 404);
    assert.equal(r.json.error.code, 'not_found');
    r = await post('/delete', {});
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await post('/delete', { id: 'ext:' + Buffer.from(path.join(env.dir, 'x', 'SKILL.md')).toString('base64url') });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'read_only');

    // Import field validation.
    r = await post('/import', { fileName: 'x.md' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await post('/import', { fileName: 'x.txt', dataBase64: b64(importText) });
    assert.equal(r.status, 415);
    assert.equal(r.json.error.code, 'unsupported_file');
    r = await post('/import', { fileName: 'x.md', dataBase64: b64(importText), mode: 'bogus' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');
    r = await post('/import', { fileName: 'x.md', dataBase64: '!!!' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'invalid_request');

    // Content-Length fast rejection: declared > 16 MiB -> 413 without reading a body.
    r = await httpRequest(base, {
      method: 'POST',
      path: `${API_PREFIX}/save`,
      headers: { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1) },
      agent: false,
    });
    assert.equal(r.status, 413);
    assert.equal(r.json.error.code, 'too_large');
    assert.equal(r.headers['cache-control'], 'no-store');

    // Streamed (chunked) body over the limit -> 413, while the server stays healthy.
    const chunk = Buffer.alloc(1024 * 1024, 0x20);
    r = await httpRequest(base, {
      method: 'POST',
      path: `${API_PREFIX}/save`,
      headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked' },
      chunks: Array.from({ length: 17 }, () => chunk),
    });
    assert.equal(r.status, 413);
    assert.equal(r.json.error.code, 'too_large');
    r = await get('/state');
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(logs.length, 0, 'no handler-level errors logged for normal failures');

    // Unexpected exceptions: masked 500, stack logged server-side, never sent to the client.
    const errorLogs = [];
    const boom = new Error('super secret database password');
    const throwingService = {
      async getState() {
        throw boom;
      },
      async getDetail() {
        throw new SkillConsoleError(409, 'conflict', 'custom conflict');
      },
      async exportSkill() {
        throw boom;
      },
    };
    const badHandler = createApiHandler(throwingService, { logger: { error: (...args) => errorLogs.push(args) } });
    const bad = await startHttpServer(badHandler);
    try {
      r = await httpRequest(bad.base, { path: `${API_PREFIX}/state` });
      assert.equal(r.status, 500);
      assert.equal(r.json.ok, false);
      assert.equal(r.json.error.code, 'internal_error');
      assert.equal(r.json.error.message, 'Internal server error');
      const raw = r.buf.toString('utf8');
      assert.equal(raw.includes('super secret'), false);
      assert.equal(raw.includes('at '), false);
      assert.equal(raw.includes('.js'), false);
      assert.equal(r.headers['cache-control'], 'no-store');
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
      assert.ok(errorLogs.length >= 1);
      assert.equal(errorLogs[0][1], boom);
      r = await httpRequest(bad.base, { path: `${API_PREFIX}/detail?id=${encodeURIComponent('lib:dir:x')}` });
      assert.equal(r.status, 409);
      assert.equal(r.json.error.code, 'conflict');
      assert.equal(r.json.error.message, 'custom conflict');
    } finally {
      await bad.close();
    }
  } finally {
    await srv.close();
    await fsp.rm(env.dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- index.js

test('index: apply registers the prefix route and reads optional services lazily', async () => {
  assert.deepEqual(plugin.inject, ['webServer']);
  assert.equal('Config' in plugin, false);
  const dir = await newCaseDir('index');
  try {
    const lib = path.join(dir, 'custom-lib');
    const agentsHome = path.join(dir, 'agents-home');
    const bundled = path.join(dir, 'bundled');
    await fsp.mkdir(agentsHome, { recursive: true });
    await fsp.mkdir(bundled, { recursive: true });
    const ws = path.join(dir, 'workspace');
    await fsp.mkdir(path.join(ws, '.git'), { recursive: true });
    await writeDeep(path.join(ws, '.dsh', 'skills', 'idx-project', 'SKILL.md'), skillText({ name: 'idx-project', description: 'Project via index', body: 'Project body' }));
    const services = {};
    let registered = null;
    let effectLabel = null;
    let disposer = null;
    const ctx = {
      get: (name) => services[name],
      webServer: {
        register: (route) => {
          registered = route;
          return () => {
            registered = null;
          };
        },
      },
      effect: (fn, label) => {
        effectLabel = label;
        disposer = fn();
        return disposer;
      },
    };
    plugin.apply(ctx, { libraryDir: lib, agentsHome, bundledSkillDir: bundled, dshHome: path.join(dir, 'ignored-dsh-home') });
    assert.ok(registered);
    assert.equal(effectLabel, 'skills-console: API');
    assert.equal(registered.kind, 'prefix');
    assert.equal(registered.path, '/skills-console/api');
    assert.equal(registered.auth, 'required');
    assert.equal(typeof registered.handler, 'function');

    // Serve the registered handler with an owner peer.
    const served = await startHttpServer(registered.handler);
    try {
      let r = await httpRequest(served.base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.equal(r.json.libraryDir, path.resolve(lib));
      assert.equal(r.json.skills.length, 0);

      // Services activate later: the handler looks them up through ctx.get on every call.
      // DSH 0.4.0-alpha.2 Workspace: no path/directory/root. The root is read from
      // registry.environments.mainDirectory(defaultEnvironmentId), synchronously.
      let mainDirectoryArg;
      services.workspaceRegistry = {
        list: () => [{ id: 'ws-1', title: 'WS', defaultEnvironmentId: 'env-ws' }],
        environments: {
          mainDirectory: (id) => {
            mainDirectoryArg = id;
            if (id !== 'env-ws') throw new Error('EnvironmentUnknownError');
            return ws;
          },
        },
      };
      services.skills = {
        snapshot: async ({ cwd }) => ({
          skills:
            cwd === ws
              ? [
                  {
                    name: 'idx-virtual',
                    description: 'Virtual via index',
                    whenToUse: '',
                    invocation: { modelInvocable: true, userInvocable: false },
                    source: 'runtime',
                    provider: 'test',
                  },
                ]
              : [],
          complete: true,
        }),
        get: async (name, opts) =>
          name === 'idx-virtual' && opts && opts.cwd === ws
            ? {
                name: 'idx-virtual',
                description: 'Virtual via index',
                whenToUse: '',
                invocation: { modelInvocable: true, userInvocable: false },
                source: 'runtime',
                content: 'Virtual body via index',
              }
            : undefined,
      };
      r = await httpRequest(served.base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.skills.map((s) => s.name).sort(), ['idx-project', 'idx-virtual']);
      const proj = r.json.skills.find((s) => s.name === 'idx-project');
      assert.equal(proj.source, 'project-dsh');
      assert.equal(proj.origin, 'workspace');
      assert.deepEqual(proj.workspace, { path: ws, title: 'WS' });
      assert.equal(mainDirectoryArg, 'env-ws', 'workspace root must come from environments.mainDirectory(defaultEnvironmentId)');
      const virt = r.json.skills.find((s) => s.name === 'idx-virtual');
      assert.equal(virt.kind, 'virtual');
      assert.equal(virt.readOnly, true);
      assert.equal(virt.id, encodeRegId('idx-virtual', ws));
      const vr = await httpRequest(served.base, { path: '/skills-console/api/detail?id=' + encodeURIComponent(virt.id) });
      assert.equal(vr.status, 200);
      assert.equal(vr.json.skill.body, 'Virtual body via index');

      // Older hosts (<= 0.3.0-rc.5) lack the environments store; legacy workspace.path still works.
      services.workspaceRegistry = { list: () => [{ path: ws, title: 'WS-legacy' }] };
      r = await httpRequest(served.base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      const legacyProj = r.json.skills.find((s) => s.name === 'idx-project');
      assert.ok(legacyProj, 'legacy workspace.path must still expose project skill sources');
      assert.equal(legacyProj.source, 'project-dsh');
      assert.deepEqual(legacyProj.workspace, { path: ws, title: 'WS-legacy' });

      // Save through the handler lands in the configured library directory.
      r = await httpRequest(served.base, {
        method: 'POST',
        path: '/skills-console/api/save',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'idx-saved', description: 'Saved via index', body: 'Body' }),
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.id, 'lib:dir:idx-saved');
      assert.equal(await pathExists(path.join(lib, 'idx-saved', 'SKILL.md')), true);

      // Services that throw degrade to empty results instead of failing /state.
      services.workspaceRegistry = {
        list: () => {
          throw new Error('not ready');
        },
      };
      services.skills = {
        snapshot: async () => {
          throw new Error('not ready');
        },
        get: async () => {
          throw new Error('not ready');
        },
      };
      r = await httpRequest(served.base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      assert.equal(r.json.ok, true);
      assert.ok(r.json.skills.some((s) => s.name === 'idx-saved'));
      assert.equal(r.json.skills.some((s) => s.name === 'idx-project' || s.name === 'idx-virtual'), false);

      // Non-owner peer is rejected by the handler itself.
      const deny = await startHttpServer(registered.handler, () => ({ principal: { kind: 'guest' } }));
      try {
        r = await httpRequest(deny.base, { path: '/skills-console/api/state' });
        assert.equal(r.status, 403);
        assert.equal(r.json.error.code, 'forbidden');
      } finally {
        await deny.close();
      }
    } finally {
      await served.close();
    }

    // ctx.effect receives the webServer disposer.
    assert.equal(typeof disposer, 'function');
    assert.equal(typeof disposer(), 'undefined');
    assert.equal(registered, null);

    // Default libraryDir = <dshHome>/skills when config.libraryDir is absent.
    const services2 = {};
    let registered2 = null;
    const dshHome = path.join(dir, 'dsh-home');
    await writeDeep(path.join(dshHome, 'skills', 'home-lib', 'SKILL.md'), skillText({ name: 'home-lib', description: 'Home lib' }));
    plugin.apply(
      {
        get: (name) => services2[name],
        webServer: {
          register: (route) => {
            registered2 = route;
            return () => {};
          },
        },
        effect: (fn) => fn(),
      },
      { dshHome, agentsHome, bundledSkillDir: bundled },
    );
    const served2 = await startHttpServer(registered2.handler);
    try {
      const r = await httpRequest(served2.base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      assert.equal(r.json.libraryDir, path.resolve(path.join(dshHome, 'skills')));
      assert.ok(r.json.skills.some((s) => s.name === 'home-lib'));
    } finally {
      await served2.close();
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- project scope

test('project scope: create, edit, import, clone and delete stay inside the workspace', async () => {
  const dir = await newCaseDir('proj-scope');
  try {
    const project = path.join(dir, 'project');
    await fsp.mkdir(path.join(project, '.git'), { recursive: true });
    const libraryDir = path.join(dir, 'home', 'skills');
    await fsp.mkdir(libraryDir, { recursive: true });
    const service = new SkillConsoleService({
      libraryDir,
      getWorkspaces: async () => [{ path: project, title: 'Demo' }],
    });

    const initial = await service.getState();
    assert.deepEqual(initial.workspaces, [{ path: project, title: 'Demo' }]);

    // Create a skill in the project scope.
    const created = await service.saveSkill({ name: 'proj-only', description: 'Project skill', body: 'Only for demo', scope: 'project', workspacePath: project });
    assert.equal(created.skill.source, 'project-dsh');
    assert.equal(created.skill.editable, true);
    assert.deepEqual(created.skill.workspace, { path: project, title: 'Demo' });
    const createdPath = path.join(project, '.dsh', 'skills', 'proj-only', 'SKILL.md');
    assert.equal(created.skill.path, createdPath);
    const createdRaw = await fsp.readFile(createdPath, 'utf8');
    assert.ok(createdRaw.includes('name: "proj-only"'));
    assert.ok(createdRaw.includes('description: "Project skill"'));
    assert.ok(createdRaw.endsWith('---\n\nOnly for demo\n'));

    // The same name is still free in the global library: project skills are isolated.
    const global = await service.saveSkill({ name: 'proj-only', description: 'Global twin', body: 'For everyone' });
    assert.equal(global.id, 'lib:dir:proj-only');
    assert.ok(global.skill.shadowedBy, 'the library twin is shadowed by the higher-priority project skill');

    // State exposes the managed project entry with proj ids and project counts.
    const state = await service.getState();
    const projEntry = state.skills.find((s) => s.source === 'project-dsh' && s.name === 'proj-only');
    assert.ok(projEntry);
    assert.equal(projEntry.id, encodeProjDirId(path.join(project, '.dsh', 'skills'), 'proj-only'));
    assert.equal(state.counts.project, 1);
    assert.equal(state.counts.library, 1);

    // Structured edit of the project skill keeps it inside the project.
    const edited = await service.saveSkill({ id: projEntry.id, name: 'proj-only', description: 'Edited in project', body: 'v2' });
    assert.equal(edited.skill.path, createdPath);
    assert.equal(edited.skill.description, 'Edited in project');

    // Import into the project scope, with rename on conflict.
    const importOne = await service.importSkill('imported.md', b64(skillText({ name: 'imported', description: 'Imported to project' })), 'skip', { scope: 'project', workspacePath: project });
    assert.equal(importOne.status, 'imported');
    assert.equal(importOne.id, encodeProjDirId(path.join(project, '.dsh', 'skills'), 'imported'));
    const importDup = await service.importSkill('imported.md', b64(skillText({ name: 'imported', description: 'v2' })), 'rename', { scope: 'project', workspacePath: project });
    assert.equal(importDup.status, 'renamed');
    assert.equal(importDup.id, encodeProjDirId(path.join(project, '.dsh', 'skills'), 'imported-2'));

    // Clone a library skill into the project scope.
    const cloned = await service.cloneSkill({ id: global.id, name: 'cloned-into-project', scope: 'project', workspacePath: project });
    assert.equal(cloned.id, encodeProjDirId(path.join(project, '.dsh', 'skills'), 'cloned-into-project'));
    assert.ok(await fsp.stat(path.join(project, '.dsh', 'skills', 'cloned-into-project', 'SKILL.md')));

    // Unregistered workspace paths are rejected before any write.
    await expectError(() => service.saveSkill({ name: 'outside', description: 'x', scope: 'project', workspacePath: path.join(dir, 'elsewhere') }), { status: 403, code: 'forbidden' });
    await expectError(() => service.importSkill('outside.md', b64(skillText({ name: 'outside', description: 'x' })), 'skip', { scope: 'project' }), { status: 400, code: 'invalid_request' });
    await expectError(() => service.cloneSkill({ id: global.id, name: 'nope', scope: 'project', workspacePath: path.join(dir, 'not-registered') }), { status: 403, code: 'forbidden' });
    await expectError(() => service.saveSkill({ name: 'bad-scope', description: 'x', scope: 'workspace' }), { status: 400, code: 'invalid_request' });
    assert.ok(await fsp.stat(path.join(libraryDir, 'proj-only', 'SKILL.md')), 'the global library twin is untouched');

    // Deleting the project skill removes only its own directory.
    await service.deleteSkill(projEntry.id);
    await expectError(() => service.getDetail(projEntry.id), { status: 404, code: 'not_found' });
    assert.ok(await fsp.stat(path.join(libraryDir, 'proj-only', 'SKILL.md')));
    // Deletion is revalidated: a proj id that no longer resolves is 404, not a blind delete.
    await expectError(() => service.deleteSkill(projEntry.id), { status: 404, code: 'not_found' });

    const final = await service.getState();
    assert.equal(final.counts.project, 3);
    assert.ok(final.skills.every((s) => s.source !== 'project-dsh' || s.name !== 'proj-only'));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('project scope: nested workspaces share one project root and invalid entries stay repairable', async () => {
  const dir = await newCaseDir('proj-share');
  try {
    const project = path.join(dir, 'project');
    await fsp.mkdir(path.join(project, '.git'), { recursive: true });
    const nested = path.join(project, 'sub');
    const libraryDir = path.join(dir, 'home', 'skills');
    await fsp.mkdir(libraryDir, { recursive: true });
    await fsp.mkdir(path.join(project, '.dsh', 'skills', 'broken'), { recursive: true });
    await fsp.writeFile(path.join(project, '.dsh', 'skills', 'flat-one.md'), skillText({ name: 'flat-one', description: 'Flat in project' }), 'utf8');
    const service = new SkillConsoleService({
      libraryDir,
      getWorkspaces: async () => [{ path: project, title: 'Root' }, { path: nested, title: 'Nested' }],
    });
    const state = await service.getState();
    // Both workspaces resolve to the same project root: the dir is scanned once.
    assert.equal(state.skills.filter((s) => s.source === 'project-dsh' && s.name === 'flat-one').length, 1);
    const broken = state.skills.find((s) => s.source === 'project-dsh' && s.name === 'broken');
    assert.ok(broken, 'invalid project bundles stay listed');
    assert.equal(broken.valid, false);
    assert.equal(broken.editable, true);
    assert.ok(broken.errors.includes('missing_frontmatter'));
    // Repair the broken entry through the managed save path.
    const repaired = await service.saveSkill({ id: broken.id, name: 'broken', description: 'Repaired', body: 'Now valid' });
    assert.equal(repaired.skill.valid, true);
    // A flat project skill renames within the project directory.
    const flat = state.skills.find((s) => s.source === 'project-dsh' && s.name === 'flat-one');
    const renamed = await service.saveSkill({ id: flat.id, name: 'flat-one-renamed', description: 'Flat in project' });
    assert.equal(renamed.id, encodeProjFileId(path.join(project, '.dsh', 'skills'), 'flat-one-renamed.md'));
    assert.ok(await fsp.stat(path.join(project, '.dsh', 'skills', 'flat-one-renamed.md')));
    await assert.rejects(() => fsp.stat(path.join(project, '.dsh', 'skills', 'flat-one.md')), { code: 'ENOENT' });
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('http: project scope save/import/delete flow over the JSON API', async () => {
  const dir = await newCaseDir('proj-http');
  try {
    const project = path.join(dir, 'project');
    await fsp.mkdir(path.join(project, '.git'), { recursive: true });
    const libraryDir = path.join(dir, 'home', 'skills');
    await fsp.mkdir(libraryDir, { recursive: true });
    const service = new SkillConsoleService({
      libraryDir,
      getWorkspaces: async () => [{ path: project, title: 'Demo' }],
    });
    const handler = createApiHandler(service, { logger: { error() {} } });
    const srv = await startHttpServer(handler);
    try {
      const { base } = srv;
      const post = (p, body) =>
        httpRequest(base, {
          method: 'POST',
          path: `/skills-console/api${p}`,
          headers: { 'content-type': 'application/json' },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        });
      let r = await httpRequest(base, { path: '/skills-console/api/state' });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.workspaces, [{ path: project, title: 'Demo' }]);

      r = await post('/save', { name: 'via-http', description: 'Project over HTTP', scope: 'project', workspacePath: project });
      assert.equal(r.status, 200);
      assert.equal(r.json.skill.source, 'project-dsh');

      r = await post('/import', { fileName: 'http-import.md', dataBase64: b64(skillText({ name: 'http-import', description: 'Imported over HTTP' })), mode: 'skip', scope: 'project', workspacePath: project });
      assert.equal(r.status, 200);
      assert.equal(r.json.result.status, 'imported');

      r = await httpRequest(base, { path: '/skills-console/api/state' });
      assert.equal(r.json.counts.project, 2);
      assert.ok(r.json.skills.some((s) => s.source === 'project-dsh' && s.name === 'via-http'));

      // Deleting through the API works for the managed project entry.
      const entry = r.json.skills.find((s) => s.source === 'project-dsh' && s.name === 'via-http');
      r = await post('/delete', { id: entry.id });
      assert.equal(r.status, 200);
      const after = await service.getState();
      assert.equal(after.counts.project, 1);
    } finally {
      await srv.close();
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
