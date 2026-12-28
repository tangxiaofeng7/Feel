import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moved, type Step } from '../../src/core/order.ts';

test('移动一位；在边上或找不到时顺序不变，也不修改原来的列表', () => {
  const items = ['a', 'b', 'c'];
  const move = (item: string, step: Step) => moved(items, (current) => current === item, step).join('');
  assert.deepEqual([move('b', -1), move('b', 1)], ['bac', 'acb']);
  assert.deepEqual([move('a', -1), move('c', 1), move('x', 1), move('x', -1)], ['abc', 'abc', 'abc', 'abc']);
  assert.deepEqual(items, ['a', 'b', 'c']);
});
