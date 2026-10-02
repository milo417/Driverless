// Reports relative Markdown links whose target is not a file or directory in
// the repository. "In the repository" means tracked, staged or untracked but
// not ignored, so a link into a local-only folder such as output/ fails here
// the same way it fails for everyone who clones the repo.
//
//   node scripts/check-doc-links.mjs            check the default document set
//   node scripts/check-doc-links.mjs a.md b.md  check only the given files
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

// The product-facing documents. research/notes/ holds historical notes that
// still point at local-only material, so it is checked only on request.
const DEFAULT_TARGETS = ['README.md', 'ARCHITECTURE.md', 'lib/protocols/README.md', 'docs'];

const INLINE_LINK = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const REFERENCE_LINK = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+"[^"]*")?\s*$/gm;
const EXTERNAL_TARGET = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function listRepositoryFiles() {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  return output.split('\0').filter(Boolean);
}

function directoriesOf(files) {
  const directories = new Set();
  for (const file of files) {
    let directory = path.posix.dirname(file);
    while (directory !== '.' && !directories.has(directory)) {
      directories.add(directory);
      directory = path.posix.dirname(directory);
    }
  }
  return directories;
}

/** Fenced code blocks and inline code spans are examples, not links. */
function withoutCode(markdown) {
  return markdown.replace(/^([ \t]*)(```|~~~)[^\n]*\n[\s\S]*?^\1\2[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '');
}

/** Returns every link target written in the document, in order. */
export function extractLinkTargets(markdown) {
  const text = withoutCode(markdown);
  const targets = [];
  for (const match of text.matchAll(INLINE_LINK)) targets.push(match[1]);
  for (const match of text.matchAll(REFERENCE_LINK)) targets.push(match[1]);
  return targets;
}

/** Repo-relative path a target points at, or null for external links and same-page anchors. */
export function resolveLinkTarget(documentPath, target) {
  if (EXTERNAL_TARGET.test(target) || target.startsWith('#')) return null;
  const withoutFragment = target.split('#')[0].split('?')[0];
  if (!withoutFragment) return null;
  const decoded = decodeURIComponent(withoutFragment);
  const joined = decoded.startsWith('/')
    ? decoded.slice(1)
    : path.posix.join(path.posix.dirname(documentPath), decoded);
  return path.posix.normalize(joined).replace(/\/$/, '');
}

export function findBrokenLinks(documents, repositoryFiles) {
  const files = new Set(repositoryFiles);
  const directories = directoriesOf(repositoryFiles);
  const broken = [];
  for (const { path: documentPath, markdown } of documents) {
    for (const target of extractLinkTargets(markdown)) {
      const resolved = resolveLinkTarget(documentPath, target);
      if (resolved === null) continue;
      if (!files.has(resolved) && !directories.has(resolved))
        broken.push({ document: documentPath, target, resolved });
    }
  }
  return broken;
}

/** Expands each argument into Markdown files: a file stays as is, a directory brings every .md file under it. */
export function documentPathsFor(requested, repositoryFiles) {
  const paths = [];
  for (const entry of requested) {
    const directory = entry.replace(/\/$/, '') + '/';
    const nested = repositoryFiles.filter(file => file.endsWith('.md') && file.startsWith(directory));
    if (nested.length) paths.push(...nested.sort());
    else if (repositoryFiles.includes(entry)) paths.push(entry);
    else throw new Error(`Not a Markdown file or directory in the repository: ${entry}`);
  }
  return paths;
}

export function checkRepositoryLinks(requested = []) {
  const repositoryFiles = listRepositoryFiles();
  const paths = documentPathsFor(requested.length ? requested : DEFAULT_TARGETS, repositoryFiles);
  const documents = paths.map(file => ({
    path: file,
    markdown: readFileSync(path.join(ROOT, file), 'utf8')
  }));
  return { checked: documents.length, broken: findBrokenLinks(documents, repositoryFiles) };
}

function main() {
  const { checked, broken } = checkRepositoryLinks(process.argv.slice(2));
  for (const link of broken)
    console.error(`${link.document}: ${link.target} (not in the repository: ${link.resolved})`);
  console.log(`Checked ${checked} documents, ${broken.length} broken relative links.`);
  if (broken.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
