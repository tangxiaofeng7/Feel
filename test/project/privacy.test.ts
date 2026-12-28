import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readJson5, readText } from './support.ts';

// README 承诺：不联网，不申请任何权限。

test('安卓不申请任何权限，并关闭系统云备份', () => {
  const manifest = readText('native/android/AndroidManifest.xml').replace(/<!--[^]*?-->/g, '');
  assert.doesNotMatch(manifest, /<uses-permission|android\.permission\./);
  assert.match(manifest, /android:allowBackup="false"/);
});

test('鸿蒙不申请任何权限', () => {
  const { module } = readJson5('native/harmony/entry/src/main/module.json5') as { module: Record<string, unknown> };
  assert.equal(module['requestPermissions'], undefined);
});

test('网页的内容安全策略只允许 App 自己的文件，不放行任何网络地址', () => {
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(readText('web/index.html'))?.[1];
  // 逐字比较。只检查有没有 https: 之类的字样，会漏掉直接写域名的情况。
  assert.equal(policy, "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: blob:; base-uri 'none'; form-action 'none'");
});
