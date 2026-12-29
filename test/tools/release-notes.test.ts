import assert from 'node:assert/strict';
import { test } from 'node:test';
import { version } from '../../tools/common.mjs';
import { PACKAGES, releaseNotes } from '../../tools/release-notes.mjs';
import { readText } from '../project/support.ts';

const SITE = 'https://github.com/tangxiaofeng7/Feel/releases';

test('README 链接到最新版的每个文件，发布说明链接到这个版本的', async () => {
  const readme = readText('README.md');
  const notes = await releaseNotes();
  for (const { name } of PACKAGES) {
    assert.ok(readme.includes(`[${name}](${SITE}/latest/download/${name})`), `README 里不能下载 ${name}`);
    assert.ok(notes.includes(`[${name}](${SITE}/download/v${version}/${name})`), `发布说明里不能下载 ${name}`);
  }
});

test('发布说明写的是这个版本的改动', async () => {
  const [, changes] = (await releaseNotes()).split('\n## 更新内容\n');
  const sections = readText('CHANGELOG.md').split('\n## ').filter((section) => section.includes(changes!.trim()));
  assert.deepEqual(sections.map((section) => section.split('\n')[0]), [`[${version}]`]);
});

test('发布说明里的链接都是完整的网址', async () => {
  // 发布页面不在仓库目录里，相对地址打不开。
  const links = [...(await releaseNotes()).matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]!);
  assert.ok(links.length > 0);
  assert.deepEqual(links.filter((link) => !link.startsWith('https://')), []);
});
