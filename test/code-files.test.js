// Several code files per circuit: migration of old projects, the run target, names and templates.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProject } from '../src/core/project-io.ts';
import { MAIN, codeForRun, fileById, freeName, mainName, template, validName } from '../src/core/code-files.ts';

const project = (extra = {}) => normalizeProject({ version: 1, name: 'p', nextId: 1, parts: {}, wires: {}, code: { text: 'void setup(){}\nvoid loop(){}\n', auto: true, lang: 'cpp' }, ...extra });

test('old projects get no extra files and run the generated sketch', () => {
  const p = project();
  assert.deepEqual(p.codeFiles, []);
  assert.equal(p.runFile, MAIN);
  assert.deepEqual(codeForRun(p), { id: MAIN, text: p.code.text, lang: 'cpp' });
});

test('the run target is used when it exists, and falls back when it was removed', () => {
  const f = { id: 'f1', name: 'fast.ino', lang: 'cpp', text: '// fast' };
  const p = project({ codeFiles: [f], runFile: 'f1' });
  assert.equal(codeForRun(p).text, '// fast');
  assert.equal(fileById(p, 'f1'), p.codeFiles[0]);
  const q = project({ codeFiles: [], runFile: 'gone' });
  assert.equal(q.runFile, MAIN);
  assert.equal(codeForRun({ ...p, runFile: 'missing' }).id, MAIN);
});

test('broken file entries are dropped when a project is opened', () => {
  const p = project({ codeFiles: [{ id: 'ok', name: 'a.ino', lang: 'cpp', text: '' }, { name: 'no id' }, null] });
  assert.deepEqual(p.codeFiles.map((f) => f.id), ['ok']);
});

test('new file names do not clash and get the language extension', () => {
  const p = project({ codeFiles: [{ id: 'a', name: 'sketch-2.ino', lang: 'cpp', text: '' }] });
  assert.equal(freeName(p, 'sketch', 'ino', ['sketch.ino']), 'sketch-3.ino');
  assert.equal(validName('fast blink', 'cpp'), 'fast blink.ino');
  assert.equal(validName('helper.cpp', 'cpp'), 'helper.cpp');
  assert.equal(validName('main', 'python'), 'main.py');
  assert.equal(validName('../evil', 'cpp'), null);
  assert.equal(validName('', 'cpp'), null);
});

test('main file names and templates follow board and language', () => {
  assert.equal(mainName('cpp'), 'sketch.ino');
  assert.equal(mainName('python'), 'main.py');
  assert.equal(mainName('python', true), 'app.py');
  assert.equal(mainName('cpp', true), 'main.cpp');
  assert.match(template('cpp'), /void setup\(\)[\s\S]*void loop\(\)/);
  assert.match(template('python'), /while True:/);
  assert.match(template('cpp', true), /int main\(\)/);
});
