import { expect, test } from './support/app.ts';

// 手机浏览器内核特有的问题。

test.use({
  // 日期输入框用手机上的那种，电脑上的分成年、月、日三段。
  launchOptions: { args: ['--disable-blink-features=InputMultipleFieldsUI,InputMultipleFieldsUIWithPointerChecks'] },
});

test('安卓上日期和其他字段一样靠右', async ({ app, page }) => {
  // 安卓的浏览器内核自带这段默认样式，电脑上没有。放在 @layer 里，优先级低于 App 的样式，和真的默认样式一样。
  await page.addStyleTag({ content: `@layer {
    input[type='date'] { display: inline-flex; align-items: center; }
    input::-webkit-date-and-time-value { margin: 1px 24px 1px 4px; overflow: hidden; }
  }` });
  await app.goTo('new');
  const input = (await app.field('购入日期').boundingBox())!;
  // 日期由输入框的内层元素显示，只有调试接口能读到它的位置。
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  const { nodes } = await session.send('DOM.getFlattenedDocument', { depth: -1, pierce: true });
  const inner = nodes.find((node) => node.attributes?.includes('-webkit-date-and-time-value'));
  expect(inner, '浏览器没有换成手机上的日期输入框，可能是启动参数改名了').toBeDefined();
  const { model } = await session.send('DOM.getBoxModel', { nodeId: inner!.nodeId });
  expect(model.content[2], '文字所在的元素要撑到输入框的内边距').toBeCloseTo(input.x + input.width - 12, 0);
});
