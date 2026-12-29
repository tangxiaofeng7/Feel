import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readText } from './support.ts';

const css = readText('src/styles.css').replace(/\/\*[^]*?\*\//g, '');

test('iOS 15 不认识的容器查询单位只写在 @supports 里', () => {
  // 含有 var() 的声明在读取时不会被判为无效，前面的备用声明也就不起作用，字号会变成继承来的大小。
  const unguarded = css.replace(/@supports \(width: 1cqw\) \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  assert.deepEqual(unguarded.match(/[^;{}]*\dcq(?:w|h|i|b|min|max)\b[^;{}]*/g), null);
});

test('文字大小只通过 rem 跟随系统字号', () => {
  // 浏览器测试把 1rem 放大一倍来模拟大字号，所以各平台都必须走这条路，也不能有固定像素的字号。
  // 安卓由外壳设置 1rem 的大小，见 PageSettingsTest。
  assert.deepEqual(css.match(/font(?:-size)?:[^;}]*\dpx/g), null);
  assert.match(css, /html \{ font: -apple-system-body; \}/);
});
