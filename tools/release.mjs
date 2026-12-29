/**
 * 编译要发布的文件，放进 build/release：安卓和 iPhone 安装包、网页版，以及发布说明。步骤见 CONTRIBUTING.md。
 * 只在本机运行：发布密钥和 iPhoneOS SDK 都不放进 CI。
 */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { output, root, run, version } from './common.mjs';
import { PACKAGES, releaseNotes } from './release-notes.mjs';

/** @param {readonly string[]} args */
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/** 当前的提交。安装包必须和标签里的源码一致，所以编译前后都要确认没有别的改动。 */
function committed() {
  const changed = git(['status', '--porcelain']);
  if (changed) throw new Error(`请先提交改动，否则安装包和标签里的源码对不上：\n${changed}`);
  return git(['rev-parse', 'HEAD']);
}

const commit = committed();
// 标签已经存在时，GitHub 会忽略 --target，页面上的源码仍是旧的。
if (git(['ls-remote', '--tags', 'origin', `refs/tags/v${version}`])) {
  throw new Error(`GitHub 上已经有标签 v${version}，请换一个版本号。`);
}

const folder = join(output, 'release');
await rm(folder, { recursive: true, force: true });
await mkdir(folder, { recursive: true });
await writeFile(join(folder, 'notes.md'), await releaseNotes());
for (const { name, script, args } of PACKAGES) {
  run(process.execPath, [join(root, 'tools', script), ...args]);
  await copyFile(join(output, name), join(folder, name));
}

if (committed() !== commit) throw new Error('编译期间有新的提交，请重新运行。');

const files = PACKAGES.map(({ name }) => `build/release/${name}`).join(' ');
console.log(`
完成：${folder}。确认 GitHub Actions 已在这个提交上全部通过，再运行：

gh release create v${version} --target ${commit} --title "Feel ${version}" --notes-file build/release/notes.md ${files}`);
