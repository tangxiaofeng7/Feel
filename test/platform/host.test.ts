import assert from 'node:assert/strict';
import { test } from 'node:test';

type Host = typeof import('../../src/platform/host.ts');
interface Sent {
  readonly id: number;
  readonly op: string;
}
let loaded = 0;

/** 每个测试重新加载模块。外壳收到的消息保存在 sent 里，由测试决定何时、怎样回复。 */
async function open(install: (postMessage: (text: string) => void) => object) {
  const sent: Sent[] = [];
  const window = install((text) => void sent.push(JSON.parse(text) as Sent)) as Window;
  Object.assign(globalThis, { window });
  loaded += 1;
  const host = await import(`../../src/platform/host.ts?${loaded}`) as Host;
  return { host, sent, reply: window.feelReply! };
}
const android = () => open((postMessage) => ({ feelHost: { postMessage } }));

test('按编号对应回复，不要求先后顺序', async () => {
  const { host, sent, reply } = await android();
  const files = host.openFileStore();
  const results = Promise.all([files.read('a.json'), files.list(), files.write('b.json', '内容')]);
  assert.deepEqual(sent, [
    { id: 1, op: 'read', name: 'a.json' }, { id: 2, op: 'list' }, { id: 3, op: 'write', name: 'b.json', text: '内容' },
  ]);
  reply(3, true, null);
  reply(2, true, ['a.json']);
  reply(1, true, null);
  assert.deepEqual(await results, [null, ['a.json'], undefined]);
});

test('读取失败时抛错，不会当作文件不存在', async () => {
  const { host, reply } = await android();
  const reading = host.openFileStore().read('library.json');
  reply(1, false, 'Input/output error');
  await assert.rejects(reading, /Input\/output error/);
});

test('忽略重复和未知的回复', async () => {
  const { host, reply } = await android();
  const reading = host.openFileStore().read('a.json');
  reply(99, false, '没有这个编号');
  reply(1, true, '第一次');
  reply(1, false, '重复');
  assert.equal(await reading, '第一次');
});

test('苹果外壳使用 webkit.messageHandlers', async () => {
  const { host, sent } = await open((postMessage) => ({ webkit: { messageHandlers: { feelHost: { postMessage } } } }));
  assert.equal(host.isInsideApp, true);
  host.reportAppearance(true);
  assert.deepEqual(sent, [{ id: 1, op: 'appearance', isDark: true }]);
});

test('导出时返回用户是否真的保存了', async () => {
  const { host, sent, reply } = await android();
  const exporting = host.exportFile('Feel.csv', 'text/csv', 'a,b');
  assert.deepEqual(sent, [{ id: 1, op: 'export', name: 'Feel.csv', mime: 'text/csv', text: 'a,b' }]);
  reply(1, true, false);
  assert.equal(await exporting, false);
});

test('不在外壳里时不发送任何消息', async () => {
  const { host } = await open(() => ({}));
  assert.equal(host.isInsideApp, false);
  host.reportAppearance(true);
});
