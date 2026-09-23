import test from 'node:test';
import assert from 'node:assert/strict';
import { documentPathsFor, extractLinkTargets, findBrokenLinks, resolveLinkTarget } from '../scripts/check-doc-links.mjs';

test('link extraction reads inline, image and reference links but not code', () => {
  const markdown = [
    'See [the registry](lib/protocols/registry.ts) and ![diagram](docs/a.png "title").',
    '[ref]: docs/ref.md',
    'Inline code `[not](a-link.md)` stays text.',
    '```md',
    '[inside](fenced.md)',
    '```',
    '[after](after.md)',
  ].join('\n');
  assert.deepEqual(extractLinkTargets(markdown), ['lib/protocols/registry.ts', 'docs/a.png', 'after.md', 'docs/ref.md']);
});

test('text between two fenced blocks after blank lines is still read', () => {
  const markdown = ['Intro.', '', '```mermaid', 'A --> B', '```', '', '[between](between.md)', '', '```sh', 'npm ci', '```'].join('\n');
  assert.deepEqual(extractLinkTargets(markdown), ['between.md']);
});

test('link targets resolve against the document folder', () => {
  assert.equal(resolveLinkTarget('docs/reverse-engineering/a.md', '../../lib/hid.ts#L10'), 'lib/hid.ts');
  assert.equal(resolveLinkTarget('docs/a.md', 'diagrams/'), 'docs/diagrams');
  assert.equal(resolveLinkTarget('docs/a.md', '/README.md'), 'README.md');
  assert.equal(resolveLinkTarget('docs/a.md', 'name%20with%20space.md'), 'docs/name with space.md');
  assert.equal(resolveLinkTarget('docs/a.md', 'https://example.com/x.md'), null);
  assert.equal(resolveLinkTarget('docs/a.md', 'mailto:someone@example.com'), null);
  assert.equal(resolveLinkTarget('docs/a.md', '#section'), null);
});

test('only targets missing from the repository are reported', () => {
  const repositoryFiles = ['README.md', 'docs/a.md', 'docs/diagrams/flow.dot', 'lib/hid.ts'];
  const documents = [{path:'docs/a.md', markdown:[
    '[hid](../lib/hid.ts) [folder](diagrams/) [readme](../README.md#top)',
    '[local capture](../output/browser/run/README.md) [gone](removed.md)',
  ].join('\n')}];
  assert.deepEqual(findBrokenLinks(documents, repositoryFiles), [
    {document:'docs/a.md', target:'../output/browser/run/README.md', resolved:'output/browser/run/README.md'},
    {document:'docs/a.md', target:'removed.md', resolved:'docs/removed.md'},
  ]);
});

test('directory arguments expand to the Markdown files inside them', () => {
  const repositoryFiles = ['README.md', 'docs/b.md', 'docs/a.md', 'docs/image.png', 'docsx/c.md'];
  assert.deepEqual(documentPathsFor(['README.md', 'docs/'], repositoryFiles), ['README.md', 'docs/a.md', 'docs/b.md']);
  assert.throws(() => documentPathsFor(['missing.md'], repositoryFiles), /missing\.md/);
});
