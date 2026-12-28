import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addStickerOutline, hasTransparency, removePlainBackground, type Pixels } from '../../src/core/pixels.ts';

function paint(size: number, color: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) data.set([...color(x, y), 255], (y * size + x) * 4);
  }
  return { width: size, height: size, data };
}
const alphaAt = ({ width, data }: Pixels, x: number, y: number) => data[(y * width + x) * 4 + 3];

test('去除带明暗过渡的纯色背景并裁到主体，主体内部的同色区域保留', () => {
  const image = paint(60, (x, y) => {
    const isSubject = x >= 20 && x < 40 && y >= 15 && y < 45;
    const isHole = x >= 28 && x < 32 && y >= 28 && y < 32;
    return isSubject && !isHole ? [200, 30, 30] : [230 - y / 4, 230 - y / 4, 230 - y / 4];
  });
  const result = removePlainBackground(image);
  assert.ok(result);
  assert.deepEqual([result.width, result.height], [20, 30]);
  assert.equal(alphaAt(result, 10, 15), 255);
  assert.equal(hasTransparency(result), true);
});

test('背景杂乱或整张都是背景时放弃', () => {
  assert.equal(removePlainBackground(paint(40, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? [0, 0, 0] : [255, 80, 0])), null);
  assert.equal(removePlainBackground(paint(40, () => [240, 240, 240])), null);
});

test('贴纸白边环绕主体，画布四角透明', () => {
  const result = addStickerOutline(paint(100, () => [10, 20, 30]));
  assert.ok(result.width > 100);
  assert.equal(alphaAt(result, 0, 0), 0);
  const edge = (Math.floor(result.height / 2) * result.width + 3) * 4;
  assert.deepEqual([...result.data.slice(edge, edge + 4)], [255, 255, 255, 255]);
  const center = (Math.floor(result.height / 2) * result.width + Math.floor(result.width / 2)) * 4;
  assert.deepEqual([...result.data.slice(center, center + 4)], [10, 20, 30, 255]);
});
