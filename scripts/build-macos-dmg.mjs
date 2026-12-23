#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = process.env.RELEASE_VERSION?.replace(/^v/, '') || pkg.version || '0.1.0';
const arch = process.arch; // arm64 | x64
const bundleNode = !process.argv.includes('--no-bundle-node');

const OUT_DIR = join(ROOT, 'release');
const STAGE_DIR = join(OUT_DIR, `stage-${arch}`);
const APP_DIR = join(STAGE_DIR, 'proxybro.app');
const CONTENTS_DIR = join(APP_DIR, 'Contents');
const MACOS_DIR = join(CONTENTS_DIR, 'MacOS');
const RESOURCES_DIR = join(CONTENTS_DIR, 'Resources');
const APP_PAYLOAD_DIR = join(RESOURCES_DIR, 'app');
const BIN_DIR = join(RESOURCES_DIR, 'bin');

rmSync(STAGE_DIR, { recursive: true, force: true });
mkdirSync(MACOS_DIR, { recursive: true });
mkdirSync(APP_PAYLOAD_DIR, { recursive: true });
mkdirSync(BIN_DIR, { recursive: true });

// 1. Copy compiled workspace packages (zero external runtime npm dependencies!)
const WORKSPACES = ['core', 'proxy', 'devices', 'workbench', 'client', 'server', 'cli', 'web'];
mkdirSync(join(APP_PAYLOAD_DIR, 'packages'), { recursive: true });
mkdirSync(join(APP_PAYLOAD_DIR, 'node_modules', '@proxybro'), { recursive: true });

writeFileSync(
  join(APP_PAYLOAD_DIR, 'package.json'),
  JSON.stringify({ name: 'proxybro-bundle', private: true, type: 'module', version }, null, 2) + '\n'
);

for (const name of WORKSPACES) {
  const srcPkgDir = join(ROOT, 'packages', name);
  const dstPkgDir = join(APP_PAYLOAD_DIR, 'packages', name);
  const srcDist = join(srcPkgDir, 'dist');
  if (!existsSync(srcDist)) {
    throw new Error(`Missing build output: ${srcDist}. Run "npm run build" first.`);
  }
  mkdirSync(dstPkgDir, { recursive: true });
  copyFileSync(join(srcPkgDir, 'package.json'), join(dstPkgDir, 'package.json'));
  cpSync(srcDist, join(dstPkgDir, 'dist'), { recursive: true });
  symlinkSync(`../../packages/${name}`, join(APP_PAYLOAD_DIR, 'node_modules', '@proxybro', name));
}

// 2. Bundle Node.js runtime (so macOS users don't even need Node installed!)
if (bundleNode) {
  const nodeBin = process.execPath;
  console.log(`Bundling Node.js runtime (${process.version}, ${arch}) from ${nodeBin}`);
  copyFileSync(nodeBin, join(BIN_DIR, 'node'));
  chmodSync(join(BIN_DIR, 'node'), 0o755);
}

// 3. Create CLI wrapper inside Resources/bin/proxybro
const cliWrapper = `#!/bin/sh
set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RES_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
if [ -x "$SCRIPT_DIR/node" ]; then
  NODE_BIN="$SCRIPT_DIR/node"
else
  NODE_BIN="$(command -v node)"
fi
exec "$NODE_BIN" "$RES_DIR/app/packages/cli/dist/index.js" "$@"
`;
writeFileSync(join(BIN_DIR, 'proxybro'), cliWrapper, { mode: 0o755 });

// 4. Create native macOS App Launcher executable (supports automatic port hopping)
const launcherScript = `#!/bin/sh
set -eu
CONTENTS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RES_DIR="$CONTENTS_DIR/Resources"
LOG_DIR="$HOME/Library/Logs"
DATA_DIR="$HOME/.proxybro"
RUNTIME_JSON="$DATA_DIR/runtime.json"
mkdir -p "$LOG_DIR" "$DATA_DIR"

PORT="\${PROXYBRO_PORT:-8888}"

is_proxybro_port() {
  curl -fsS --max-time 1 "http://127.0.0.1:$1/api/health" 2>/dev/null | grep -q '"recordCount"'
}

read_runtime_port() {
  if [ -f "$RUNTIME_JSON" ]; then
    sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\\([0-9][0-9]*\\).*/\\1/p' "$RUNTIME_JSON" | head -n 1
  fi
}

# 1. If proxybro is already running on the recorded runtime port or PORT..PORT+19, open it immediately!
RT_PORT="$(read_runtime_port || true)"
if [ -n "$RT_PORT" ] && is_proxybro_port "$RT_PORT"; then
  open "http://localhost:$RT_PORT/"
  exit 0
fi

OFFSET=0
while [ "$OFFSET" -lt 20 ]; do
  CAND=$((PORT + OFFSET))
  if is_proxybro_port "$CAND"; then
    open "http://localhost:$CAND/"
    exit 0
  fi
  OFFSET=$((OFFSET + 1))
done

# 2. Start proxybro daemon cleanly in the background (auto-increments if PORT is busy)
rm -f "$RUNTIME_JSON"
nohup "$RES_DIR/bin/proxybro" start --port "$PORT" --no-open >>"$LOG_DIR/proxybro.log" 2>&1 &
SERVER_PID=$!
echo "$SERVER_PID" > "$DATA_DIR/proxybro.pid"

i=0
while [ "$i" -lt 40 ]; do
  ACTIVE_PORT="$(read_runtime_port || true)"
  if [ -n "$ACTIVE_PORT" ] && is_proxybro_port "$ACTIVE_PORT"; then
    open "http://localhost:$ACTIVE_PORT/"
    exit 0
  fi
  if is_proxybro_port "$PORT"; then
    open "http://localhost:$PORT/"
    exit 0
  fi
  sleep 0.25
  i=$((i + 1))
done

open "http://localhost:$PORT/"
exit 0
`;
writeFileSync(join(MACOS_DIR, 'proxybro-launcher'), launcherScript, { mode: 0o755 });

// 5. Generate crisp native AppIcon.icns from proxybro brand vector
function buildAppIcon() {
  const iconsetDir = join(OUT_DIR, 'AppIcon.iconset');
  rmSync(iconsetDir, { recursive: true, force: true });
  mkdirSync(iconsetDir, { recursive: true });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1d4ed8"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="208" fill="url(#bg)"/>
  <rect x="116" y="116" width="792" height="792" rx="164" fill="none" stroke="#60a5fa" stroke-opacity="0.35" stroke-width="18"/>
  <path d="M276 384H684L568 268M748 640H340L456 756" fill="none" stroke="#f8fafc" stroke-width="72" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
  const svgPath = join(OUT_DIR, 'app-icon.svg');
  const basePng = join(OUT_DIR, 'app-icon-1024.png');
  writeFileSync(svgPath, svg);

  let rendered = false;
  try {
    execFileSync('qlmanage', ['-t', '-s', '1024', '-o', OUT_DIR, svgPath], { stdio: 'ignore' });
    const qlOut = join(OUT_DIR, 'app-icon.svg.png');
    if (existsSync(qlOut)) {
      copyFileSync(qlOut, basePng);
      rmSync(qlOut, { force: true });
      rendered = true;
    }
  } catch {
    // fallback below
  }

  if (!rendered) {
    try {
      execFileSync('sips', ['-s', 'format', 'png', '-z', '1024', '1024', svgPath, '--out', basePng], {
        stdio: 'ignore'
      });
      rendered = existsSync(basePng);
    } catch {
      // ignore
    }
  }

  if (rendered && existsSync(basePng)) {
    const sizes = [
      ['icon_16x16.png', 16],
      ['icon_16x16@2x.png', 32],
      ['icon_32x32.png', 32],
      ['icon_32x32@2x.png', 64],
      ['icon_128x128.png', 128],
      ['icon_128x128@2x.png', 256],
      ['icon_256x256.png', 256],
      ['icon_256x256@2x.png', 512],
      ['icon_512x512.png', 512],
      ['icon_512x512@2x.png', 1024]
    ];
    for (const [filename, px] of sizes) {
      execFileSync('sips', ['-z', String(px), String(px), basePng, '--out', join(iconsetDir, filename)], {
        stdio: 'ignore'
      });
    }
    execFileSync('iconutil', ['-c', 'icns', iconsetDir, '-o', join(RESOURCES_DIR, 'AppIcon.icns')], {
      stdio: 'ignore'
    });
  }

  rmSync(iconsetDir, { recursive: true, force: true });
  rmSync(svgPath, { force: true });
  rmSync(basePng, { force: true });
}

if (process.platform === 'darwin') {
  buildAppIcon();
}

// 6. Write Info.plist
const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>proxybro</string>
  <key>CFBundleDisplayName</key>
  <string>proxybro</string>
  <key>CFBundleIdentifier</key>
  <string>io.github.yongjhih.proxybro</string>
  <key>CFBundleVersion</key>
  <string>${version}</string>
  <key>CFBundleShortVersionString</key>
  <string>${version}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>proxybro-launcher</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
writeFileSync(join(CONTENTS_DIR, 'Info.plist'), infoPlist);

// 7. Code-sign bundle on macOS: uses Apple Developer ID when APPLE_CODESIGN_IDENTITY is set,
// otherwise falls back to ad-hoc `-` signing so the bundle remains coherent locally.
const appleIdentity = process.env.APPLE_CODESIGN_IDENTITY || '';
if (process.platform === 'darwin') {
  try {
    if (appleIdentity) {
      console.log(`Signing proxybro.app with Apple Developer ID: ${appleIdentity}`);
      if (bundleNode && existsSync(join(BIN_DIR, 'node'))) {
        execFileSync(
          'codesign',
          ['--force', '--options', 'runtime', '--timestamp', '--sign', appleIdentity, join(BIN_DIR, 'node')],
          { stdio: 'inherit' }
        );
      }
      execFileSync(
        'codesign',
        ['--force', '--deep', '--options', 'runtime', '--timestamp', '--sign', appleIdentity, APP_DIR],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', APP_DIR], { stdio: 'ignore' });
    }
  } catch (err) {
    if (appleIdentity) throw err;
  }
}

// 8. Add Applications drag-drop symlink + Quick Start README inside DMG stage
symlinkSync('/Applications', join(STAGE_DIR, 'Applications'));
writeFileSync(
  join(STAGE_DIR, 'README.txt'),
  [
    `proxybro v${version} for macOS (${arch})`,
    '========================================',
    '',
    '1. Drag proxybro.app into Applications.',
    '2. Double-click proxybro.app to start the local proxy (127.0.0.1:8888)',
    '   and automatically open http://localhost:8888/ in your browser.',
    '3. Download Root CA directly from http://localhost:8888/ca',
    '4. Optional CLI usage:',
    '   export PATH="/Applications/proxybro.app/Contents/Resources/bin:$PATH"',
    '   proxybro status',
    '   proxybro recipe failures',
    '',
    'Logs: ~/Library/Logs/proxybro.log',
    'Data: ~/.proxybro',
    'Docs: https://yongjhih.github.io/proxybro/'
  ].join('\n') + '\n'
);

// 9. Package compressed UDZO DMG image
const dmgName = `proxybro-v${version}-macos-${arch}.dmg`;
const dmgPath = join(OUT_DIR, dmgName);
rmSync(dmgPath, { force: true });

execFileSync(
  'hdiutil',
  ['create', '-volname', `proxybro v${version}`, '-srcfolder', STAGE_DIR, '-ov', '-format', 'UDZO', dmgPath],
  { stdio: 'inherit' }
);

// 9b. Optional Apple Developer ID DMG signing + Notarization + Stapling (Gatekeeper verified)
if (process.platform === 'darwin' && appleIdentity) {
  execFileSync('codesign', ['--force', '--timestamp', '--sign', appleIdentity, dmgPath], { stdio: 'inherit' });
  const notaryProfile = process.env.APPLE_NOTARY_PROFILE || '';
  const appleId = process.env.APPLE_ID || '';
  const appleTeamId = process.env.APPLE_TEAM_ID || '';
  const appleAppPassword = process.env.APPLE_APP_PASSWORD || '';
  if (notaryProfile) {
    console.log(`Submitting ${dmgName} for Apple Notarization (profile: ${notaryProfile})...`);
    execFileSync('xcrun', ['notarytool', 'submit', dmgPath, '--keychain-profile', notaryProfile, '--wait'], {
      stdio: 'inherit'
    });
    execFileSync('xcrun', ['stapler', 'staple', dmgPath], { stdio: 'inherit' });
  } else if (appleId && appleTeamId && appleAppPassword) {
    console.log(`Submitting ${dmgName} for Apple Notarization (Apple ID)...`);
    execFileSync(
      'xcrun',
      [
        'notarytool',
        'submit',
        dmgPath,
        '--apple-id',
        appleId,
        '--team-id',
        appleTeamId,
        '--password',
        appleAppPassword,
        '--wait'
      ],
      { stdio: 'inherit' }
    );
    execFileSync('xcrun', ['stapler', 'staple', dmgPath], { stdio: 'inherit' });
  }
}

const sha256Path = join(OUT_DIR, `${dmgName}.sha256`);
const sha256 = createHash('sha256').update(readFileSync(dmgPath)).digest('hex');
writeFileSync(sha256Path, `${sha256}  ${dmgName}\n`);

// 10. Optional detached cryptographic signature on the `.sha256` manifest (SSH `.sig` and/or GPG `.asc`)
// Signing the tiny `.sha256` checksum file proves both signer identity and full DMG integrity in milliseconds
// without streaming 20+ MB through hardware signing agents (Secure Enclave / YubiKey / 1Password).
const shouldSign = !process.argv.includes('--no-sign') && process.env.SIGN_DMG !== '0' && process.env.CI !== 'true';
let sshSigPath = null;
let gpgSigPath = null;

function gitConfigGet(key) {
  try {
    return execFileSync('git', ['config', '--get', key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

if (shouldSign) {
  const gitFormat = gitConfigGet('gpg.format');
  const gitKey = gitConfigGet('user.signingkey');
  const sshSignProgram = process.env.PROXYBRO_SSH_SIGN_PROGRAM || gitConfigGet('gpg.ssh.program') || 'ssh-keygen';
  const gpgProgram = process.env.PROXYBRO_GPG_PROGRAM || gitConfigGet('gpg.program') || 'gpg';
  const sshKey = process.env.PROXYBRO_SSH_SIGNING_KEY || (gitFormat === 'ssh' ? gitKey : '');
  const gpgKey = process.env.PROXYBRO_GPG_KEY || (gitFormat !== 'ssh' && gitKey ? gitKey : '');

  if (sshKey && existsSync(sshKey)) {
    try {
      const candidateSig = `${sha256Path}.sig`;
      rmSync(candidateSig, { force: true });
      execFileSync(sshSignProgram, ['-Y', 'sign', '-f', sshKey, '-n', 'file', sha256Path], {
        stdio: ['ignore', 'inherit', 'inherit']
      });
      if (existsSync(candidateSig)) {
        sshSigPath = candidateSig;
      }
    } catch (err) {
      console.warn(`Warning: SSH signing skipped (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  if (gpgKey) {
    try {
      const candidateAsc = `${sha256Path}.asc`;
      rmSync(candidateAsc, { force: true });
      execFileSync(
        gpgProgram,
        ['--batch', '--yes', '--armor', '--detach-sign', '--local-user', gpgKey, '-o', candidateAsc, sha256Path],
        { stdio: ['ignore', 'inherit', 'inherit'] }
      );
      if (existsSync(candidateAsc)) {
        gpgSigPath = candidateAsc;
      }
    } catch (err) {
      console.warn(`Warning: GPG signing skipped (${err instanceof Error ? err.message : String(err)})`);
    }
  }
}

console.log(`\nBuilt macOS DMG successfully:`);
console.log(`  DMG:    ${dmgPath}`);
console.log(`  SHA256: ${sha256}`);
if (sshSigPath) {
  console.log(`  SSHSIG: ${sshSigPath}`);
  console.log(
    `  Verify: ssh-keygen -Y verify -f ALLOWED_SIGNERS -I yongjhih -n file -s ${dmgName}.sha256.sig < ${dmgName}.sha256 && shasum -a 256 -c ${dmgName}.sha256`
  );
}
if (gpgSigPath) {
  console.log(`  GPGSIG: ${gpgSigPath}`);
  console.log(`  Verify: gpg --verify ${dmgName}.sha256.asc ${dmgName}.sha256 && shasum -a 256 -c ${dmgName}.sha256`);
}
