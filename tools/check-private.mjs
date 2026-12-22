#!/usr/bin/env node
// Fails if tracked files contain private hosts, local gateway URLs or key-shaped strings.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const rules = [
  [/\b(?:\d{1,3}\.){3}\d{1,3}:\d{2,5}\b(?<!127\.0\.0\.1:\d{2,5})/, 'IP:port'],
  [/127\.0\.0\.1:47\d\d/, 'local gateway port'],
  [/\/srv\/|\/etc\/[a-z][\w-]*\/[\w.-]+\.env\b|\/root\//, 'server path'],
  [/sk-(?:ant-)?[A-Za-z0-9_-]{32,}/, 'API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
];

// Extra private names come from an untracked, git-ignored file (one per line),
// so the list itself never lands in the repository.
const extra = existsSync('.private-names')
  ? readFileSync('.private-names', 'utf8')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
  : [];
for (const w of extra)
  rules.push([new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), 'private name']);
const skip = /^(package-lock\.json|tools\/check-private\.mjs)$/;
let bad = 0;
for (const f of files) {
  if (skip.test(f) || /\.(png|jpg|gif|mp4|webm|ico)$/.test(f)) continue;
  const text = readFileSync(f, 'utf8');
  for (const [re, what] of rules) {
    const m = re.exec(text);
    if (m) {
      bad++;
      console.error(`${f}: ${what}: ${m[0].slice(0, 40)}`);
    }
  }
}
if (bad) process.exit(1);
console.log(`check-private: ${files.length} files clean`);
