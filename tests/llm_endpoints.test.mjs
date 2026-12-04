import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadEnv() {
  const envPath = path.join(rootDir, '.env');
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    vars[k] = v;
  }
  return vars;
}

test('env.js is generated and exposes default keys without committing to git', () => {
  const gitignore = fs.readFileSync(path.join(rootDir, '.gitignore'), 'utf8');
  assert.match(gitignore, /env\.js/);
  const envJsPath = path.join(rootDir, 'env.js');
  assert.ok(fs.existsSync(envJsPath), 'env.js should exist (run generate_env.ps1)');
  const content = fs.readFileSync(envJsPath, 'utf8');
  assert.match(content, /window\.__LERNBLITZ_ENV__/);
});

test('OpenRouter models endpoint responds with valid default key', async (t) => {
  const env = loadEnv();
  const key = env.OPENROUTER_API_KEY || env.OPENROUTER_API_KEY2 || '';
  if (!key) {
    t.skip('No OPENROUTER_API_KEY in .env');
    return;
  }
  const res = await fetch('https://openrouter.ai/api/v1/models', {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(res.status, 200, `Expected 200 from OpenRouter, got ${res.status}`);
  const data = await res.json();
  assert.ok(Array.isArray(data.data) && data.data.length > 0, 'Expected non-empty model list');
});

test('DashScope / Qwen models endpoint check', async (t) => {
  const env = loadEnv();
  const key = env.DASHSCOPE_API_KEY_NEW || '';
  if (!key) {
    t.skip('No DASHSCOPE_API_KEY_NEW in .env');
    return;
  }
  const res = await fetch('https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models', {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(res.status, 200, `Expected 200 from DashScope, got ${res.status}`);
});
