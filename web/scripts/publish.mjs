// Copies the built app (../dist) into the repository root so GitHub Pages
// (deploy-from-branch, root) serves the new build. Keeps data/, tools/, docs/,
// .github/, hospitals.json, notices.json and the GTFS catalogs untouched.
import { cpSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const dist = resolve(here, '../../dist');

if (!existsSync(dist)) {
  console.error('dist/ missing — run `npm run build` first.');
  process.exit(1);
}

// Remove obsolete v3 shell files from the root (kept in git history).
const obsolete = ['js', 'style.css', 'metro.js', 'geo.js', 'lines-modal.js', 'sw.js', 'manifest.json', 'index.html'];
for (const name of obsolete) {
  const p = resolve(root, name);
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

// Drop previous hashed assets so they don't accumulate in the root.
rmSync(resolve(root, 'assets'), { recursive: true, force: true });

// Copy build output (index.html, assets/, public/*) to root.
for (const entry of readdirSync(dist)) {
  cpSync(resolve(dist, entry), resolve(root, entry), { recursive: true });
}
console.log('Published build to repository root.');
