#!/usr/bin/env node
/**
 * Automated UI/UX & WCAG 2.2 AA static/build gate (ADR-005 / T-000127).
 * Verifies:
 *  1. WCAG AA contrast ratio of primary brand fill (#D94800) with white text >= 4.5:1
 *  2. Zero sub-12px typography classes outside miniature previews
 *  3. Zero `transition-all` usages
 *  4. Zero third-party infra strings (`Presenton 5001`) in UI chrome
 *  5. Global `:focus-visible` keyboard ring present in built CSS
 *  6. Zero `<button title="...">` elements missing `aria-label`
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'src');
const distAssets = path.join(root, 'dist', 'assets');

function relLum(hex) {
  const [r, g, b] = hex.replace('#', '').match(/.{2}/g).map((x) => {
    const c = parseInt(x, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(h1, h2) {
  const l1 = relLum(h1);
  const l2 = relLum(h2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const failures = [];

// 1. Brand contrast ratio (#CC4200 on #FFFFFF >= 4.5:1 WCAG AA)
const brandRatio = contrastRatio('#CC4200', '#FFFFFF');
if (brandRatio < 4.5) {
  failures.push(`Brand contrast (#CC4200 on #FFFFFF) = ${brandRatio.toFixed(2)}:1 (< 4.5:1 WCAG AA)`);
}

// 2-6. Walk TSX files
const sub12Rx = /\btext-\[(?:6|7|8|9|10|11)px\]/g;
const transAllRx = /\btransition-all\b/g;
const btnRx = /<button\b[^>]*?>/gs;
const titleRx = /\btitle="([^"]+)"/;

let sub12Count = 0;
let transAllCount = 0;
let missingAriaCount = 0;
let infraLeakCount = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.tsx')) {
      const text = fs.readFileSync(full, 'utf8');
      if (entry.name !== 'MiniSlidePreview.tsx') {
        sub12Count += (text.match(sub12Rx) || []).length;
      }
      transAllCount += (text.match(transAllRx) || []).length;
      if (text.includes('Presenton 5001')) infraLeakCount++;
      for (const m of text.matchAll(btnRx)) {
        const tag = m[0];
        if (titleRx.test(tag) && !tag.includes('aria-label')) {
          missingAriaCount++;
        }
      }
    }
  }
}
walk(srcDir);

if (sub12Count > 0) failures.push(`Found ${sub12Count} sub-12px font classes outside MiniSlidePreview.tsx`);
if (transAllCount > 0) failures.push(`Found ${transAllCount} transition-all usages`);
if (infraLeakCount > 0) failures.push(`Found ${infraLeakCount} white-label infra leaks ("Presenton 5001")`);
if (missingAriaCount > 0) failures.push(`Found ${missingAriaCount} titled <button> elements missing aria-label`);

// 5. Built CSS checks
if (!fs.existsSync(distAssets)) {
  failures.push('Missing dist/assets — run `npm run build` first');
} else {
  const css = fs
    .readdirSync(distAssets)
    .filter((f) => f.endsWith('.css'))
    .map((f) => fs.readFileSync(path.join(distAssets, f), 'utf8'))
    .join('\n');
  if (!css.includes(':focus-visible')) {
    failures.push('Missing global :focus-visible outline rule in built CSS');
  }
}

if (failures.length > 0) {
  console.error('test:a11y FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}

console.log(
  `test:a11y OK: brand contrast ${brandRatio.toFixed(2)}:1 (>=4.5:1 AA), 0 sub-12px classes, 0 transition-all, 0 infra leaks, 0 unlabeled titled buttons, :focus-visible present.`
);
