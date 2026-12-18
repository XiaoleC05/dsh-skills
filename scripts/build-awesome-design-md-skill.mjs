#!/usr/bin/env node
// Converts a local checkout of VoltAgent/awesome-design-md into the
// skills/awesome-design-md DSH skill. No network access is performed here.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'skills', 'awesome-design-md');
const SLUG_RE = /^[a-z0-9][a-z0-9.-]*$/;

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--source') args.source = argv[++i];
    else if (token === '--out') args.out = argv[++i];
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function normalizeLf(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function escapeCell(text) {
  return String(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
}

function parseReadmeEntries(readme) {
  const entries = [];
  const categories = [];
  let inCollection = false;
  let category = null;
  for (const line of normalizeLf(readme).split('\n')) {
    if (/^## Collection\s*$/.test(line)) {
      inCollection = true;
      category = null;
      continue;
    }
    if (inCollection && /^## /.test(line)) break;
    if (!inCollection) continue;
    const heading = /^### (.+?)\s*$/.exec(line);
    if (heading) {
      category = heading[1].trim();
      if (!categories.includes(category)) categories.push(category);
      continue;
    }
    if (!category) continue;
    const item = /^- \[\*\*(.+?)\*\*\]\(https:\/\/getdesign\.md\/([^/]+)\/design-md\)\s*-\s*(.+?)\s*$/.exec(line);
    if (!item) continue;
    entries.push({
      category,
      display: item[1].trim(),
      slug: item[2].trim(),
      summary: item[3].trim(),
    });
  }
  return { entries, categories };
}

function firstDescription(frontmatter) {
  const match = /^description:\s*(.+)$/m.exec(frontmatter);
  if (!match) return '';
  let value = match[1].trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try { value = JSON.parse(value); } catch { value = value.slice(1, -1); }
  } else if (value.startsWith("'") && value.endsWith("'")) {
    value = value.slice(1, -1).replace(/''/g, "'");
  }
  return value.replace(/\s+/g, ' ').trim();
}

function gitInfo(source) {
  const run = (args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
  try {
    return {
      commit: run(['rev-parse', 'HEAD']),
      date: run(['show', '-s', '--format=%cI', 'HEAD']),
      subject: run(['show', '-s', '--format=%s', 'HEAD']),
    };
  } catch (error) {
    throw new Error(`--source must be a git checkout so the snapshot commit can be recorded: ${error.message}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.source) {
    console.log('Usage: node scripts/build-awesome-design-md-skill.mjs --source <awesome-design-md checkout> [--out <skill dir>]');
    process.exitCode = args.help ? 0 : 2;
    return;
  }
  const source = path.resolve(args.source);
  const out = path.resolve(args.out || DEFAULT_OUT);
  const upstreamDesignRoot = path.join(source, 'design-md');
  const [readme, license, designNames] = await Promise.all([
    fs.readFile(path.join(source, 'README.md'), 'utf8'),
    fs.readFile(path.join(source, 'LICENSE'), 'utf8'),
    fs.readdir(upstreamDesignRoot, { withFileTypes: true }),
  ]);
  if (!license.includes('MIT License') || !license.includes('VoltAgent')) {
    throw new Error('Unexpected upstream LICENSE; refusing to build without the MIT/VoltAgent license text.');
  }
  const { entries: readmeEntries, categories: readmeCategories } = parseReadmeEntries(readme);
  const dirs = designNames.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const slug of dirs) {
    if (!SLUG_RE.test(slug)) throw new Error(`Unsafe upstream slug: ${slug}`);
  }
  const dirSet = new Set(dirs);
  const readmeSlugs = new Set(readmeEntries.map((entry) => entry.slug));
  for (const slug of readmeSlugs) {
    if (!dirSet.has(slug)) throw new Error(`README lists "${slug}" but design-md/${slug} is missing.`);
  }

  const manualEntries = [
    {
      category: 'Productivity & SaaS',
      display: 'Slack',
      slug: 'slack',
      summary: 'Workplace messaging platform. Deep aubergine primary, cream-lavender hero gradients, blue links, pill CTAs.',
      note: 'Not listed in the upstream README; classified here from its DESIGN.md.',
    },
  ];
  const manualBySlug = new Map(manualEntries.map((entry) => [entry.slug, entry]));
  const docs = new Map();
  let upstreamDesignBytes = 0;
  let normalizedDesignBytes = 0;
  let omittedDesignFiles = 0;
  const unlisted = [];
  for (const slug of dirs) {
    const dir = path.join(upstreamDesignRoot, slug);
    const names = await fs.readdir(dir);
    omittedDesignFiles += names.filter((name) => name !== 'DESIGN.md').length;
    const rawBuffer = await fs.readFile(path.join(dir, 'DESIGN.md'));
    const raw = rawBuffer.toString('utf8');
    if (!raw.trim()) throw new Error(`design-md/${slug}/DESIGN.md is empty`);
    upstreamDesignBytes += rawBuffer.length;
    const normalized = normalizeLf(raw);
    normalizedDesignBytes += Buffer.byteLength(normalized, 'utf8');
    const fmMatch = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
    const frontmatter = fmMatch ? fmMatch[1] : null;
    const pro = Boolean(frontmatter && /^license:\s*.*getdesign\.md License/im.test(frontmatter));
    const analyzedBy = Boolean(frontmatter && /^analyzedBy:\s*getdesign\.md\s*$/im.test(frontmatter));
    if (pro !== analyzedBy) {
      throw new Error(`${slug}: inconsistent DESIGN.md Pro markers (license=${pro}, analyzedBy=${analyzedBy})`);
    }
    const format = frontmatter ? 'A' : 'B';
    if (!frontmatter && !/^# Design System Inspired by /m.test(normalized)) {
      throw new Error(`design-md/${slug}/DESIGN.md has neither frontmatter nor a recognized numbered-format title`);
    }
    docs.set(slug, {
      slug,
      format,
      pro,
      rawLength: rawBuffer.length,
      normalized,
      frontmatter,
      hasResponsive: /^## (?:Responsive Behavior|8\. Responsive Behavior)\s*$/m.test(normalized),
      hasDosAndDonts: /^## (?:Do's and Don'ts|7\. Do's and Don'ts)\s*$/m.test(normalized),
    });
    if (!readmeSlugs.has(slug) && !manualBySlug.has(slug)) {
      unlisted.push(slug);
    }
  }
  for (const entry of manualEntries) {
    if (!dirSet.has(entry.slug)) throw new Error(`Manual catalog entry "${entry.slug}" has no matching upstream directory.`);
  }
  for (const slug of unlisted) {
    const doc = docs.get(slug);
    const description = firstDescription(doc.frontmatter || '');
    manualEntries.push({
      category: 'Other (not listed in upstream README)',
      display: slug,
      slug,
      summary: description || 'See the DESIGN.md analysis for details.',
      note: 'Not listed in the upstream README; summary derived from frontmatter.',
    });
    manualBySlug.set(slug, manualEntries[manualEntries.length - 1]);
  }

  const categories = [...readmeCategories];
  for (const entry of manualEntries) {
    if (!categories.includes(entry.category)) categories.push(entry.category);
  }
  const catalog = [];
  for (const category of categories) {
    const items = readmeEntries
      .filter((entry) => entry.category === category)
      .map((entry) => ({ ...entry, ...docs.get(entry.slug) }));
    for (const entry of manualEntries.filter((item) => item.category === category)) {
      items.push({ ...entry, ...docs.get(entry.slug) });
    }
    if (items.length > 0) catalog.push({ category, items });
  }
  const totalEntries = catalog.reduce((sum, group) => sum + group.items.length, 0);
  if (totalEntries !== dirs.length) {
    throw new Error(`Catalog count ${totalEntries} does not match ${dirs.length} upstream DESIGN.md directories`);
  }

  const commit = gitInfo(source);
  const counts = {
    total: docs.size,
    formatA: [...docs.values()].filter((doc) => doc.format === 'A').length,
    formatB: [...docs.values()].filter((doc) => doc.format === 'B').length,
    pro: [...docs.values()].filter((doc) => doc.pro).length,
    standard: [...docs.values()].filter((doc) => !doc.pro).length,
    withoutResponsive: [...docs.values()].filter((doc) => !doc.hasResponsive).length,
    formatAWithoutDos: [...docs.values()].filter((doc) => doc.format === 'A' && !doc.hasDosAndDonts).map((doc) => doc.slug),
    readmeEntries: readmeEntries.length,
  };
  const today = new Date().toISOString().slice(0, 10);
  const outputFiles = [];
  const writeOut = async (relative, content) => {
    const target = path.join(out, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    outputFiles.push(relative);
  };

  const designsDir = path.join(out, 'references', 'designs');
  await fs.rm(designsDir, { recursive: true, force: true });
  await fs.mkdir(designsDir, { recursive: true });
  for (const slug of dirs) {
    const normalized = docs.get(slug).normalized;
    await fs.writeFile(path.join(designsDir, `${slug}.md`), normalized, 'utf8');
    outputFiles.push(`references/designs/${slug}.md`);
  }
  await fs.writeFile(path.join(out, 'LICENSE'), license, 'utf8');
  outputFiles.push('LICENSE');

  const sourceLine = `https://github.com/VoltAgent/awesome-design-md/blob/${commit.commit}`;
  const index = [];
  index.push('# Design system index', '');
  index.push(`Snapshot of [VoltAgent/awesome-design-md](${sourceLine}) at commit \`${commit.commit}\` (${commit.date}).`);
  index.push('');
  index.push(`**${counts.total} designs** · ${counts.formatA} Format A (YAML frontmatter + token maps) · ${counts.formatB} Format B (numbered prose) · ${counts.pro} DESIGN.md Pro · ${counts.standard} with no per-file license marker.`);
  index.push('');
  index.push('Read `references/designs/<slug>.md` (relative to the skill root) before designing with an entry. Paths in the table are relative to this file.');
  index.push('');
  index.push('| Column | Meaning |', '| --- | --- |');
  index.push('| Format A | YAML frontmatter with `colors`, `typography`, `rounded`, `spacing`, `components`, followed by narrative sections; may use `{colors.*}`-style document-local references. |');
  index.push('| Format B | No YAML frontmatter; starts with a title and numbered sections, with values inline in prose and tables. |');
  index.push('| Pro = yes | Frontmatter includes `analyzedBy: getdesign.md` and `license: "getdesign.md License — https://getdesign.md/license"`. Keep those lines when copying. |');
  index.push('| Pro = no | No per-file license marker; the file is covered by the upstream repository MIT license. |');
  for (const group of catalog) {
    index.push('', `## ${group.category} (${group.items.length})`, '');
    index.push('| Design system | Slug / file | What it captures | Format | Pro |', '| --- | --- | --- | --- | --- |');
    for (const item of group.items) {
      const note = item.note ? ` _(${escapeCell(item.note)})_` : '';
      index.push(`| **${escapeCell(item.display)}** | [\`${item.slug}\`](designs/${item.slug}.md) | ${escapeCell(item.summary)}${note} | ${docs.get(item.slug).format} | ${docs.get(item.slug).pro ? 'yes' : 'no'} |`);
    }
  }
  index.push('', '## Notes', '');
  index.push(`- Upstream README lists ${counts.readmeEntries} entries. ${manualEntries.map((entry) => `\`${entry.slug}\``).join(', ')} ${manualEntries.length === 1 ? 'is' : 'are'} present under \`design-md/\` but not listed there; the classification above is local.`);
  index.push('- Slugs are the upstream folder names and file stems under `references/designs/`; some include dots (for example `linear.app`, `mistral.ai`, `together.ai`, `v0`).');
  index.push('- The upstream README advertises preview HTML files, but this snapshot contains only Markdown files. See `references/SOURCES.md`.');
  index.push('');
  await writeOut('references/index.md', index.join('\n'));

  const sources = [];
  sources.push('# Sources and provenance', '');
  sources.push('- Upstream repository: https://github.com/VoltAgent/awesome-design-md');
  sources.push(`- Upstream snapshot: commit \`${commit.commit}\` (${commit.date}), "${commit.subject}"`);
  sources.push(`- Commit URL: ${sourceLine}`);
  sources.push(`- Retrieved and converted: ${today}`);
  sources.push('- Upstream license: MIT License, Copyright (c) 2026 VoltAgent (see `LICENSE`).');
  sources.push('- Conversion maintained in: https://github.com/XiaoleC05/dsh-skills under `skills/awesome-design-md/`.');
  sources.push('');
  sources.push('## Included', '');
  sources.push(`- \`references/designs/<slug>.md\`: all ${counts.total} upstream \`design-md/<slug>/DESIGN.md\` files. Only change: CRLF line endings normalized to LF. No wording, tokens, or headers were edited.`);
  sources.push(`- \`references/index.md\`: generated catalog of all ${counts.total} entries.`);
  sources.push('- `LICENSE`: copied verbatim from upstream.');
  sources.push('- `SKILL.md`, `references/quick-reference.md`, `THIRD_PARTY_NOTICES.md`: conversion material authored for this skill.');
  sources.push('');
  sources.push('## Snapshot facts', '');
  sources.push(`- Design directories and DESIGN.md files: ${counts.total} (upstream README lists ${counts.readmeEntries}; \`slack\` is present upstream but unlisted).`);
  sources.push(`- Upstream DESIGN.md bytes: ${upstreamDesignBytes}; after LF normalization: ${normalizedDesignBytes}.`);
  sources.push(`- Format A (YAML frontmatter and token maps): ${counts.formatA}; Format B (numbered prose, no frontmatter): ${counts.formatB}.`);
  sources.push(`- DESIGN.md Pro markers: ${counts.pro} files carry \`analyzedBy: getdesign.md\` and a \`getdesign.md License\` frontmatter line; ${counts.standard} have no per-file marker.`);
  sources.push(`- Files without a Responsive Behavior section: ${counts.withoutResponsive}. Format A files without a Do's and Don'ts section: ${counts.formatAWithoutDos.length ? counts.formatAWithoutDos.map((slug) => `\`${slug}\``).join(', ') : 'none'}.`);
  sources.push(`- Omitted upstream files: root README/CONTRIBUTING/.github/.gitignore, and ${omittedDesignFiles} per-design non-DESIGN files (stub README.md files pointing at getdesign.md).`);
  sources.push('');
  sources.push('## Regenerate', '');
  sources.push('From a checkout of `VoltAgent/awesome-design-md` at the desired commit, run from the dsh-skills repository root:');
  sources.push('');
  sources.push('```powershell');
  sources.push('node scripts/build-awesome-design-md-skill.mjs --source <path-to-awesome-design-md>');
  sources.push('```');
  sources.push('');
  sources.push('The script rewrites `references/designs/`, `references/index.md`, `references/SOURCES.md`, `THIRD_PARTY_NOTICES.md`, and `LICENSE`; it leaves `SKILL.md` and `references/quick-reference.md` untouched.');
  sources.push('');
  await writeOut('references/SOURCES.md', sources.join('\n'));

  const proSlugs = dirs.filter((slug) => docs.get(slug).pro);
  const notices = [];
  notices.push('# Third-party notices', '');
  notices.push('## VoltAgent/awesome-design-md', '');
  notices.push('- Source: https://github.com/VoltAgent/awesome-design-md');
  notices.push(`- Snapshot: commit \`${commit.commit}\` (${commit.date})`);
  notices.push('- License: MIT License, Copyright (c) 2026 VoltAgent. The upstream license text is in `LICENSE`.');
  notices.push(`- All ${counts.total} design analyses under \`references/designs/\` originate from this repository; only CRLF line endings were normalized to LF.`);
  notices.push('');
  notices.push('## DESIGN.md Pro files', '');
  notices.push(`${proSlugs.length} of the ${counts.total} analyses carry a \`DESIGN.md Pro\` marker and this frontmatter (preserved verbatim):`);
  notices.push('');
  notices.push('```yaml');
  notices.push('analyzedBy: getdesign.md');
  notices.push('license: "getdesign.md License — https://getdesign.md/license"');
  notices.push('```');
  notices.push('');
  notices.push('Files carrying that marker:');
  notices.push('');
  for (const slug of proSlugs) notices.push(`- \`${slug}\``);
  notices.push('');
  notices.push('This skill records the upstream marker and does not relicense those files or interpret the referenced license. Review https://getdesign.md/license before redistributing them separately. The page could not be fetched during this build because TLS certificate verification failed, so no terms from it are reproduced here. The remaining files have no per-file license marker and are covered by the upstream repository MIT license.');
  notices.push('');
  notices.push('## Trademarks and visual identities', '');
  notices.push('Brand names, logos, typefaces, imagery, and visual identities referenced by these analyses remain the property of their owners. The documents are independent analyses and inspired interpretations, not official design systems; inclusion does not imply affiliation or endorsement. No brand logos, proprietary fonts, or image assets are bundled.');
  notices.push('');
  notices.push('## Local conversion changes', '');
  notices.push('Added the DSH `SKILL.md` entrypoint, catalog, selection guide, provenance, this notice, and the converter script. Copied every `DESIGN.md` with CRLF-to-LF normalization only. Omitted upstream README, CONTRIBUTING, `.github`, `.gitignore`, and per-design stub README files.');
  notices.push('');
  await writeOut('THIRD_PARTY_NOTICES.md', notices.join('\n'));

  console.log(JSON.stringify({
    out,
    commit,
    counts,
    upstreamDesignBytes,
    normalizedDesignBytes,
    omittedDesignFiles,
    writtenFiles: outputFiles.length,
    manualEntries: manualEntries.map((entry) => entry.slug),
  }, null, 2));
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
