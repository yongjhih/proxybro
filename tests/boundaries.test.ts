import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..');
const PACKAGES_DIR = join(REPO_ROOT, 'packages');

const ALLOWED_WORKSPACE_DEPS: Record<string, readonly string[]> = {
  core: [],
  proxy: ['@proxybro/core'],
  devices: ['@proxybro/core'],
  workbench: ['@proxybro/core'],
  client: ['@proxybro/core'],
  server: ['@proxybro/core', '@proxybro/proxy', '@proxybro/devices', '@proxybro/workbench'],
  cli: ['@proxybro/core', '@proxybro/client', '@proxybro/server'],
  ui: ['@proxybro/core', '@proxybro/client'],
  web: ['@proxybro/core', '@proxybro/client', '@proxybro/ui']
};

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

function extractImportSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const regex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(regex)) {
    const spec = match[1] ?? match[2];
    if (spec) {
      specs.push(spec);
    }
  }
  return specs;
}

describe('package import boundaries', () => {
  it('contains exactly the 9 architectural packages', () => {
    const actual = readdirSync(PACKAGES_DIR)
      .filter((name) => statSync(join(PACKAGES_DIR, name)).isDirectory())
      .sort();
    expect(actual).toEqual(Object.keys(ALLOWED_WORKSPACE_DEPS).sort());
  });

  it('keeps @proxybro/client free of React and node:* dependencies', () => {
    const pkgJson = JSON.parse(readFileSync(join(PACKAGES_DIR, 'client', 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const deps = Object.keys(pkgJson.dependencies ?? {});
    expect(deps).not.toContain('react');
    expect(deps).not.toContain('react-dom');

    const clientFiles = collectSourceFiles(join(PACKAGES_DIR, 'client', 'src'));
    for (const file of clientFiles) {
      const specs = extractImportSpecifiers(readFileSync(file, 'utf8'));
      const disallowed = specs.filter((spec) => spec.startsWith('node:') || spec === 'react' || spec.startsWith('react/'));
      expect(disallowed, `Disallowed import in ${file}`).toEqual([]);
    }
  });

  it('keeps @proxybro/core zero-dependency and browser-safe (no node:* imports)', () => {
    const pkgJson = JSON.parse(readFileSync(join(PACKAGES_DIR, 'core', 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(Object.keys(pkgJson.dependencies ?? {})).toEqual([]);

    const coreFiles = collectSourceFiles(join(PACKAGES_DIR, 'core', 'src'));
    for (const file of coreFiles) {
      const specs = extractImportSpecifiers(readFileSync(file, 'utf8'));
      const nodeImports = specs.filter((spec) => spec.startsWith('node:'));
      expect(nodeImports, `Disallowed node:* import in ${file}`).toEqual([]);
    }
  });

  it('enforces allowed @proxybro/* dependencies and forbids relative cross-package escapes', () => {
    for (const [pkgName, allowed] of Object.entries(ALLOWED_WORKSPACE_DEPS)) {
      const pkgDir = join(PACKAGES_DIR, pkgName);
      const pkgJson = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
        dependencies?: Record<string, string>;
      };

      const declaredWorkspaceDeps = Object.keys(pkgJson.dependencies ?? {}).filter((d) =>
        d.startsWith('@proxybro/')
      );
      for (const dep of declaredWorkspaceDeps) {
        expect(allowed, `Disallowed package.json dependency ${dep} in packages/${pkgName}`).toContain(dep);
      }

      const srcDir = join(pkgDir, 'src');
      for (const file of collectSourceFiles(srcDir)) {
        const specs = extractImportSpecifiers(readFileSync(file, 'utf8'));
        for (const spec of specs) {
          if (spec.startsWith('@proxybro/')) {
            const rootPkg = spec.split('/').slice(0, 2).join('/');
            expect(allowed, `Disallowed import "${spec}" in ${file}`).toContain(rootPkg);
          }
          if (spec.startsWith('.')) {
            const resolvedTarget = resolve(file, '..', spec);
            expect(
              resolvedTarget.startsWith(pkgDir),
              `Relative import "${spec}" in ${file} escapes packages/${pkgName}`
            ).toBe(true);
          }
        }
      }
    }
  });
});
