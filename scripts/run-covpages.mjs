#!/usr/bin/env node
/**
 * Runs covpages reliably in both local dev and GitHub Actions CI.
 * If covpages is not pre-built locally, clones and builds yongjhih/covpages
 * into a temporary directory before generating docs/covpages/.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = [
  'generate',
  '--input',
  'coverage/lcov.info',
  '--output',
  'docs/covpages',
  '--title',
  'proxybro Coverage',
  '--repo',
  'yongjhih/proxybro',
  '--base-url',
  '/proxybro/covpages/'
];

const siblingCli = resolve(process.cwd(), '../covpages/bin/covpages.js');
const siblingDist = resolve(process.cwd(), '../covpages/dist/cli.js');
if (existsSync(siblingCli) && existsSync(siblingDist)) {
  execFileSync(process.execPath, [siblingCli, ...args], { stdio: 'inherit' });
  process.exit(0);
}

const workDir = mkdtempSync(join(tmpdir(), 'proxybro-covpages-'));
try {
  execFileSync('git', ['clone', '--depth', '1', 'https://github.com/yongjhih/covpages.git', workDir], {
    stdio: 'inherit'
  });
  execFileSync('npm', ['ci'], { cwd: workDir, stdio: 'inherit' });
  execFileSync('npm', ['run', 'build'], { cwd: workDir, stdio: 'inherit' });
  execFileSync(process.execPath, [join(workDir, 'bin/covpages.js'), ...args], { stdio: 'inherit' });
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
