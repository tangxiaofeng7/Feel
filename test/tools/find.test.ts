import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { findLd64, newestIn } from '../../tools/common.mjs';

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

test('版本号最大的目录：按数字比较，而不是按文字', () => {
  for (const name of ['9.0.0', '35.0.0', '36.1.0', '4.4']) mkdirSync(join(folder, name));
  assert.equal(newestIn(folder), join(folder, '36.1.0'));
  assert.equal(newestIn(join(folder, '不存在')), null);
});

test('ld64.lld：任何方式安装的 Rust 都能找到', () => {
  const linker = linkerIn('scoop/apps/rust/1.92.0');
  const found = findLd64({ sysroot: join(folder, 'scoop/apps/rust/1.92.0'), rustupHome: join(folder, 'none') });
  assert.equal(found && normalize(found), linker);
});

test('ld64.lld：rustc 不在 PATH 里时，到 rustup 的目录中找版本最新的一份', () => {
  linkerIn('.rustup/toolchains/1.9.0-x86_64');
  const newest = linkerIn('.rustup/toolchains/1.92.0-x86_64');
  const found = findLd64({ sysroot: null, rustupHome: join(folder, '.rustup') });
  assert.equal(found && normalize(found), newest);
});
