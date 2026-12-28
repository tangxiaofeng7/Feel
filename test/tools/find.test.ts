import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { buildNumberOf, findLd64, findVersion } from '../../tools/common.mjs';

const exe = process.platform === 'win32' ? '.exe' : '';
let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'feel-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const touch = (...path: string[]): string => {
  const file = join(folder, ...path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  return file;
};
const linkerIn = (...toolchain: string[]) =>
  touch(...toolchain, 'lib/rustlib/x86_64-pc-windows-msvc/bin/gcc-ld', `ld64.lld${exe}`);

test('构建号随版本递增', () => {
  assert.deepEqual(['0.2.0', '0.2.1', '0.10.0', '1.2.3'].map(buildNumberOf), [200, 201, 1000, 10203]);
});

test('Android SDK：优先选指定的大版本，没有时选最新的正式版，不选预览版和扩展版', () => {
  // GitHub 的机器上就同时装有这些平台。
  const find = (names: readonly string[]) => {
    const directory = mkdtempSync(join(folder, 'sdk-'));
    for (const name of names) mkdirSync(join(directory, name));
    return findVersion(directory, 36)?.slice(directory.length + 1);
  };
  assert.equal(find(['android-9', 'android-36', 'android-36-ext19', 'android-37.2', 'android-38.0-beta1']), 'android-36');
  assert.equal(find(['android-34', 'android-35', 'android-37.0', 'android-37.2', 'android-38.0-beta1']), 'android-37.2');
  assert.equal(find(['9.0.0', '35.0.0', '36.0.0', '36.1.0', '37.0.0', '38.0.0-rc1']), '36.1.0');
  assert.equal(find(['android-38.0-beta1']), undefined);
  assert.equal(findVersion(join(folder, '不存在'), 36), null);
});

test('ld64.lld：任何方式安装的 Rust 都能找到', () => {
  const linker = linkerIn('scoop/apps/rust/1.92.0');
  const found = findLd64({ sysroot: join(folder, 'scoop/apps/rust/1.92.0'), rustupHome: join(folder, 'none') });
  assert.equal(found && normalize(found), linker);
});

test('ld64.lld：rustc 不在 PATH 里时，到 rustup 的目录中找版本最新的一份，最后才用系统的 LLVM', () => {
  // 按文字排序时 zzz 在最后，混在一起挑选就会选中它。
  const llvm = touch('zzz/llvm-21/bin/ld64.lld');
  const options = { sysroot: null, rustupHome: join(folder, '.rustup'), system: join(folder, 'zzz/llvm-*/bin/ld64.lld') };
  const find = () => normalize(findLd64(options) ?? '');
  assert.equal(find(), llvm);
  linkerIn('.rustup/toolchains/1.9.0-x86_64');
  const newest = linkerIn('.rustup/toolchains/1.92.0-x86_64');
  assert.equal(find(), newest);
});
