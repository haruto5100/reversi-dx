/**
 * dist/ を itch.io アップロード用の zip にまとめる（index.html が zip のルートに来る形）。
 *   npm run package   →  release/reversi-dx-<version>.zip
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html がありません。先に npm run build を実行してください。');
  process.exit(1);
}
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const outDir = join(root, 'release');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `${name}-${version}.zip`);
rmSync(out, { force: true });

const entries = readdirSync(dist);
if (process.platform === 'linux') {
  execFileSync('zip', ['-r', '-q', out, ...entries], { cwd: dist, stdio: 'inherit' });
} else {
  // Windows 10+ / macOS 標準の bsdtar は -a で拡張子から zip 形式を選ぶ。
  // Windows では Git Bash 等の GNU tar が PATH で先に見つかることがあるため System32 の tar.exe を明示する。
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\Windows', 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-a', '-c', '-f', out, ...entries], { cwd: dist, stdio: 'inherit' });
}
console.log(`created ${out} (${(statSync(out).size / 1024).toFixed(1)} KB)`);
