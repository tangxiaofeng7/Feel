import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from '../../src/i18n/en.ts';
import { t } from '../../src/i18n/index.ts';
import { categoryTitle } from '../../src/i18n/titles.ts';
import { zh } from '../../src/i18n/zh.ts';

type Entry = readonly [path: string, message: unknown];

const entries = (messages: object, prefix = ''): Entry[] =>
  Object.entries(messages).flatMap(([key, value]): Entry[] => {
    const path = prefix + key;
    return typeof value === 'object' && value !== null ? entries(value, `${path}.`) : [[path, value]];
  });
/** 带参数的文案用这些参数得到的结果。 */
const textOf = (message: unknown, ...values: readonly unknown[]): string =>
  typeof message === 'function' ? String(message(...values)) : String(message);

test('每条文案都有内容', () => {
  for (const [path, message] of [...entries(zh), ...entries(en)]) assert.ok(textOf(message, 7, 8, 9).trim(), path);
});

test('英文文案里没有漏翻的中文', () => {
  for (const [path, message] of entries(en)) assert.doesNotMatch(textOf(message, 7, 8, 9), /\p{Script=Han}/u, path);
});

test('两种语言都用到了全部参数', () => {
  const english = new Map(entries(en));
  for (const [path, message] of entries(zh)) {
    if (typeof message !== 'function') continue;
    const values = [701, 802, 903].slice(0, message.length);
    for (const value of values) {
      assert.ok(textOf(message, ...values).includes(String(value)), `中文 ${path}`);
      assert.ok(textOf(english.get(path), ...values).includes(String(value)), `英文 ${path}`);
    }
  }
});

test('备份里的分类代号不认识时显示为未分类，包括对象自带的名称', () => {
  for (const presetKey of ['unknown', 'constructor', 'toString', '__proto__']) {
    const category = { id: 'x', name: '', symbol: 'tag', colorHex: '000000', sortOrder: 0, presetKey };
    assert.equal(categoryTitle(category), t.category.none, presetKey);
  }
});

test('英文里数量为 1 时用单数', () => {
  for (const [path, message] of entries(en)) assert.doesNotMatch(textOf(message, 1, 1, 1), /\b1 [a-z]+s\b/, path);
  assert.deepEqual([en.cost.days(0), en.cost.days(1), en.cost.days(2)], ['0 days', '1 day', '2 days']);
});
