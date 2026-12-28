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

test('网页的内容安全策略默认全部禁止，且不放行任何网络地址', () => {
  const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(readText('web/index.html'))?.[1];
  assert.match(policy ?? '', /^default-src 'none';/);
  assert.doesNotMatch(policy ?? '', /https?:|wss?:|\*|connect-src|'unsafe-eval'/);
});
