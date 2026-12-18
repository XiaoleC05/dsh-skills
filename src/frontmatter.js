// SKILL.md frontmatter: parser, validator, formatter.
// Only the YAML subset skills use. Unknown top-level blocks stay verbatim.

export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export const KNOWN_FIELD_NAMES = ['name', 'description', 'whenToUse', 'disable-model-invocation', 'user-invocable'];
const KNOWN_KEYS = new Set(KNOWN_FIELD_NAMES);
const KEY_LINE_RE = /^([^\s#][^:]*?)[ \t]*:(?:[ \t]+(.*))?$/;
const FLAG_TRUE = new Set(['true', 'yes', 'on', '1']);
const FLAG_FALSE = new Set(['false', 'no', 'off', '0']);

export function normalizeNewlines(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n');
}

/** LF line endings plus one trailing newline. */
export function normalizeRawContent(text) {
  const s = normalizeNewlines(text);
  return s.endsWith('\n') ? s : s + '\n';
}

/** Windows device names are reserved even with an extension (CON.txt). */
export function isReservedDeviceName(value) {
  if (typeof value !== 'string') return false;
  const base = value.split('.')[0].replace(/ +$/, '').toLowerCase();
  return RESERVED_DEVICE_RE.test(base);
}

function addUnique(list, code) {
  if (!list.includes(code)) list.push(code);
}

function countIndent(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function stripPlainComment(line) {
  const lead = line.replace(/^[ \t]+/, '');
  if (lead.startsWith('#')) return '';
  const m = /[ \t]#/.exec(line);
  return (m ? line.slice(0, m.index) : line).trim();
}

function foldPlain(lines) {
  let out = '';
  let pending = 0;
  let started = false;
  for (const raw of lines) {
    if (raw.replace(/^[ \t]+/, '').startsWith('#')) continue;
    const t = stripPlainComment(raw);
    if (t === '') {
      if (started) pending++;
      continue;
    }
    if (!started) {
      out = t;
      started = true;
    } else if (pending > 0) {
      out += '\n'.repeat(pending) + t;
      pending = 0;
    } else {
      out += ' ' + t;
    }
  }
  return out;
}

/** Split frontmatter lines into top-level key blocks; collect stray top-level lines. */
export function splitTopLevelBlocks(lines) {
  const blocks = [];
  const stray = [];
  let cur = null;
  let pending = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      if (cur) cur.lines.push(line);
      continue;
    }
    if (line[0] === ' ' || line[0] === '\t') {
      if (cur) cur.lines.push(line);
      else stray.push(i);
      continue;
    }
    if (line[0] === '#') {
      if (cur) cur.lines.push(line);
      else pending.push(line);
      continue;
    }
    const m = KEY_LINE_RE.exec(line);
    if (m) {
      const own = [line];
      const block = {
        key: m[1].trim(),
        valueRaw: m[2] ?? '',
        lines: own,
        text: [...pending, line].join('\n'),
        leading: pending,
      };
      pending = [];
      cur = block;
      blocks.push(block);
      continue;
    }
    stray.push(i);
  }
  for (const block of blocks) block.text = [...block.leading, ...block.lines].join('\n');
  return { blocks, stray };
}

function parseBlockHeader(trimmed) {
  const m = /^([|>])((?:[+-]?\d?|\d?[+-]?))[ \t]*(?:#.*)?$/.exec(trimmed);
  if (!m) return null;
  const ind = m[2];
  return {
    style: m[1],
    chomp: ind.includes('-') ? '-' : ind.includes('+') ? '+' : '',
    indent: /\d/.test(ind) ? Number(ind.match(/\d/)[0]) : 0,
  };
}

function applyChomp(full, chomp) {
  if (chomp === '+') return full;
  const stripped = full.replace(/\n+$/, '');
  if (chomp === '-') return stripped;
  return stripped === '' ? '' : stripped + '\n';
}

function foldBlockLines(lines) {
  let out = '';
  let prevKind = 'none';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') {
      out += '\n';
      prevKind = 'blank';
      continue;
    }
    const moreIndented = /^[ \t]/.test(line);
    if (prevKind === 'none') out = line;
    else if (prevKind === 'blank') out += line;
    else if (moreIndented || prevKind === 'more') out += '\n' + line;
    else out += ' ' + line;
    prevKind = moreIndented ? 'more' : 'text';
  }
  return out;
}

function parseBlockScalar(header, contLines) {
  const content = [];
  let required = header.indent > 0 ? header.indent : -1;
  for (const line of contLines) {
    if (line.trim() === '') {
      content.push('');
      continue;
    }
    const ind = countIndent(line);
    if (ind === 0 && line.startsWith('#')) break; // trailing comment ends the scalar
    if (required < 0) {
      if (ind === 0) return { ok: false };
      required = ind;
    }
    if (ind < required) {
      if (line.replace(/^[ \t]+/, '').startsWith('#')) break;
      return { ok: false };
    }
    content.push(line.slice(required));
  }
  let full;
  if (header.style === '|') {
    full = content.length ? content.join('\n') + '\n' : '';
  } else {
    full = content.length ? foldBlockLines(content) + '\n' : '';
  }
  return { ok: true, value: applyChomp(full, header.chomp) };
}

function parseQuoted(lines, quote) {
  let buf = '';
  let found = false;
  let trailing = '';
  for (let li = 0; li < lines.length && !found; li++) {
    const s = lines[li];
    let j = li === 0 ? 1 : 0;
    for (; j < s.length; j++) {
      const ch = s[j];
      if (quote === '"') {
        if (ch === '\\') {
          if (j + 1 < s.length) {
            buf += ch + s[j + 1];
            j++;
          } else {
            buf += '\\';
          }
        } else if (ch === '"') {
          found = true;
          trailing = s.slice(j + 1);
          break;
        } else {
          buf += ch;
        }
      } else if (ch === "'") {
        if (s[j + 1] === "'") {
          buf += "'";
          j++;
        } else {
          found = true;
          trailing = s.slice(j + 1);
          break;
        }
      } else {
        buf += ch;
      }
    }
    if (!found) buf += '\n';
  }
  if (!found) return { ok: false };
  const rest = trailing.trim();
  if (rest !== '' && !rest.startsWith('#')) return { ok: false };
  const folded = buf.replace(/\n[ \t]*/g, ' ');
  if (quote === "'") return { ok: true, value: folded };
  try {
    const value = JSON.parse('"' + folded + '"');
    return typeof value === 'string' ? { ok: true, value } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Parse one YAML scalar value (plain, quoted, or block scalar) given its continuation lines. */
export function parseYamlValue(firstRest, continuationLines = []) {
  const first = typeof firstRest === 'string' ? firstRest : '';
  const lines = Array.isArray(continuationLines) ? continuationLines : [];
  const header = parseBlockHeader(first.trim());
  if (header) return parseBlockScalar(header, lines);
  const lead = first.replace(/^[ \t]+/, '');
  if (lead.startsWith('"')) return parseQuoted([lead, ...lines], '"');
  if (lead.startsWith("'")) return parseQuoted([lead, ...lines], "'");
  return { ok: true, value: foldPlain([first, ...lines]) };
}

function parseBlockValue(block) {
  return parseYamlValue(block.valueRaw ?? '', block.lines.slice(1));
}

function parseFlagValue(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
    return null;
  }
  if (typeof value !== 'string') return null;
  const t = value.trim().toLowerCase();
  if (FLAG_TRUE.has(t)) return true;
  if (FLAG_FALSE.has(t)) return false;
  return null;
}

function fieldErrorKey(yamlKey) {
  return yamlKey;
}

/**
 * Parse and validate one SKILL.md document.
 * parse errors come first in `errors`; `name` falls back to options.fallbackName.
 */
export function parseSkillDocument(rawInput, options = {}) {
  const fallbackName = typeof options.fallbackName === 'string' ? options.fallbackName : '';
  const original = typeof rawInput === 'string' ? rawInput : String(rawInput ?? '');
  const text = normalizeNewlines(original);
  const lines = text.split('\n');
  const errors = [];
  const fieldErrors = {};
  const doc = {
    raw: original,
    text,
    hasFrontmatter: false,
    closed: false,
    errors,
    fieldErrors,
    name: fallbackName,
    description: '',
    whenToUse: '',
    modelInvocable: true,
    userInvocable: true,
    body: '',
    bodyRaw: '',
    unknownBlocks: [],
    valid: false,
  };
  if (lines[0] !== '---') {
    addUnique(errors, 'missing_frontmatter');
    doc.body = text.trim();
    return doc;
  }
  doc.hasFrontmatter = true;
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^---[ \t]*$/.test(lines[i])) {
      close = i;
      break;
    }
  }
  if (close < 0) {
    addUnique(errors, 'unclosed_frontmatter');
    doc.body = lines.slice(1).join('\n').trim();
    return doc;
  }
  doc.closed = true;
  doc.bodyRaw = lines.slice(close + 1).join('\n');
  doc.body = doc.bodyRaw.trim();

  const { blocks, stray } = splitTopLevelBlocks(lines.slice(1, close));
  if (stray.length > 0) addUnique(errors, 'invalid_frontmatter');

  const values = {};
  for (const block of blocks) {
    if (!KNOWN_KEYS.has(block.key)) {
      doc.unknownBlocks.push({ key: block.key, text: block.text });
      continue;
    }
    const parsed = parseBlockValue(block);
    if (!parsed.ok) {
      addUnique(errors, 'invalid_frontmatter');
      const fk = fieldErrorKey(block.key);
      if (!fieldErrors[fk]) fieldErrors[fk] = 'invalid_frontmatter';
      continue;
    }
    values[block.key] = parsed.value;
  }

  // name
  const rawName = values.name;
  if (rawName === undefined || rawName === null || rawName === '') {
    addUnique(errors, 'missing_name');
    if (!fieldErrors.name) fieldErrors.name = 'missing_name';
  } else if (typeof rawName !== 'string') {
    addUnique(errors, 'invalid_name');
    if (!fieldErrors.name) fieldErrors.name = 'invalid_name';
  } else {
    doc.name = rawName;
    if (isReservedDeviceName(rawName)) {
      addUnique(errors, 'invalid_name');
      if (!fieldErrors.name) fieldErrors.name = 'reserved_name';
    } else if (!SKILL_NAME_RE.test(rawName)) {
      addUnique(errors, 'invalid_name');
      if (!fieldErrors.name) fieldErrors.name = 'invalid_name';
    }
  }

  // description
  const rawDesc = values.description;
  if (typeof rawDesc === 'string' && rawDesc.trim() !== '') {
    doc.description = rawDesc.trim();
  } else {
    addUnique(errors, 'missing_description');
    if (!fieldErrors.description) fieldErrors.description = 'missing_description';
  }

  if (typeof values.whenToUse === 'string') doc.whenToUse = values.whenToUse.trim();

  // invocation flags
  for (const [yamlKey, prop, invert] of [
    ['disable-model-invocation', 'modelInvocable', true],
    ['user-invocable', 'userInvocable', false],
  ]) {
    if (!(yamlKey in values)) continue;
    const flag = parseFlagValue(values[yamlKey]);
    if (flag === null) {
      addUnique(errors, 'invalid_invocation');
      if (!fieldErrors[yamlKey]) fieldErrors[yamlKey] = 'invalid_invocation';
    } else {
      doc[prop] = invert ? !flag : flag;
    }
  }

  doc.valid = errors.length === 0;
  return doc;
}

/** Structured fields -> SKILL.md text. Known keys are rebuilt; unknown blocks reattached. */
export function buildSkillContent(fields = {}) {
  const name = fields.name ?? '';
  const description = fields.description ?? '';
  const whenToUse = fields.whenToUse ?? '';
  const modelInvocable = fields.modelInvocable !== false;
  const userInvocable = fields.userInvocable !== false;
  const unknownBlocks = Array.isArray(fields.unknownBlocks) ? fields.unknownBlocks : [];
  const out = ['---'];
  out.push(`name: ${JSON.stringify(String(name))}`);
  out.push(`description: ${JSON.stringify(String(description))}`);
  out.push(`whenToUse: ${JSON.stringify(String(whenToUse))}`);
  out.push(`disable-model-invocation: ${modelInvocable ? 'false' : 'true'}`);
  out.push(`user-invocable: ${userInvocable ? 'true' : 'false'}`);
  for (const block of unknownBlocks) {
    const text = typeof block === 'string' ? block : block && typeof block.text === 'string' ? block.text : '';
    const cleaned = normalizeNewlines(text).replace(/\s+$/, '');
    if (cleaned.trim() !== '') out.push(cleaned);
  }
  out.push('---');
  const body = normalizeNewlines(fields.body ?? '').trim();
  if (body !== '') out.push('', body);
  return out.join('\n') + '\n';
}

/** Change only the name value; everything else (unknown blocks, body) stays byte-identical modulo LF. */
export function renameSkillInRaw(rawInput, newName) {
  const text = normalizeNewlines(rawInput);
  const lines = text.split('\n');
  if (lines[0] !== '---') return normalizeRawContent(text);
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^---[ \t]*$/.test(lines[i])) {
      close = i;
      break;
    }
  }
  if (close < 0) return normalizeRawContent(text);
  const fmLines = lines.slice(1, close);
  const { blocks } = splitTopLevelBlocks(fmLines);
  const edits = [];
  let offset = 0;
  for (const block of blocks) {
    const start = offset + block.leading.length;
    const len = block.lines.length;
    offset = start + len;
    if (block.key !== 'name') continue;
    const trailingBlanks = [];
    for (let i = len - 1; i >= 1; i--) {
      if (block.lines[i].trim() === '') trailingBlanks.unshift(block.lines[i]);
      else break;
    }
    edits.push({ start, len, replacement: [`name: ${JSON.stringify(String(newName))}`, ...trailingBlanks] });
  }
  if (edits.length === 0) return normalizeRawContent(text);
  // Replace every name block (duplicates included), back to front so earlier offsets stay valid.
  for (let i = edits.length - 1; i >= 0; i--) fmLines.splice(edits[i].start, edits[i].len, ...edits[i].replacement);
  const out = ['---', ...fmLines, '---', ...lines.slice(close + 1)].join('\n');
  return normalizeRawContent(out);
}
