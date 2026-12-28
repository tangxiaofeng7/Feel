/**
 * 在 Windows、Linux 或 macOS 上编译未签名的 iPhone 安装包 build/Feel-unsigned.ipa。
 * 需要：clang（安卓 NDK 自带）、ld64.lld（Rust 自带）和 iPhoneOS SDK，见 README。
 */
import { globSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { androidSDK, buildNumber, buildPages, firstExisting, isWindows, output, root, run, version, zipEntries } from './common.mjs';
import { makeZip } from './zip.mjs';

const MIN_IOS = '15.5';
const FRAMEWORKS = ['CoreGraphics', 'Foundation', 'UIKit', 'WebKit'];

const source = join(root, 'native/ios');
const work = join(output, 'ios');
const { clang, linker } = findTools();
const { sdk, sdkVersion } = findSDK();

buildPages();
await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });

console.log('编译 Objective-C…');
// 新版 SDK 把 WebKit 放在 Cryptexes 目录下。
const extraFrameworks = firstExisting([join(sdk, 'System/Cryptexes/OS/System/Library/Frameworks')]);
const objects = globSync('*.m', { cwd: source }).sort().map((name) => {
  const object = join(work, `${name}.o`);
  run(clang, [
    '-target', `arm64-apple-ios${MIN_IOS}`, '-isysroot', sdk,
    ...(extraFrameworks ? ['-iframework', extraFrameworks] : []),
    '-fobjc-arc', '-fblocks', '-Oz', '-Wall', '-Wextra', '-Wno-unused-parameter', '-Werror',
    '-c', join(source, name), '-o', object,
  ]);
  return object;
});

const program = join(work, 'Feel');
run(linker, [
  '-arch', 'arm64', '-platform_version', 'ios', MIN_IOS, sdkVersion, '-syslibroot', sdk,
  ...(extraFrameworks ? ['-F', extraFrameworks] : []),
  // 预留空间，方便安装工具写入签名。
  '-headerpad', '0x400', '-dead_strip', '-x', '-no_adhoc_codesign',
  ...objects, ...FRAMEWORKS.flatMap((name) => ['-framework', name]), '-lobjc', '-lSystem', '-o', program,
]);

console.log('打包…');
const app = 'Payload/Feel.app/';
const info = (await readFile(join(source, 'Info.plist'), 'utf8'))
  .replace('@VERSION@', version).replace('@BUILD@', String(buildNumber));
const ipa = join(output, 'Feel-unsigned.ipa');
await writeFile(ipa, makeZip([
  { name: `${app}Feel`, data: await readFile(program), isExecutable: true },
  { name: `${app}Info.plist`, data: Buffer.from(info) },
  { name: `${app}PkgInfo`, data: Buffer.from('APPL????') },
  ...await zipEntries(join(source, 'icons'), app),
  ...await zipEntries(join(root, 'dist'), `${app}web/`),
]));
console.log(`完成：${ipa}`);

function findTools() {
  const exe = isWindows ? '.exe' : '';
  const clang = process.env.CLANG
    ?? (isWindows ? newestMatch(`${androidSDK()}/ndk/*/toolchains/llvm/prebuilt/windows-x86_64/bin/clang.exe`) : 'clang');
  const linker = process.env.LD64 ?? newestMatch(
    `${process.env.RUSTUP_HOME ?? join(homedir(), '.rustup')}/toolchains/*/lib/rustlib/*/bin/gcc-ld/ld64.lld${exe}`,
    '/usr/lib/llvm-*/bin/ld64.lld',
  );
  if (!clang) throw new Error('找不到 clang。请在 Android Studio 的 SDK Manager 中安装 NDK，或设置环境变量 CLANG。');
  if (!linker) throw new Error('找不到 ld64.lld。请安装 Rust（rustup），或设置环境变量 LD64。');
  return { clang, linker };
}

function findSDK() {
  const sdk = firstExisting([
    process.env.IPHONEOS_SDK,
    join(root, '.sdk/iPhoneOS16.5.sdk'),
    join(tmpdir(), 'oneclip-ios-tools/iPhoneOS16.5.sdk'),
  ]);
  const sdkVersion = sdk && /^iPhoneOS(\d+\.\d+)\.sdk$/.exec(basename(sdk))?.[1];
  if (!sdkVersion) throw new Error('找不到 iPhoneOS SDK。请按 README 下载，解压为 .sdk/iPhoneOS16.5.sdk。');
  return { sdk, sdkVersion };
}

function newestMatch(...patterns) {
  return patterns.flatMap((pattern) => globSync(pattern.replaceAll('\\', '/')))
    .sort((left, right) => left.localeCompare(right, 'en', { numeric: true })).at(-1) ?? null;
}
