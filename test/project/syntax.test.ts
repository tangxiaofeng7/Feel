import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filesWith, readJson5, readText, xmlProblem } from './support.ts';

// 这些文件由各平台的编译工具读取，写错时要到编译安装包、甚至安装到手机时才会发现。

test('能认出各种 XML 错误', () => {
  assert.equal(xmlProblem('<?xml version="1.0"?>\n<a b="1">\n<!-- 说明 - 正常 -->文字 &amp; <c/></a>\n'), null);
  const broken = {
    '<a>\n<!-- 不用 --debug 编译 --></a>': /^第 2 行格式不正确：<!-- 不用 --debug/,
    '<a><b></a></b>': /<\/a> 没有对应的开始标签/,
    '<a><b/>': /^<a> 没有结束/,
    '<a>A & B</a>': /格式不正确：& B/,
    '<a b=1/>': /格式不正确：<a b=1/,
  };
  for (const [text, message] of Object.entries(broken)) assert.match(xmlProblem(text) ?? '', message);
});

for (const name of filesWith('.xml', '.plist', '.strings')) {
  test(`XML 格式正确：${name}`, () => assert.equal(xmlProblem(readText(name)), null));
}

for (const name of filesWith('.json5')) {
  test(`JSON5 格式正确：${name}`, () => assert.equal(typeof readJson5(name), 'object'));
}

for (const name of filesWith('.json').filter((file) => file.startsWith('native/'))) {
  test(`JSON 格式正确：${name}`, () => assert.doesNotThrow(() => JSON.parse(readText(name))));
}
