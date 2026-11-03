// Code files of a project: the generated sketch ('main', kept in step with the wiring) plus any number of
// files the user writes for the same circuit. One of them is the run target that Run uploads.
import type { CodeFile, Project } from '../types.ts';

export const MAIN = 'main';

/** File name of the generated sketch for a board / language. */
export function mainName(lang: string | undefined, linux = false) {
  return lang === 'python' ? (linux ? 'app.py' : 'main.py') : linux ? 'main.cpp' : 'sketch.ino';
}

export function fileById(p: Project, id: string): CodeFile | null {
  return (p.codeFiles || []).find((f) => f.id === id) || null;
}

/** The code Run uploads: the run target, falling back to the generated sketch. */
export function codeForRun(p: Project): { id: string; text: string; lang: 'cpp' | 'python' } {
  const f = p.runFile && p.runFile !== MAIN ? fileById(p, p.runFile) : null;
  if (f) return { id: f.id, text: f.text, lang: f.lang };
  return { id: MAIN, text: p.code.text, lang: p.code.lang || 'cpp' };
}

/** A new file name that is not taken yet: sketch-2.ino, sketch-3.ino … */
export function freeName(p: Project, base: string, ext: string, taken: string[] = []) {
  const names = new Set([...(p.codeFiles || []).map((f) => f.name.toLowerCase()), ...taken.map((n) => n.toLowerCase())]);
  for (let i = 2; ; i++) {
    const n = `${base}-${i}.${ext}`;
    if (!names.has(n.toLowerCase())) return n;
  }
}

/** Starting text for a new file: an empty program in the language. */
export function template(lang: 'cpp' | 'python', linux = false) {
  if (lang === 'python') return '# New program for the same circuit.\nimport time\n\nwhile True:\n    time.sleep(1)\n';
  if (linux) return '// New program for the same circuit.\n#include <wiringPi.h>\n\nint main() {\n  wiringPiSetupGpio();\n  while (true) {\n    delay(1000);\n  }\n  return 0;\n}\n';
  return '// New sketch for the same circuit.\n\nvoid setup() {\n  Serial.begin(9600);\n}\n\nvoid loop() {\n}\n';
}

/** File names are plain names with the language's extension. */
export function validName(name: string, lang: 'cpp' | 'python') {
  const n = name.trim();
  if (!/^[\w][\w .-]{0,48}$/.test(n)) return null;
  const ext = lang === 'python' ? '.py' : /\.(ino|cpp|c|h)$/i.test(n) ? '' : '.ino';
  return lang === 'python' ? (n.toLowerCase().endsWith('.py') ? n : `${n}${ext}`) : `${n}${ext}`;
}
