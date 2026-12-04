import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('every data-i18n key in index.html exists in de, fr, en, it', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const i18n = JSON.parse(fs.readFileSync(path.join(rootDir, 'src', 'lernblitz_i18n.json'), 'utf8'));

  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 10, `Expected at least 10 data-i18n keys, found ${keys.length}`);

  for (const lang of ['de', 'fr', 'en', 'it']) {
    assert.ok(i18n[lang], `Missing language '${lang}' in lernblitz_i18n.json`);
    for (const k of keys) {
      assert.ok(i18n[lang][k], `Missing key '${k}' for language '${lang}'`);
    }
  }
});

test('switching language to Italian translates all data-i18n keys', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const i18n = JSON.parse(fs.readFileSync(path.join(rootDir, 'src', 'lernblitz_i18n.json'), 'utf8'));
  const keys = [...new Set([...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]))];

  for (const k of keys) {
    assert.notEqual(i18n.it[k], undefined);
    if (k !== 'nav_quiz') {
      assert.notEqual(i18n.it[k], i18n.de[k], `Italian key '${k}' should differ from German`);
    }
  }
});
