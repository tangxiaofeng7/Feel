import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useStore, type Store } from '../../src/app/store.ts';
import { rendered, runHook } from './support.ts';

/** 可以随意改变的数据。 */
class Value implements Store<number> {
  state = 1;
  readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  change(state: number): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

test('数据变化后重新渲染，没有变化时不渲染', async () => {
  const value = new Value();
  const { results } = runHook(() => useStore(value));
  value.change(2);
  await rendered();
  value.change(2);
  await rendered();
  assert.deepEqual(results, [1, 2]);
});

test('首次读取之后、开始订阅之前的变化不会丢失', async () => {
  const value = new Value();
  const { results } = runHook(() => {
    const state = useStore(value);
    // 渲染过程中数据变了，这时还没有订阅，不会收到通知。
    value.state = 2;
    return state;
  });
  await rendered();
  assert.equal(results.at(-1), 2);
});

test('不再使用时取消订阅', () => {
  const value = new Value();
  const { stop } = runHook(() => useStore(value));
  assert.equal(value.listeners.size, 1);
  stop();
  assert.equal(value.listeners.size, 0);
});

test('换成另一份数据后读取新的，并且不再理会原来的', async () => {
  const [first, second] = [new Value(), new Value()];
  second.state = 10;
  let current = first;
  const { results } = runHook(() => useStore(current));
  current = second;
  first.change(2);
  await rendered();
  await rendered();
  assert.equal(results.at(-1), 10);
  assert.equal(first.listeners.size, 0);
});
