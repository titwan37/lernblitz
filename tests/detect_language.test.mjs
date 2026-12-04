import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const src = fs.readFileSync(path.resolve('C:/Dev/LernBlitz/src/lernblitz.js'), 'utf8');
const match = src.match(/function detectContentLanguage\([\s\S]*?\n\}/);
assert.ok(match, 'detectContentLanguage function should exist in lernblitz.js');

const logged = [];
const context = {
    diagLog: (level, msg, detail) => logged.push({ level, msg, detail }),
    console
};
vm.createContext(context);
vm.runInContext(match[0], context);
const { detectContentLanguage } = context;

test('detects German short and long text', () => {
    const res = detectContentLanguage('Was ist der Unterschied zwischen der Zelle und dem Gewebe?');
    assert.equal(res.code, 'de');
});

test('detects French text', () => {
    const res = detectContentLanguage('La photosynthèse est le processus par lequel les plantes produisent de l’énergie.');
    assert.equal(res.code, 'fr');
});

test('detects English text', () => {
    const res = detectContentLanguage('The mitochondria are the powerhouse of the cell and produce ATP.');
    assert.equal(res.code, 'en');
});

test('detects Italian text', () => {
    const res = detectContentLanguage('Il sistema solare è composto dal Sole e da tutti i pianeti che gli orbitano intorno.');
    assert.equal(res.code, 'it');
});

test('detects Japanese text', () => {
    const res = detectContentLanguage('光合成は植物が太陽の光を使ってエネルギーを作る仕組みです。');
    assert.equal(res.code, 'ja');
});

test('detects Indonesian text', () => {
    const res = detectContentLanguage('Fotosintesis adalah proses yang digunakan oleh tumbuhan untuk menghasilkan energi.');
    assert.equal(res.code, 'id');
});

test('logs detected language via diagLog', () => {
    logged.length = 0;
    detectContentLanguage('Der Hund und die Katze sind im Garten.');
    assert.equal(logged.length, 1);
    assert.equal(logged[0].level, 'INFO');
    assert.match(logged[0].msg, /'de'/);
});
