import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const output = join(root, 'build');
export const isWindows = process.platform === 'win32';
export const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

/** 由版本号得出递增的构建号：1.2.3 → 10203。 */
export const buildNumber = version.split('.').reduce((total, part) => total * 100 + Number(part), 0);

export function run(program, args) {
  const { status, error } = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (error) throw error;
  if (status !== 0) throw new Error(`${program} 失败，退出码 ${status}`);
}

/** 重新打包网页，安装包里始终是当前源码。 */
export function buildPages() {
  run(process.execPath, [join(root, 'tools/build.mjs')]);
}

export async function filesUnder(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name)).sort();
}

/** 读取目录中的文件，用于写入 ZIP。 */
export async function zipEntries(directory, prefix = '') {
  const files = await filesUnder(directory);
  return Promise.all(files.map(async (file) => ({
    name: prefix + relative(directory, file).split(sep).join('/'),
    data: await readFile(file),
  })));
}

/** 目录下版本号最大的子目录。 */
export function newestIn(directory) {
  if (!existsSync(directory)) return null;
  const names = readdirSync(directory)
    .sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
  const newest = names.at(-1);
  return newest === undefined ? null : join(directory, newest);
}

export function firstExisting(paths) {
  return paths.find((path) => path && existsSync(path)) ?? null;
}

export function androidSDK() {
  const sdk = firstExisting([
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    isWindows && join(process.env.LOCALAPPDATA ?? '', 'Android/Sdk'),
    join(homedir(), 'Library/Android/sdk'),
    join(homedir(), 'Android/Sdk'),
  ]);
  if (!sdk) throw new Error('找不到 Android SDK。请安装 Android Studio，或设置环境变量 ANDROID_HOME。');
  return sdk;
}
