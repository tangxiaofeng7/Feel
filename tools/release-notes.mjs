/** 要发布的文件，以及发布说明：README 的“下载安装”，加上更新日志里这个版本的部分。 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { root, version } from './common.mjs';

/**
 * 要发布的文件和生成它们的脚本。文件名不带版本号，README 里的链接才能始终指向最新版。
 * @type {readonly { name: string, script: string, args: readonly string[] }[]}
 */
export const PACKAGES = [
  { name: 'Feel.apk', script: 'android.mjs', args: ['--release', '--lint'] },
  { name: 'Feel-unsigned.ipa', script: 'ios.mjs', args: [] },
  { name: 'Feel.html', script: 'standalone.mjs', args: [] },
];

/**
 * Markdown 文件里一个二级标题下面的内容。
 * @param {string} file
 * @param {string} title
 */
async function section(file, title) {
  const sections = (await readFile(join(root, file), 'utf8')).split(/^## /m);
  const found = sections.find((text) => text.startsWith(`${title}\n`));
  if (!found) throw new Error(`${file} 里没有“${title}”`);
  return found.slice(title.length).trim();
}

export async function releaseNotes() {
  // 每个版本的页面链接到自己的文件，而不是最新版的。
  const install = (await section('README.md', '下载安装'))
    .replaceAll('/releases/latest/download/', `/releases/download/v${version}/`);
  const changes = await section('CHANGELOG.md', `[${version}]`);
  return `## 下载安装\n\n${install}\n\n## 更新内容\n\n${changes}\n`;
}
