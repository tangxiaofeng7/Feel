import { expect, test } from './support/app.ts';
import { TYPICAL } from './support/data.ts';

test.describe('首次使用', () => {
  test('没有任何数据，也不写入任何文件', async ({ app, shell }) => {
    await expect(app.content).toContainText('还没有物品');
    await expect(app.page.getByRole('link', { name: '添加第一件物品' })).toBeVisible();
    expect([...shell.files.keys()]).toEqual([]);
  });

  test('从首页导入示例，四件物品都标明是示例', async ({ app }) => {
    await app.button('导入示例数据').click();
    await expect(app.tiles).toHaveText([
      /相机.*示例.*¥7,499\.00.*10 次/, /iPhone.*示例.*¥7,999\.00/, /MacBook Air.*示例.*¥10,499\.00/, /汽车.*示例.*¥245,000\.00/,
    ]);
  });

  test('示例数据可以导入，也可以一次删除，不影响自己的物品', async ({ app }) => {
    await app.add({ 名称: '自己的椅子', 购入价格: '1200' });
    await app.goTo('backup');
    await app.button('导入示例数据').click();
    await expect(app.sheet).toContainText('示例数据已导入');
    await app.button('好').click();
    await app.goTo('home');
    await expect(app.tiles).toHaveCount(5);
    await expect(app.tiles.getByText('示例', { exact: true })).toHaveCount(4);
    await app.goTo('backup');
    await app.button('删除全部示例（4 件）').click();
    await app.sheet.getByRole('button', { name: '删除' }).click();
    await expect(app.button('删除全部示例（4 件）')).toHaveCount(0);
    await app.goTo('home');
    await expect(app.tileNames).toHaveText(['自己的椅子']);
  });
});

test.describe('新增和编辑', () => {
  test('不合格的内容不能保存，并说明原因', async ({ app }) => {
    const issues = app.page.getByRole('alert').getByRole('listitem');
    await app.goTo('new');
    await app.save();
    await expect(issues).toHaveText(['请填写物品名称', '请输入有效的价格，可以是 0']);
    for (const price of ['abc', '-5']) {
      await app.fill({ 名称: '测试', 购入价格: price });
      await expect(issues, price).toHaveText(['请输入有效的价格，可以是 0']);
    }
    await app.fill({ 购入价格: '100', 购入日期: '2026-12-29' });
    await expect(issues).toHaveText(['购入日期不能晚于今天，还没买的可以放进心愿']);
    await app.fill({ 购入日期: '2026-12-10', 状态: '已退役', 退役日期: '2026-12-01' });
    await expect(issues).toHaveText(['退役日期不能早于购入日期']);
    await app.fill({ 状态: '已卖出', 卖出日期: '2026-12-05', 卖出价格: 'x' });
    await expect(issues).toHaveText(['卖出日期不能早于购入日期', '请输入有效的卖出价格，可以是 0']);
    await app.fill({ 状态: '服役中' });
    await expect(issues).toHaveCount(0);
  });

  test('输入时实时试算，接受全角数字', async ({ app }) => {
    await app.goTo('new');
    await app.fill({ 购入价格: '１,０００', 购入日期: '2026-12-19', 目标: '20' });
    await expect(app.value('日均成本')).toHaveText('¥100.00');
    await expect(app.value('持有天数')).toHaveText('10 天');
    // 1000 ÷ 20 = 50 天，已持有 10 天。
    await expect(app.value('目标进度')).toHaveText('还差 40 天');
    await expect(app.value('预计达成日期')).toHaveText('2027年2月6日');
  });

  test('编辑页带出原值，保存后更新详情，重新打开仍在', async ({ app }) => {
    await app.add({ 名称: '旧名称', 购入价格: '1000' });
    await app.openAsset('旧名称');
    await app.button('编辑').click();
    await expect(app.field('名称')).toHaveValue('旧名称');
    await expect(app.field('购入价格')).toHaveValue('1000');
    // 重复的标签只保留一个；最后一个标签没有按回车也会保存。
    await app.fill({ 名称: '新名称', 分类: '桌面设备', 标签: ['a', 'b', 'A'], 备注: '第一行\n第二行', 当前估值: '800' });
    await app.field('标签').fill('c');
    await app.save();
    const expectSaved = async () => {
      await expect(app.title).toHaveText('新名称');
      await expect(app.value('分类')).toHaveText('桌面设备');
      await expect(app.value('标签')).toHaveText('#a #b #c');
      await expect(app.value('当前估值')).toHaveText('¥800.00');
      await expect(app.content).toContainText('第二行');
    };
    await expectSaved();
    await app.page.reload();
    await expectSaved();
  });

  test('放弃修改后内容不变', async ({ app }) => {
    await app.add({ 名称: '原来的名称', 购入价格: '1' });
    await app.openAsset('原来的名称');
    await app.button('编辑').click();
    await app.field('名称').fill('改动');
    await app.button('返回').click();
    await app.button('放弃修改').click();
    await expect(app.title).toHaveText('原来的名称');
  });

  test('清空日期后离开输入框，恢复原来的日期', async ({ app }) => {
    await app.goTo('new');
    await app.field('购入日期').fill('2026-12-01');
    await app.field('购入日期').fill('');
    await app.field('名称').focus();
    await expect(app.field('购入日期')).toHaveValue('2026-12-01');
  });
});

test.describe('用手指操作', () => {
  test.use({ hasTouch: true, isMobile: true });

  // 有触控笔的安卓设备和电脑一样，把日期分成年、月、日三段，默认只有点图标才会打开选择器。
  test('点日期的任何位置都能打开选择器', async ({ app, page }) => {
    await app.goTo('new');
    const date = app.field('购入日期');
    const isOpen = () => date.evaluate((input) => input.matches(':open'));
    const { width, height } = (await date.boundingBox())!;
    for (const [place, x] of [['左侧空白', 8], ['日期文字', width - 60]] as const) {
      await date.tap({ position: { x, y: height / 2 } });
      await expect.poll(isOpen, `点${place}`).toBe(true);
      await page.keyboard.press('Escape');
      await expect.poll(isOpen).toBe(false);
    }
    // 铺满日期框的图标不能盖住别的输入框。
    await app.field('名称').tap();
    await expect(app.field('名称')).toBeFocused();
  });
});

test.describe('状态变化', () => {
  test.beforeEach(async ({ app }) => {
    await app.add({ 名称: '手机', 购入价格: '3000', 购入日期: '2026-11-29' });
    await app.openAsset('手机');
  });

  test('退役、卖出，再恢复服役', async ({ app }) => {
    await app.button('退役').click();
    await app.field('退役日期').fill('2026-11-01');
    await expect(app.sheet.getByRole('button', { name: '保存' }), '不能早于购入日期').toBeDisabled();
    await app.field('退役日期').fill('2026-12-08');
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.value('持有天数')).toHaveText('10 天');
    await expect(app.page.locator('.detail-badges')).toContainText('已退役');

    await app.button('卖出').click();
    await app.field('卖出价格').fill('1000');
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.value('净投入')).toHaveText('¥2,000.00');
    await expect(app.metric('日均成本')).toHaveText('¥200.00');

    await app.button('恢复服役').click();
    await expect(app.value('持有天数')).toHaveText('30 天');
    await expect(app.value('净投入')).toHaveText('¥3,000.00');
  });

  test('复制为新的物品', async ({ app }) => {
    await app.chooseFromMenu('复制');
    await expect(app.title).toHaveText('手机 副本');
    await app.button('返回').click();
    await expect(app.tiles).toHaveCount(2);
  });

  test('归档后不显示也不计入，可以取消', async ({ app }) => {
    await app.chooseFromMenu('归档');
    await expect(app.content).toContainText('归档的物品不出现在首页');
    await app.goTo('home');
    await expect(app.content).toContainText('还没有物品');
    await app.goTo('archive');
    await app.button('取消归档').click();
    await expect(app.content).toContainText('没有归档的物品');
    await app.goTo('home');
    await expect(app.metric('总资产')).toHaveText('¥3,000.00');
  });

  test('删除前可以取消；删除后进回收站，可以恢复', async ({ app }) => {
    await app.chooseFromMenu('删除');
    await app.button('取消').click();
    await expect(app.title).toHaveText('手机');
    await app.chooseFromMenu('删除');
    await app.button('移到回收站').click();
    await expect(app.content).toContainText('还没有物品');
    await app.goTo('trash');
    await app.button('恢复').click();
    await expect(app.content).toContainText('回收站是空的');
    await app.goTo('home');
    await expect(app.tileNames).toHaveText(['手机']);
  });

  test('回收站保留 30 天，到期后启动时清除', async ({ app, page }) => {
    await app.chooseFromMenu('删除');
    await app.button('移到回收站').click();
    await expect(app.content).toContainText('还没有物品');
    for (const [now, text] of [['2027-01-26', '手机'], ['2027-01-28', '回收站是空的']] as const) {
      await page.clock.setFixedTime(new Date(`${now}T10:00:00+08:00`));
      await app.restart();
      await app.goTo('trash');
      await expect(app.content).toContainText(text);
    }
  });

  test('可以立刻永久删除', async ({ app }) => {
    await app.chooseFromMenu('删除');
    await app.button('移到回收站').click();
    await expect(app.content).toContainText('还没有物品');
    await app.goTo('trash');
    await app.button('永久删除').click();
    await app.sheet.getByRole('button', { name: '永久删除' }).click();
    await expect(app.content).toContainText('回收站是空的');
  });
});

test.describe('使用记录和费用', () => {
  test.use({ saved: { assets: TYPICAL } });

  test('记录、补记、撤销和删除使用次数', async ({ app }) => {
    // 相机已有 3 次，净投入 7200。
    await app.button('用了一次：相机').click();
    await expect(app.tiles.filter({ hasText: '相机' })).toContainText('4 次');
    await expect(app.tiles.filter({ hasText: '相机' })).toContainText('¥1,800.00');
    await app.openAsset('相机');
    await app.button('撤销最近一次（+1）').click();
    await expect(app.metric('使用次数')).toHaveText('3 次');

    await app.button('补记使用').click();
    await app.sheet.getByLabel('日期').fill('2026-12-05');
    await app.sheet.getByLabel('使用次数').fill('69');
    await app.sheet.getByLabel('备注').fill('旅行');
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.metric('使用次数')).toHaveText('72 次');
    await expect(app.metric('单次成本')).toHaveText('¥100.00');
    await expect(app.content).toContainText('已达成目标');

    await app.page.locator('.row', { hasText: '旅行' }).getByRole('button', { name: '删除' }).click();
    await expect(app.metric('使用次数')).toHaveText('3 次');
  });

  test('费用可以选择是否计入成本，可以修改和删除', async ({ app }) => {
    await app.openAsset('相机');
    await app.button('添加费用').click();
    await app.field('金额').fill('50.5');
    await app.select('类型').selectOption({ label: '保险' });
    await app.sheet.getByLabel('备注').fill('年险');
    await app.field('计入成本').uncheck();
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.value('附加费用合计')).toHaveText('¥250.50');
    await expect(app.value('其中计入成本')).toHaveText('¥200.00');
    await expect(app.value('净投入')).toHaveText('¥7,200.00');

    await app.page.getByRole('button', { name: /年险/ }).click();
    await app.field('计入成本').check();
    await app.field('金额').fill('60');
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.value('净投入')).toHaveText('¥7,260.00');

    await app.page.getByRole('button', { name: /镜头盖/ }).click();
    await app.sheet.getByRole('button', { name: '删除' }).click();
    await expect(app.value('净投入')).toHaveText('¥7,060.00');
  });
});
