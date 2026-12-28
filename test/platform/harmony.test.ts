/**
 * 在 Node.js 里运行鸿蒙外壳读写数据和执行网页操作的代码。
 * CI 里没有能运行鸿蒙 App 的系统，而这部分出错会丢失用户数据。
 */
import assert from 'node:assert/strict';
import {
  closeSync, constants, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync,
  rmSync, statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { compileFunction, runInNewContext } from 'node:vm';
import { transform } from 'esbuild';
import { readText } from '../project/support.ts';

const NAME = 'library.json';

interface LibraryFiles {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  list(): Promise<string[]>;
  remove(names: readonly string[]): Promise<void>;
}
interface LibraryFilesModule {
  readonly LibraryFiles: new (filesDirectory: string) => LibraryFiles;
}
interface PickersModule {
  saveDocument(context: object, name: string, parts: readonly Uint8Array[]): Promise<boolean>;
}
interface HostBridgeModule {
  readonly HostBridge: new (controller: object, context: object, setAppearance: (isDark: boolean) => void) => {
    postMessage(message: string): void;
  };
}

/** 运行外壳的一个源文件。它引用的模块由测试提供。 */
async function load(name: string, modules: Readonly<Record<string, object>>): Promise<object> {
  const source = readText(`native/harmony/entry/src/main/ets/host/${name}.ets`);
  const { code } = await transform(source, { loader: 'ts', format: 'cjs' });
  const module = { exports: {} };
  compileFunction(code, ['require', 'module'], { filename: `${name}.ets` })((path: string) => modules[path], module);
  return module.exports;
}

/** 用电脑上的文件系统充当鸿蒙的 fileIo，行为以官方文档为准。 */
const createFileIo = () => ({
  OpenMode: { READ_WRITE: constants.O_RDWR, CREATE: constants.O_CREAT, TRUNC: constants.O_TRUNC },
  accessSync: existsSync,
  mkdirSync: (path: string) => mkdirSync(path),
  /** 只有文件不存在时返回 false，其他错误会抛出。 */
  access: async (path: string) => statSync(path, { throwIfNoEntry: false }) !== undefined,
  readText: async (path: string) => readFileSync(path, 'utf8'),
  open: async (path: string, mode: number) => ({ fd: openSync(path, mode) }),
  /** 返回实际写入的字节数。 */
  write: async (fd: number, data: string | ArrayBuffer, options?: { length?: number }) =>
    writeSync(fd, typeof data === 'string' ? Buffer.from(data) : new Uint8Array(data, 0, options?.length)),
  fsync: async (fd: number) => fsyncSync(fd),
  close: async (file: { fd: number }) => closeSync(file.fd),
  rename: async (from: string, to: string) => renameSync(from, to),
  listFile: async (path: string) => readdirSync(path),
  unlink: async (path: string) => unlinkSync(path),
});

class HarmonyTextEncoder {
  encodeInto(text: string): Uint8Array {
    return new TextEncoder().encode(text);
  }
}

async function open(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'feel-harmony-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const fileIo = createFileIo();
  const module = await load('LibraryFiles', {
    '@kit.CoreFileKit': { fileIo }, '@kit.ArkTS': { util: { TextEncoder: HarmonyTextEncoder } },
  }) as LibraryFilesModule;
  return { module, directory, fileIo, files: new module.LibraryFiles(directory), folder: join(directory, 'library') };
}

/**
 * 收集外壳回复给网页的内容。真正执行外壳生成的脚本，这样转义错误也能发现。
 * choose 代替系统的保存界面，返回用户选好的位置，取消时返回空列表。
 */
async function openBridge(t: TestContext, choose: () => Promise<string[]> = async () => []) {
  const opened = await open(t);
  const kits = {
    '@kit.CameraKit': {}, '@kit.MediaLibraryKit': {}, './LibraryFiles': opened.module,
    '@kit.CoreFileKit': { picker: { DocumentSaveOptions: Object, DocumentViewPicker: class { save = choose; } } },
  };
  const pickers = await load('Pickers', kits) as PickersModule;
  const replies: unknown[][] = [];
  const appearances: boolean[] = [];
  const feelReply = (id: number, isSuccess: boolean, result: unknown) =>
    void replies.push([id, isSuccess, structuredClone(result)]);
  const { HostBridge } = await load('HostBridge', {
    './LibraryFiles': opened.module, './Pickers': pickers,
  }) as HostBridgeModule;
  const controller = { runJavaScript: async (script: string) => void runInNewContext(script, { window: { feelReply } }) };
  const bridge = new HostBridge(controller, { filesDir: opened.directory }, (isDark) => void appearances.push(isDark));
  const send = (request: object) => bridge.postMessage(JSON.stringify(request));
  /** 等到收到指定数量的回复。读写都已同步完成，用不了几轮；次数有上限，没有回复时会失败而不是一直等。 */
  const waitFor = async (count: number) => {
    for (let turn = 0; turn < 100 && replies.length < count; turn += 1) await new Promise(setImmediate);
    assert.ok(replies.length >= count, `只收到 ${replies.length} 条回复`);
    return replies;
  };
  return { ...opened, appearances, send, waitFor };
}

test('鸿蒙：读出最后写入的内容，不留下临时文件', async (t) => {
  const { files } = await open(t);
  assert.equal(await files.read(NAME), null, '还没有数据时返回 null');
  await files.write(NAME, '第一次，内容比较长');
  await files.write(NAME, '第二次 🎧\n');
  assert.equal(await files.read(NAME), '第二次 🎧\n');
  assert.deepEqual(await files.list(), [NAME]);
  await files.remove([NAME, NAME]);
  assert.equal(await files.read(NAME), null, '重复删除不报错');
});

test('鸿蒙：空间不足、只写进一部分时报错，原来的数据不变', async (t) => {
  const { files, fileIo, folder } = await open(t);
  await files.write(NAME, '原来的数据');
  // 系统这时不报错，只是返回的字节数比要写的少。
  const write = fileIo.write;
  fileIo.write = (fd, data) => write(fd, data, { length: 5 });
  await assert.rejects(files.write(NAME, '新的数据'), /storage/i);
  assert.equal(await files.read(NAME), '原来的数据');
  assert.deepEqual(readdirSync(folder), [NAME], '删掉没写完的文件，否则占着空间，更小的保存也会失败');
});

test('鸿蒙：写到一半出错时，原来的数据不变', async (t) => {
  const { files, fileIo, folder } = await open(t);
  await files.write(NAME, '原来的数据');
  fileIo.fsync = async () => { throw new Error('Input/output error'); };
  await assert.rejects(files.write(NAME, '新的数据'), /Input\/output error/);
  assert.equal(await files.read(NAME), '原来的数据');
  // 写到一半时断电或被系统结束，来不及删除。
  writeFileSync(join(folder, `${NAME}.writing`), '不完整');
  assert.equal(await files.read(NAME), '原来的数据');
  assert.deepEqual(await files.list(), [NAME], '临时文件不出现在列表里');
});

test('鸿蒙：读取失败必须报错，不能当作没有数据', async (t) => {
  const { files, fileIo, folder } = await open(t);
  // 同名的目录无法当作文件读取，用来代表各种读取错误。
  mkdirSync(join(folder, 'damaged.json'));
  await assert.rejects(files.read('damaged.json'));
  writeFileSync(join(folder, NAME), '数据');
  fileIo.access = async () => { throw new Error('Permission denied'); };
  await assert.rejects(files.read(NAME), /Permission denied/);
});

test('鸿蒙：拒绝可能指向别处的文件名', async (t) => {
  const { files } = await open(t);
  for (const name of ['', '.hidden', '../escape', 'a/b', 'a\\b', '中文', 'a b', `${NAME}\n`, 'a'.repeat(101)]) {
    await assert.rejects(files.read(name), /Invalid file name/, `读取 ${name}`);
    await assert.rejects(files.write(name, 'x'), /Invalid file name/, `写入 ${name}`);
    await assert.rejects(files.remove([name]), /Invalid file name/, `删除 ${name}`);
  }
});

test('鸿蒙：每种操作都回复约定的结果', async (t) => {
  const { send, waitFor, appearances } = await openBridge(t);
  send({ id: 1, op: 'read', name: NAME });
  send({ id: 2, op: 'write', name: NAME, text: '数据' });
  send({ id: 3, op: 'list' });
  send({ id: 4, op: 'remove', names: [NAME] });
  send({ id: 5, op: 'list' });
  send({ id: 6, op: 'appearance', isDark: true });
  assert.deepEqual(await waitFor(6), [
    [1, true, null], [2, true, null], [3, true, [NAME]], [4, true, null], [5, true, []], [6, true, null],
  ]);
  assert.deepEqual(appearances, [true]);
});

test('鸿蒙：按网页发出的顺序执行，前一个失败不影响后面的', async (t) => {
  const { send, waitFor, folder } = await openBridge(t);
  mkdirSync(join(folder, 'damaged.json'));
  send({ id: 1, op: 'read', name: 'damaged.json' });
  send({ id: 2, op: 'write', name: NAME, text: '带有 "引号"、\\ 和换行\n的内容' });
  send({ id: 3, op: 'read', name: NAME });
  send({ id: 4, op: 'unknown' });
  const replies = await waitFor(4);
  assert.deepEqual(replies.map(([id, isSuccess]) => [id, isSuccess]), [[1, false], [2, true], [3, true], [4, false]]);
  assert.equal(replies[2]![2], '带有 "引号"、\\ 和换行\n的内容');
});

test('鸿蒙：等用户选择导出位置时，仍能保存数据', async (t) => {
  let choose!: (destinations: string[]) => void;
  const { send, waitFor } = await openBridge(t, () => new Promise((resolve) => { choose = resolve; }));
  send({ id: 1, op: 'prepare', text: '{}', isFirst: true });
  send({ id: 2, op: 'export', name: 'Feel.json', mime: 'application/json' });
  send({ id: 3, op: 'write', name: NAME, text: '数据' });
  assert.deepEqual(await waitFor(2), [[1, true, null], [3, true, null]]);
  choose([]);
  assert.deepEqual((await waitFor(3))[2], [2, true, false], '用户取消时返回 false');
});

test('鸿蒙：导出的文件由各段依次接成，不混入上一次的内容', async (t) => {
  const { send, waitFor, directory } = await openBridge(t, async () => [join(directory, 'Feel.json')]);
  const destination = join(directory, 'Feel.json');
  writeFileSync(destination, '要覆盖的旧备份，比新的内容长');
  send({ id: 1, op: 'prepare', text: '上次没有导出完的', isFirst: true });
  send({ id: 2, op: 'prepare', text: '第一段🎧', isFirst: true });
  send({ id: 3, op: 'prepare', text: '第二段', isFirst: false });
  send({ id: 4, op: 'export', name: 'Feel.json', mime: 'application/json' });
  assert.deepEqual((await waitFor(4))[3], [4, true, true]);
  assert.equal(readFileSync(destination, 'utf8'), '第一段🎧第二段');
});

test('鸿蒙：没有内容时不能让用户保存空文件', async (t) => {
  const { send, waitFor } = await openBridge(t, async () => assert.fail('不应该打开保存界面'));
  send({ id: 1, op: 'export', name: 'Feel.json', mime: 'application/json' });
  assert.deepEqual(await waitFor(1), [[1, false, 'Nothing to export']]);
});

test('鸿蒙：导出时空间不足会报错，不会说已经保存', async (t) => {
  const { send, waitFor, directory, fileIo } = await openBridge(t, async () => [join(directory, 'Feel.json')]);
  const write = fileIo.write;
  fileIo.write = (fd, data) => write(fd, data, { length: 5 });
  send({ id: 1, op: 'prepare', text: '完整的备份', isFirst: true });
  send({ id: 2, op: 'export', name: 'Feel.json', mime: 'application/json' });
  assert.deepEqual((await waitFor(2))[1], [2, false, 'Not enough storage']);
});
