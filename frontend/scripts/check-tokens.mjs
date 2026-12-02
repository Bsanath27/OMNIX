#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'src');
const distAssets = path.join(root, 'dist', 'assets');

if (!fs.existsSync(distAssets)) {
  console.error('Missing dist/assets — run `npm run build` first.');
  process.exit(1);
}

const cssFiles = fs.readdirSync(distAssets).filter((f) => f.endsWith('.css'));
const css = cssFiles.map((f) => fs.readFileSync(path.join(distAssets, f), 'utf8')).join('\n');

const tokenRegex = /\b(?:bg|text|border|ring|shadow|rounded)-(?:brand|surface|border|content|body|caption|subtle|card)(?:-[a-z0-9]+)*/g;
const found = new Set();

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
      const text = fs.readFileSync(full, 'utf8');
      for (const m of text.matchAll(tokenRegex)) {
        found.add(m[0]);
      }
    }
  }
}

walk(srcDir);

const missing = [];
for (const cls of [...found].sort()) {
  const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`(?:\\.|\\\\:)${escaped}(?=[\\s,{:\\\\/])`).test(css)) {
    missing.push(cls);
  }
}

if (missing.length > 0) {
  console.error('Undefined semantic token classes (missing in built CSS):', missing.join(', '));
  process.exit(1);
}

console.log(`check-tokens OK: all ${found.size} semantic token classes are present in built CSS.`);
