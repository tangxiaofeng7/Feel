import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readText } from './support.ts';

test('iOS 15 不认识的容器查询单位只写在 @supports 里', () => {
  // 含有 var() 的声明在读取时不会被判为无效，前面的备用声明也就不起作用，字号会变成继承来的大小。
  const css = readText('src/styles.css').replace(/\/\*[^]*?\*\//g, '');
  const unguarded = css.replace(/@supports \(width: 1cqw\) \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  assert.deepEqual(unguarded.match(/[^;{}]*\dcq(?:w|h|i|b|min|max)\b[^;{}]*/g), null);
});
