#!/usr/bin/env node
/**
 * Verifies every resolved tarball URL in package-lock.json is still fetchable
 * from the configured registry (HEAD request), enforcing proxybro's supply-chain
 * requirement without bypassing registry policy.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const lockPath = resolve(process.cwd(), 'package-lock.json');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const packages = lock.packages ?? {};
const urls = new Set();

for (const [pkgPath, entry] of Object.entries(packages)) {
  if (pkgPath === '' || !entry || typeof entry.resolved !== 'string') continue;
  if (entry.link) continue;
  urls.add(entry.resolved);
}

const failures = [];
for (const url of urls) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) {
      failures.push(`${res.status} ${url}`);
    }
  } catch (err) {
    failures.push(`ERR ${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (failures.length > 0) {
  console.error(`Lockfile registry check failed (${failures.length}/${urls.size}):`);
  for (const line of failures) console.error(`  - ${line}`);
  process.exit(1);
}

console.log(`Lockfile registry check passed (${urls.size} packages verified).`);
