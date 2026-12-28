import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HostOperation } from '../../src/platform/host.ts';
import { readText } from './support.ts';

type ParametersOf<Name> = Exclude<keyof Extract<HostOperation, { op: Name }>, 'op'>;

/** 与 host.ts 的类型绑定：那里增删操作或参数后，这里必须跟着改，否则类型检查不通过。 */
const OPERATIONS = {
  read: { name: true },
  write: { name: true, text: true },
  list: {},
  remove: { names: true },
  export: { name: true, mime: true, text: true },
  appearance: { isDark: true },
} as const satisfies { readonly [Name in HostOperation['op']]: Readonly<Record<ParametersOf<Name>, true>> };

const expected = Object.entries(OPERATIONS).map(([name, parameters]) => [name, Object.keys(parameters).sort()] as const);
const sorted = (operations: Iterable<readonly [string, readonly string[]]>) =>
  Object.fromEntries([...operations].map(([name, parameters]) => [name, [...new Set(parameters)].sort()]));
const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((match) => match[1]!);

/** 把处理操作的代码按 marker 切成一段一段，得到每个操作名和它的处理代码。 */
function sections(source: string, marker: RegExp): [name: string, code: string][] {
  const starts = [...source.matchAll(marker)];
  return starts.map((start, index) => [start[1]!, source.slice(start.index, starts[index + 1]?.index)]);
}

test('文档里的协议表与代码一致', () => {
  const chapter = readText('docs/ARCHITECTURE.md').split(/^#+ /m).find((text) => text.startsWith('通信协议'));
  const rows = [...(chapter ?? '').matchAll(/^\| `(\w+)` \|([^|]*)\|/gm)];
  assert.deepEqual(sorted(rows.map((row) => [row[1]!, all(row[2]!, /`(\w+)`/g)])), sorted(expected));
});

test('安卓外壳支持全部操作和参数', () => {
  const found = sections(readText('native/android/java/cn/txf7/feel/HostBridge.java'), /case "(\w+)":/g)
    .map(([name, code]) => [name, all(code, /request\.get\w+\("(\w+)"\)/g)] as const);
  assert.deepEqual(sorted(found), sorted(expected));
});

test('苹果外壳支持全部操作和参数', () => {
  // 分享面板按文件扩展名识别类型，不使用 mime。
  const used = expected.map(([name, parameters]) => [name, parameters.filter((parameter) => parameter !== 'mime')] as const);
  const found = sections(readText('native/ios/PageController.m'), /\[operation isEqual:@"(\w+)"\]/g)
    .map(([name, code]) => [name, all(code.split('\n}')[0]!, /request\[@"(\w+)"\]/g)] as const);
  assert.deepEqual(sorted(found), sorted(used));
});

test('鸿蒙外壳支持全部操作和参数', () => {
  const source = readText('native/harmony/entry/src/main/ets/host/HostBridge.ets');
  assert.deepEqual(sections(source, /case '(\w+)':/g).map(([name]) => name).sort(), expected.map(([name]) => name).sort());
  // 参数集中声明在 HostRequest 里。保存面板按文件名识别类型，不使用 mime。
  const declared = all(/interface HostRequest \{([^}]*)\}/.exec(source)?.[1] ?? '', /(\w+)\??:/g);
  const needed = expected.flatMap(([, parameters]) => parameters).filter((parameter) => parameter !== 'mime');
  assert.deepEqual(new Set(declared), new Set(['id', 'op', ...needed]));
});
