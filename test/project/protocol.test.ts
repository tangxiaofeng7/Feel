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
  prepare: { text: true, isFirst: true },
  export: { name: true, mime: true },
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
  // 常用的参数先取到同名变量里：const name = request.name ?? ''。
  const variables = all(source, /const (\w+) = request\.\1\b/g);
  const found = sections(source, /case '(\w+)':/g).map(([name, section]) => {
    const code = section.split('default:')[0]!.replace(/'[^']*'/g, '');
    const used = variables.filter((variable) => new RegExp(`\\b${variable}\\b`).test(code));
    return [name, [...all(code, /request\.(\w+)/g), ...used]] as const;
  });
  // 保存面板按文件名识别类型，不使用 mime。
  const needed = expected.map(([name, parameters]) => [name, parameters.filter((parameter) => parameter !== 'mime')] as const);
  assert.deepEqual(sorted(found), sorted(needed));
});

test('三个外壳和测试里的模拟外壳使用相同的文件名规则', () => {
  const rule = '[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}';
  for (const name of [
    'native/android/java/cn/txf7/feel/LibraryFiles.java', 'native/ios/LibraryFiles.m',
    'native/harmony/entry/src/main/ets/host/LibraryFiles.ets', 'test/browser/support/shell.ts',
  ]) assert.ok(readText(name).includes(rule), name);
});

test('安卓只把 App 自己复制好的文件交给网页', () => {
  // 网页组件会把不提供大小的文件当作不存在，网盘里的文件往往就是这样，所以不能直接交出来源地址。
  const activity = readText('native/android/java/cn/txf7/feel/MainActivity.java');
  assert.deepEqual(all(activity, /pickedFiles\.begin\((.+)\);/g), [
    'file -> callback.onReceiveValue(file == null ? null : new Uri[] {Uri.fromFile(file)})',
  ]);
  assert.equal(activity.split('onReceiveValue').length, 2, '只能有一处把文件交给网页');
});
