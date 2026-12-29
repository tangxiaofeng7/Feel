import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readText } from './support.ts';

const css = readText('src/styles.css').replace(/\/\*[^]*?\*\//g, '');

test('iOS 15 不认识的容器查询单位只写在 @supports 里', () => {
  // 含有 var() 的声明在读取时不会被判为无效，前面的备用声明也就不起作用，字号会变成继承来的大小。
  const unguarded = css.replace(/@supports \(width: 1cqw\) \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  assert.deepEqual(unguarded.match(/[^;{}]*\dcq(?:w|h|i|b|min|max)\b[^;{}]*/g), null);
});

/** 样式表里用到的属性、函数()、1 单位、:伪类和 @规则。 */
function featuresOf(text: string): string[] {
  const found = new Set<string>();
  for (const [name] of text.matchAll(/@[\w-]+/g)) found.add(name);
  for (const [, selector] of text.matchAll(/([^{};]+)\{/g)) {
    if (!selector!.includes('@')) for (const [name] of selector!.matchAll(/::?[\w-]+/g)) found.add(name);
  }
  for (const [, property, value] of text.replace(/#[\da-f]+/g, '').matchAll(/[{;]\s*([\w-]+)\s*:([^{};]*)(?=[;}])/g)) {
    if (!property!.startsWith('--')) found.add(property!);
    for (const [name] of value!.matchAll(/[\w-]+\(/g)) found.add(`${name})`);
    for (const [, unit] of value!.matchAll(/\d([a-z]+)\b/g)) found.add(`1${unit}`);
  }
  return [...found];
}

/**
 * CI 里没有旧系统的浏览器，所以样式表只用这里列出的写法。要用新的，先在 MDN 上查 Safari 15.5 和 Chrome 105 是否都支持。
 * 不检查关键字，例如 overflow: clip，写的时候要自己查。
 */
const SUPPORTED = new Set(`
  -webkit-appearance -webkit-tap-highlight-color -webkit-text-size-adjust -webkit-user-select
  accent-color align-content align-items appearance aspect-ratio background border border-color border-radius border-top
  box-sizing color color-scheme content cursor direction display fill filter flex flex-basis flex-direction flex-wrap
  font font-family font-size font-variant-numeric font-weight gap grid-column grid-template grid-template-columns
  height inset justify-content justify-items justify-self left letter-spacing line-height list-style
  margin margin-left margin-top max-height max-width min-height min-width object-fit opacity outline outline-offset
  overflow overflow-wrap overflow-x overflow-y padding padding-top place-items pointer-events position resize row-gap
  stop-color stop-opacity stroke stroke-linecap stroke-linejoin stroke-width text-align text-decoration text-overflow
  top touch-action transform white-space width z-index
  calc() clamp() drop-shadow() env() max() min() minmax() radial-gradient() repeat() rgb() rotate() var()
  1deg 1em 1fr 1px 1rem 1vh 1vw
  ::-webkit-calendar-picker-indicator ::-webkit-date-and-time-value ::-webkit-scrollbar ::backdrop ::before ::placeholder
  :checked :disabled :first-child :focus-visible :focus-within :has :last-child :not :nth-child :root
  @media @supports
`.trim().split(/\s+/));
/** 在一些旧系统上无效，但不影响使用。 */
const HARMLESS = new Map([
  ['1cqw', '只写在 @supports 里，见上一个测试'],
  ['1dvh', '前面先写了 vh'],
  ['container-type', '只用来计算 cqw'],
  ['overscroll-behavior', '面板滚动到头后，底下的页面会跟着动'],
  ['scrollbar-width', '同时写了 ::-webkit-scrollbar'],
  ['user-select', '同时写了 -webkit-user-select'],
]);

test('旧系统不支持的写法都有备用写法', () => {
  const replaced = new Set([...css.matchAll(/@supports not \(([\w-]+):/g)].map((match) => match[1]!));
  const unknown = featuresOf(css).filter((name) => !SUPPORTED.has(name) && !HARMLESS.has(name) && !replaced.has(name));
  assert.deepEqual(unknown, [], '旧系统不支持这些写法，或者还没有查过');
});

test('能认出样式表里的各种写法', () => {
  assert.deepEqual(featuresOf('@layer { a:hover::after { --x: 1lh; color: color-mix(in srgb, #1e2f3c, red 20%); translate: 0 } }'),
    ['@layer', ':hover', '::after', '1lh', 'color', 'color-mix()', 'translate']);
});

test('文字大小只通过 rem 跟随系统字号', () => {
  // 浏览器测试把 1rem 放大一倍来模拟大字号，所以各平台都必须走这条路，也不能有固定像素的字号。
  // 安卓由外壳设置 1rem 的大小，见 PageSettingsTest。
  assert.deepEqual(css.match(/font(?:-size)?:[^;}]*\dpx/g), null);
  assert.match(css, /html \{ font: -apple-system-body; \}/);
});
