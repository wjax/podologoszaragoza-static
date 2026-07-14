import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const SITE = path.resolve('site');
const problems = [];

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

function refsFrom(text, isCss) {
  const out = [];
  if (isCss) {
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) out.push(m[1]);
  } else {
    for (const m of text.matchAll(/(?:href|src)=["']([^"']+)["']/g)) out.push(m[1]);
    for (const m of text.matchAll(/srcset=["']([^"']+)["']/g))
      for (const part of m[1].split(',')) out.push(part.trim().split(/\s+/)[0]);
  }
  return out;
}

const SKIP = /^(https?:|\/\/|mailto:|tel:|data:|javascript:|#|$)/;

for await (const file of walk(SITE)) {
  const isCss = file.endsWith('.css');
  if (!isCss && !file.endsWith('.html')) continue;
  const text = await readFile(file, 'utf8');
  for (const raw of refsFrom(text, isCss)) {
    const ref = raw.trim();
    if (SKIP.test(ref)) continue;
    const clean = decodeURIComponent(ref.split(/[?#]/)[0]);
    if (!clean) continue;
    const target = clean.startsWith('/')
      ? path.join(SITE, clean)
      : path.resolve(path.dirname(file), clean);
    const ok = clean.endsWith('/')
      ? existsSync(path.join(target, 'index.html'))
      : existsSync(target) || existsSync(path.join(target, 'index.html'));
    if (!ok) problems.push(`${path.relative(SITE, file)}: ${ref}`);
  }
}

if (problems.length) {
  console.log('MISSING TARGETS:');
  for (const p of [...new Set(problems)]) console.log('  ' + p);
  process.exitCode = 1;
} else {
  console.log('OK — all local references resolve.');
}
