import assert from 'node:assert/strict';
import { basename, dirname } from 'node:path/posix';
import { test } from 'node:test';
import { filesWith, readText } from './support.ts';

// 网页里的文案由类型检查保证中英文齐全。这里检查手机系统显示的文案，它们写在各平台的资源文件里。

type Texts = ReadonlyMap<string, string>;
const CHINESE = /\p{Script=Han}/u;

const texts = (name: string, pattern: RegExp): Texts =>
  new Map([...readText(name).matchAll(pattern)].map((match) => [match[1]!, match[2]!]));
const plist = (name: string) => texts(name, /<key>([^<]+)<\/key>\s*<string>([^<]*)<\/string>/g);
const android = (folder: string) => texts(`native/android/res/${folder}/strings.xml`, /<string name="(\w+)"[^>]*>([^<]*)<\/string>/g);
const harmony = (folder: string) => {
  const name = `native/harmony/entry/src/main/resources/${folder}/element/string.json`;
  const { string } = JSON.parse(readText(name)) as { string: { name: string; value: string }[] };
  return new Map(string.map((entry) => [entry.name, entry.value]));
};

/** 同样的条目，各用各的语言。 */
function assertTranslated(english: Texts, chinese: Texts): void {
  assert.ok(english.size > 0);
  assert.deepEqual([...chinese.keys()].sort(), [...english.keys()].sort(), '中文和英文的条目不一致');
  for (const [name, text] of english) assert.doesNotMatch(text, CHINESE, `${name} 应为英文`);
  for (const [name, text] of chinese) assert.match(text, CHINESE, `${name} 应为中文`);
}

test('苹果：权限说明有中文和英文，不支持的语言显示英文', () => {
  const info = plist('native/ios/Info.plist');
  assert.equal(info.get('CFBundleDevelopmentRegion'), 'en');
  const english = new Map([...info].filter(([key]) => key.endsWith('UsageDescription')));
  const translations = filesWith('/InfoPlist.strings');
  for (const name of translations) {
    assert.equal(dirname(dirname(name)), 'native/ios/resources', `${name} 放错了位置，系统找不到`);
    assertTranslated(english, plist(name));
  }
  const listed = /<key>CFBundleLocalizations<\/key>\s*<array>([^]*?)<\/array>/.exec(readText('native/ios/Info.plist'))?.[1] ?? '';
  assert.deepEqual([...listed.matchAll(/<string>([^<]+)<\/string>/g)].map((match) => match[1]!).sort(),
    ['en', ...translations.map((name) => basename(dirname(name), '.lproj'))].sort());
});

test('安卓：提示有中文和英文', () => {
  const english = new Map(android('values'));
  assert.equal(english.get('app_name'), 'Feel');
  english.delete('app_name');
  assertTranslated(english, android('values-zh'));
});

test('鸿蒙：说明有中文和英文', () => {
  assertTranslated(harmony('en_US'), harmony('base'));
});
