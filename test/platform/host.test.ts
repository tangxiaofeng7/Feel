import assert from 'node:assert/strict';
import { test } from 'node:test';

type Host = typeof import('../../src/platform/host.ts');
interface Sent {
  readonly id: number;
  readonly op: string;
  readonly text?: string;
}
let loaded = 0;

/**
 * 每个测试重新加载模块，相当于重新打开网页。外壳收到的消息保存在 sent 里，由测试决定何时、怎样回复。
 * 真实的编号从随机数开始，sent 和 reply 里改为从 1 算起。
 */
async function open(install: (postMessage: (text: string) => void) => object) {
  const sent: Sent[] = [];
  let first = 0;
  const window = install((text) => {
    const message = JSON.parse(text) as Sent;
    assert.ok(Number.isInteger(message.id) && message.id > 0 && message.id < 2 ** 31, `安卓外壳放不下这个编号：${message.id}`);
    if (sent.length === 0) first = message.id;
    sent.push({ ...message, id: message.id - first + 1 });
  }) as Window;
  Object.assign(globalThis, { window });
  loaded += 1;
  const host = await import(`../../src/platform/host.ts?${loaded}`) as Host;
  const realID = (id: number) => first + id - 1;
  return { host, sent, realID, reply: (id: number, ok: boolean, result: unknown) => window.feelReply!(realID(id), ok, result) };
}
const android = () => open((postMessage) => ({ feelHost: { postMessage } }));
/** 等网页处理完收到的回复。 */
const settled = () => new Promise(setImmediate);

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

test('系统结束并重新打开网页后，上一个页面的回复不会被当成新页面的结果', async () => {
  const before = await android();
  void before.host.exportFile('Feel.csv', 'text/csv', []);
  await settled();
  const after = await android();
  const reading = after.host.openFileStore().read('a.json');
  // 用户这时才关闭上一个页面打开的分享面板。苹果和鸿蒙的外壳会把回复发给现在的页面。
  window.feelReply!(before.realID(1), true, true);
  after.reply(1, true, '内容');
  assert.equal(await reading, '内容');
});

test('苹果外壳使用 webkit.messageHandlers', async () => {
  const { host, sent } = await open((postMessage) => ({ webkit: { messageHandlers: { feelHost: { postMessage } } } }));
  assert.equal(host.isInsideApp, true);
  host.reportAppearance(true);
  assert.deepEqual(sent, [{ id: 1, op: 'appearance', isDark: true }]);
});

test('导出的内容分段发送，存好一段才取下一段，最后返回用户是否真的保存了', async () => {
  const { host, sent, reply } = await android();
  const taken: string[] = [];
  async function* parts() {
    for (const text of ['a,', 'b']) {
      taken.push(text);
      yield text;
    }
  }
  const exporting = host.exportFile('Feel.csv', 'text/csv', parts());
  await settled();
  assert.deepEqual(sent, [{ id: 1, op: 'prepare', text: 'a,', isFirst: true }]);
  assert.deepEqual(taken, ['a,'], '不能把全部图片同时放进内存');
  reply(1, true, null);
  await settled();
  assert.deepEqual(sent.slice(1), [{ id: 2, op: 'prepare', text: 'b', isFirst: false }]);
  reply(2, true, null);
  await settled();
  assert.deepEqual(sent.slice(2), [{ id: 3, op: 'export', name: 'Feel.csv', mime: 'text/csv' }]);
  reply(3, true, false);
  assert.equal(await exporting, false);
});

const BROKEN = '前半\ud83d，完整📷，后半\udcf7，颠倒\udcf7\ud83d';
const REPAIRED = '前半\ufffd，完整📷，后半\ufffd，颠倒\ufffd\ufffd';

test('导出的文字里有半个表情符号时换成替代符号，完整的不变', async () => {
  // 备份和粘贴的文字里可能有。苹果的 JSON 解析器遇到它会拒绝整条消息，外壳就不知道该回复哪个操作，导出会一直等下去。
  const { host, sent } = await android();
  void host.exportFile('Feel.csv', 'text/csv', [BROKEN]);
  await settled();
  assert.equal(sent[0]?.text, REPAIRED);
});

/**
 * iOS 15 的正则引擎没有匹配上时，总是只前进半个表情，会把完整表情的后一半当成单独的半个。标准要求跳过整个表情。
 * WebKit 把对应的标准测试 u-lastindex-adv.js 记为已知不通过：
 * https://github.com/WebKit/WebKit/blob/safari-613-branch/JSTests/test262/expectations.yaml
 */
function replaceLikeSafari15(this: RegExp, text: string, replacement: string | ((found: string) => string)): string {
  const here = new RegExp(`^(?:${this.source})`, this.flags.replace('g', ''));
  let result = '';
  for (let index = 0; index < text.length;) {
    const found = here.exec(text.slice(index))?.[0];
    if (found === undefined) result += text[index]!;
    else result += typeof replacement === 'string' ? replacement : replacement(found);
    index += found?.length || 1;
  }
  return result;
}

test('在 iOS 15 上，也不会把完整的表情符号当成残缺的', async (t) => {
  const { host, sent } = await android();
  const { [Symbol.replace]: standard } = RegExp.prototype;
  t.after(() => void (RegExp.prototype[Symbol.replace] = standard));
  RegExp.prototype[Symbol.replace] = replaceLikeSafari15;
  void host.exportFile('Feel.csv', 'text/csv', [BROKEN]);
  await settled();
  assert.equal(sent[0]?.text, REPAIRED);
});

test('有一段没有存好就停止，不会让用户保存不完整的文件', async () => {
  const { host, sent, reply } = await android();
  const exporting = host.exportFile('Feel.csv', 'text/csv', ['a,', 'b']);
  await settled();
  reply(1, false, 'No space left on device');
  await assert.rejects(exporting, /No space left/);
  assert.equal(sent.length, 1);
});

test('还没存好又导出一次时，两次的内容不会混在一起，以后一次为准', async () => {
  // 前一次还剩一段没有发，或者正在存最后一段。
  for (const rest of [['乙'], []]) {
    const { host, sent, reply } = await android();
    const first = host.exportFile('1.csv', 'text/csv', ['甲', ...rest]);
    await settled();
    const second = host.exportFile('2.csv', 'text/csv', ['丙', '丁']);
    for (let id = 1; id <= 4; id += 1) {
      await settled();
      reply(id, true, id === 4);
    }
    assert.deepEqual(sent, [
      { id: 1, op: 'prepare', text: '甲', isFirst: true },
      { id: 2, op: 'prepare', text: '丙', isFirst: true }, { id: 3, op: 'prepare', text: '丁', isFirst: false },
      { id: 4, op: 'export', name: '2.csv', mime: 'text/csv' },
    ]);
    assert.deepEqual(await Promise.all([first, second]), [false, true]);
  }
});

test('不在外壳里时不发送任何消息', async () => {
  const { host } = await open(() => ({}));
  assert.equal(host.isInsideApp, false);
  host.reportAppearance(true);
});
