import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readText } from './support.ts';

const { packages } = JSON.parse(readText('package-lock.json')) as {
  packages: Record<string, { resolved?: string; integrity?: string; license?: string; dev?: boolean }>;
};

test('依赖都从 npm 官方下载，并核对校验和', () => {
  // 本机的 npm 配置了镜像时，新装的依赖会把镜像地址写进锁文件，CI 和其他人就都要从那里下载。
  for (const [name, { resolved, integrity }] of Object.entries(packages)) {
    if (name === '') continue;
    assert.match(resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, `${name}：请把地址改回 registry.npmjs.org`);
    assert.match(integrity ?? '', /^sha512-/, name);
  }
});

test('安装包里只有 Preact 和 Lucide', () => {
  const shipped = Object.entries(packages).filter(([name, { dev }]) => name !== '' && !dev).map(([name]) => name);
  assert.deepEqual(shipped, ['node_modules/lucide-preact', 'node_modules/preact']);
});
