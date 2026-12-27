'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const rootDir = path.join(__dirname, '..');

async function textFiles(dir = rootDir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (['.git', 'node_modules', 'data'].includes(entry.name)) continue;
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await textFiles(filePath));
    } else if (/\.(js|json|md|html|css|txt)$/.test(entry.name) || entry.name === 'LICENSE') {
      files.push(filePath);
    }
  }
  return files;
}

test('package metadata permits public network-service distribution', async () => {
  const packageJson = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(packageJson.license, 'AGPL-3.0-or-later');
  assert.equal(packageJson.private, undefined);
  const license = await fs.readFile(path.join(rootDir, 'LICENSE'), 'utf8');
  assert.match(license, /GNU AFFERO GENERAL PUBLIC LICENSE/);
});

test('README contains the operator self-deployment contract', async () => {
  const readme = await fs.readFile(path.join(rootDir, 'README.md'), 'utf8');
  for (const required of [
    'DEVIN_API_KEY',
    'DEVIN_ORG_ID',
    'DEVIN_ANALYTICS_API_KEY',
    'DEVIN_CACHE_FILE',
    'npm test',
    'npm run check',
    'PORT=3000 npm start',
    'Deploy as a Devin App',
    'Security and sharing warning',
    'serving-devin-apps skill',
  ]) {
    assert.ok(readme.includes(required), `README missing ${required}`);
  }
});

test('committed files do not contain live workspace identifiers or service-user secrets', async () => {
  const files = await textFiles();
  for (const file of files) {
    const text = await fs.readFile(file, 'utf8');
    const relative = path.relative(rootDir, file);
    assert.doesNotMatch(text, /app\.devin\.ai\/sessions\/[0-9a-f]{32}/, `${relative} contains a live managing-session URL`);
    assert.doesNotMatch(text, /org-[0-9a-f]{32}/, `${relative} contains a live organization ID`);
    assert.doesNotMatch(text, /cog_[A-Za-z0-9_-]{20,}/, `${relative} contains a service-user token`);
  }
});

test('footer links to upstream rather than a managing session', async () => {
  const html = await fs.readFile(path.join(rootDir, 'public/index.html'), 'utf8');
  assert.match(html, /https:\/\/gitlab\.com\/r3xxar\/devin-usage-dashboard\/-\/issues/);
  assert.doesNotMatch(html, /app\.devin\.ai\/sessions\//);
});
