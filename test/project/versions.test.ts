import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNumber, version } from '../../tools/common.mjs';
import { readJson5, readText } from './support.ts';

test('版本号在 package.json、鸿蒙工程和更新日志中一致', () => {
  const { app } = readJson5('native/harmony/AppScope/app.json5') as { app: { versionName: string; versionCode: number } };
  assert.deepEqual([app.versionName, app.versionCode], [version, buildNumber], '运行 npm run harmony 可以更新 app.json5');
  assert.match(readText('CHANGELOG.md'), new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\]`, 'm'));
  const lock = JSON.parse(readText('package-lock.json')) as { version: string };
  assert.equal(lock.version, version, '运行 npm install 可以更新 package-lock.json');
});

test('三个外壳使用同一个应用标识', () => {
  const id = 'cn.txf7.feel';
  const { app } = readJson5('native/harmony/AppScope/app.json5') as { app: { bundleName: string } };
  assert.equal(app.bundleName, id);
  assert.ok(readText('native/android/AndroidManifest.xml').includes(`package="${id}"`));
  assert.ok(readText('native/ios/Info.plist').includes(`<key>CFBundleIdentifier</key><string>${id}</string>`));
});

test('外壳的背景色与网页一致，启动和旋转时不会闪烁', () => {
  const styles = readText('src/styles.css');
  const [dark, light] = [...styles.matchAll(/--background: #([0-9a-f]{6});/g)].map((match) => match[1]!);
  assert.ok(dark && light);
  const android = readText('native/android/res/values/styles.xml');
  assert.ok(android.includes(`<color name="background_dark">#${dark}</color>`));
  assert.ok(android.includes(`<color name="background_light">#${light}</color>`));
  const harmony = readText('native/harmony/entry/src/main/ets/pages/Index.ets').toLowerCase();
  assert.ok(harmony.includes(`dark_background = '#${dark}'`));
  assert.ok(harmony.includes(`light_background = '#${light}'`));
  const ios = readText('native/ios/PageController.m');
  for (const color of [dark, light]) {
    const [red, green, blue] = [color.slice(0, 2), color.slice(2, 4), color.slice(4)];
    assert.ok(ios.includes(`Red:0x${red} / 255.0 green:0x${green} / 255.0 blue:0x${blue} / 255.0`), color);
  }
});
