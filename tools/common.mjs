import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readdirSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const output = join(root, 'build');
export const isWindows = process.platform === 'win32';
/** 可执行文件的扩展名。 */
export const exe = isWindows ? '.exe' : '';

/** @type {{ version: string }} */
export const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

/**
 * 由版本号得出递增的构建号：1.2.3 → 10203。
 * @param {string} name
 */
export const buildNumberOf = (name) => name.split('.').reduce((total, part) => total * 100 + Number(part), 0);
export const buildNumber = buildNumberOf(version);

/**
 * isUTF8 表示程序固定输出 UTF-8，由 Node.js 转述。Windows 命令行的编码随系统语言变化，让程序直接输出，中文会变成乱码。
 * @param {string} program
 * @param {readonly string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, isUTF8?: boolean }} [options]
 */
export function run(program, args, { cwd = root, env = process.env, isUTF8 = false } = {}) {
  const { status, error, stdout, stderr } = spawnSync(program, args, { cwd, env, stdio: isUTF8 ? 'pipe' : 'inherit' });
  if (error) throw error;
  if (isUTF8) {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
  }
  if (status !== 0) throw new Error(`${program} 失败，退出码 ${status}`);
}

/** 重新打包网页，安装包里始终是当前源码。 */
export function buildPages() {
  run(process.execPath, [join(root, 'tools/build.mjs')]);
}

/** @param {string} directory */
export async function filesUnder(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name)).sort();
}

/**
 * 读取目录中的文件，用于写入 ZIP。
 * @param {string} directory
 */
export async function zipEntries(directory, prefix = '') {
  const files = await filesUnder(directory);
  return Promise.all(files.map(async (file) => ({
    name: prefix + relative(directory, file).split(sep).join('/'),
    data: await readFile(file),
  })));
}

/**
 * 在 Android SDK 的 platforms 或 build-tools 目录里选一个版本。
 * 优先选大版本与 preferred 相同的，没有时选最新的正式版。预览版和扩展版不参与，例如 android-38.0-beta1。
 * @param {string} directory
 * @param {number} preferred
 */
export function findVersion(directory, preferred) {
  if (!existsSync(directory)) return null;
  const releases = byVersion(readdirSync(directory).filter((name) => /^(android-)?\d+(\.\d+)*$/.test(name)));
  const chosen = releases.findLast((name) => Number.parseInt(name.replace('android-', ''), 10) === preferred) ?? releases.at(-1);
  return chosen === undefined ? null : join(directory, chosen);
}

/**
 * 匹配的路径中版本号最大的一个。
 * @param {...string} patterns
 */
export function newestMatch(...patterns) {
  return byVersion(patterns.flatMap((pattern) => globSync(pattern.replaceAll('\\', '/')))).at(-1) ?? null;
}

/** @param {readonly string[]} names */
function byVersion(names) {
  return [...names].sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
}

/** @param {readonly (string | false | null | undefined)[]} paths */
export function firstExisting(paths) {
  return paths.find((path) => path && existsSync(path)) || null;
}

export function androidSDK() {
  const sdk = firstExisting([
    process.env['ANDROID_HOME'],
    process.env['ANDROID_SDK_ROOT'],
    isWindows && join(process.env['LOCALAPPDATA'] ?? '', 'Android/Sdk'),
    join(homedir(), 'Library/Android/sdk'),
    join(homedir(), 'Android/Sdk'),
  ]);
  if (!sdk) throw new Error('找不到 Android SDK。请安装 Android Studio，或设置环境变量 ANDROID_HOME。');
  return sdk;
}

/** Rust 的安装目录。安装方式不同，目录也不同，所以直接问 rustc。 */
function rustSysroot() {
  const { status, stdout } = spawnSync('rustc', ['--print', 'sysroot'], { encoding: 'utf8' });
  return status === 0 ? stdout.trim() : null;
}

/** 苹果的链接器。优先用 Rust 自带的；rustc 不在 PATH 里时到 rustup 的默认目录中找，最后才用系统安装的 LLVM。 */
export function findLd64({
  sysroot = rustSysroot(), rustupHome = process.env['RUSTUP_HOME'] ?? join(homedir(), '.rustup'),
  system = '/usr/lib/llvm-*/bin/ld64.lld',
} = {}) {
  const linker = `lib/rustlib/*/bin/gcc-ld/ld64.lld${exe}`;
  return newestMatch(...(sysroot ? [`${sysroot}/${linker}`] : []))
    ?? newestMatch(`${rustupHome}/toolchains/*/${linker}`)
    ?? newestMatch(system);
}
