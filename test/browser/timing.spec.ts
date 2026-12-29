import { expect, test, type App } from './support/app.ts';
import { idOf, photo, ROUTES, TYPICAL } from './support/data.ts';

/**
 * 操作接连发生时的行为：上一步还没显示或保存完，下一步已经来了。
 * 快速点击或设备较慢时会遇到。
 */

test.describe('未保存的修改', () => {
  test('输入后立刻点返回按钮，会先提醒', async ({ app }) => {
    await app.goTo('new');
    await app.field('名称').fill('相机');
    await app.button('返回').click();
    await expect(app.sheet).toContainText('放弃未保存的修改？');
    await app.button('取消').click();
    await expect(app.field('名称')).toHaveValue('相机');
  });

  test('输入后立刻按系统返回键，会先提醒；选择放弃后离开', async ({ app }) => {
    await app.goTo('new');
    await app.field('标签').fill('还没按回车的标签');
    await app.pressSystemBack();
    await expect(app.sheet).toContainText('放弃未保存的修改？');
    await app.button('放弃修改').click();
    await expect(app.title).toHaveText('资产');
  });

  test('没有修改时直接返回，不提醒', async ({ app }) => {
    await app.goTo('new');
    await app.button('返回').click();
    await expect(app.title).toHaveText('资产');
    await expect(app.sheet).toHaveCount(0);
  });
});

test.describe('正在保存时', () => {
  test('返回不会询问是否放弃，保存完成后离开', async ({ app, shell }) => {
    await app.page.getByRole('link', { name: '添加物品' }).click();
    await app.fill({ 名称: '相机', 购入价格: '100' });
    shell.pause();
    await app.save();
    await app.pressSystemBack();
    await expect(app.title).toHaveText('添加物品');
    await expect(app.sheet, '已经开始保存，不能再说放弃').toHaveCount(0);
    await shell.resume();
    await expect(app.tileNames).toHaveText(['相机']);
  });

  test('面板不能关闭，避免用旧内容再次打开', async ({ app, shell, page }) => {
    await app.goTo('categories');
    await page.getByRole('button', { name: /^数码/ }).click();
    await app.field('名称').fill('电子');
    shell.pause();
    await app.sheet.getByRole('button', { name: '保存' }).click();
    await expect(app.button('取消')).toBeDisabled();
    await app.pressSystemBack();
    await expect(app.sheet).toBeVisible();
    await shell.resume();
    await expect(app.sheet).toHaveCount(0);
    await expect(page.locator('.reorder-row .row-text').first()).toHaveText('电子');
  });
});

test.describe('图片还在处理时', () => {
  test.beforeEach(async ({ app }) => {
    await app.goTo('new');
    await app.field('从相册选择').setInputFiles('test/browser/support/photo.jpg');
    await expect(app.page.getByRole('status')).toHaveText('正在处理…');
  });

  test('不能保存，处理完后连同图片一起保存', async ({ app, page }) => {
    await app.fill({ 名称: '相机', 购入价格: '100' });
    await expect(app.button('保存')).toBeDisabled();
    await page.clock.runFor(100);
    await app.save();
    await expect(app.tiles.locator('img')).toBeVisible();
  });

  // 除了选图什么都没有改，否则因为别的内容而提醒，也看不出图片有没有算进去。
  test('返回会先提醒', async ({ app }) => {
    await app.pressSystemBack();
    await expect(app.sheet).toContainText('放弃未保存的修改？');
  });
});

test.describe('首页的图片还没有读完', () => {
  test.use({ saved: { assets: TYPICAL, images: Object.fromEntries(TYPICAL.map(({ id }) => [id, photo])) } });

  test('打开物品后马上读它的图片，不再读首页其余的', async ({ app, shell, page }) => {
    await app.goTo('settings');
    await shell.settled();
    const before = shell.reads.length;
    shell.pause();
    await app.goTo('home');
    await expect.poll(() => shell.reads.length).toBeGreaterThan(before);
    await app.goTo(`asset/${idOf(4)}`);
    await shell.resume();
    await expect(page.locator('.detail-image img')).toBeVisible();
    // 首页排在最前面的是 5 号，离开时正在读它。
    expect(shell.reads.slice(before)).toEqual([5, 4].map((number) => `image-${idOf(number)}.txt`));
  });
});

test.describe('前一个操作还没有保存完', () => {
  test.use({ saved: { assets: TYPICAL } });

  test('新增页显示刚改的默认分类', async ({ app, shell }) => {
    await app.goTo('home-settings');
    shell.pause();
    await app.select('默认分类').selectOption({ label: '收藏品' });
    await app.goTo('new');
    await shell.resume();
    await expect(app.select('分类').locator('option:checked')).toHaveText('收藏品');
  });

  test('趋势图使用刚改的计算口径', async ({ app, shell }) => {
    await app.goTo('calculation');
    shell.pause();
    await app.option('总资产范围', '全部未卖出').click();
    await app.goTo('statistics');
    await shell.resume();
    // 相机 7000 + 沙发估值 2000 + 汽车 20000 + 已退役的手机 1000
    await expect(app.page.getByRole('slider', { name: '总资产' })).toHaveAttribute('aria-valuetext', /¥30,000\.00$/);
  });

  test('置顶后立刻编辑，保存后仍然置顶', async ({ app, shell }) => {
    await app.openAsset('沙发');
    shell.pause();
    await app.chooseFromMenu('置顶');
    await app.button('编辑').click();
    await app.field('名称').fill('新沙发');
    await shell.resume();
    await app.save();
    await expect(app.title).toHaveText('新沙发');
    await expect(app.page.locator('.detail-badges')).toContainText('置顶');
  });

  test('删除保存完之前已经返回，完成后不会再多返回一页', async ({ app, shell, page }) => {
    await page.evaluate(() => {
      const back = history.back.bind(history);
      history.back = () => {
        document.documentElement.dataset['backs'] = String(Number(document.documentElement.dataset['backs'] ?? 0) + 1);
        back();
      };
    });
    await app.goTo('archive');
    await app.page.getByRole('link', { name: '旧书桌' }).click();
    shell.pause();
    await app.chooseFromMenu('删除');
    await app.button('移到回收站').click();
    await app.pressSystemBack();
    await expect(app.title).toHaveText('归档');
    await shell.resume();
    await expect(app.content).toContainText('没有归档的物品');
    await expect(page.locator('html'), '只有用户自己的那一次').toHaveAttribute('data-backs', '1');
  });

  test('复制保存完之前已经返回，完成后不会跳到副本', async ({ app, shell }) => {
    await app.openAsset('沙发');
    shell.pause();
    await app.chooseFromMenu('复制');
    await app.pressSystemBack();
    await expect(app.title).toHaveText('资产');
    await shell.resume();
    await expect(app.tileNames.filter({ hasText: '沙发' })).toHaveCount(2);
    await expect(app.title).toHaveText('资产');
  });

  test('连续关闭两个首页模块，两个都关闭', async ({ app, shell }) => {
    await app.goTo('home-settings');
    shell.pause();
    await app.field('状态分布').click();
    await app.field('分类筛选').click();
    await shell.resume();
    await app.goTo('home');
    await expect(app.page.locator('.status-bar')).toHaveCount(0);
    await expect(app.page.getByRole('group', { name: '分类' })).toHaveCount(0);
  });

  test('连点两次“用了一次”，记两次', async ({ app, shell }) => {
    await app.openAsset('相机');
    shell.pause();
    await app.button('用了一次：相机').click();
    await app.button('用了一次：相机').click();
    await shell.resume();
    // 原来有 3 次。
    await expect(app.metric('使用次数')).toHaveText('5 次');
  });

  test('连点两次上移，移动两位', async ({ app, shell }) => {
    await app.goTo('categories');
    shell.pause();
    const moveUp = app.page.locator('.reorder-row', { hasText: '影音娱乐' }).getByRole('button', { name: '上移' });
    await moveUp.click();
    await moveUp.click();
    await shell.resume();
    await expect(app.page.locator('.reorder-row .row-text').nth(1)).toHaveText('影音娱乐');
  });

  const changeSettings = async (app: App) => {
    await app.goTo('appearance');
    await app.option('主题', '浅色').click();
    await app.goTo('home-settings');
    await app.select('默认分类').selectOption({ label: '收藏品' });
    await app.select('默认排序').selectOption({ label: '名称' });
    await app.goTo('calculation');
    await app.option('购入当天', '不计入').click();
    await app.option('总资产范围', '全部未卖出').click();
    await app.option('物品计价', '购入价格').click();
    await app.select('币种').selectOption('USD');
  };
  const changeAssets = async (app: App) => {
    await app.goTo(`asset/${idOf(1)}`);
    await app.button('用了一次：相机').click();
    await app.goTo(`asset/${idOf(2)}`);
    await app.chooseFromMenu('归档');
  };

  // 不逐个列举页面里的内容：无论哪个页面、用什么写法留下了旧数据，都会与重新打开时不同。
  // 设置和物品分开验证，否则其中一个的变化可能掩盖另一个没有更新。
  for (const route of ROUTES) {
    test(`${route.replace(/-0000-4000-8000-0+/, '…')} 保存后与重新打开时相同`, async ({ app, shell, page }) => {
      for (const change of [changeSettings, changeAssets]) {
        shell.pause();
        await change(app);
        await app.goTo(route);
        await shell.resume();
        const shown = await app.everythingShown();
        await page.reload();
        await expect(app.title).toBeVisible();
        await shell.settled();
        expect(shown, change.name).toBe(await app.everythingShown());
      }
    });
  }
});

test('新增后回到首页，再按一次返回就退出，不会停在重复的首页', async ({ app, page }) => {
  await app.add({ 名称: '相机', 购入价格: '100' });
  await app.add({ 名称: '镜头', 购入价格: '100' });
  await app.pressSystemBack();
  await expect(page).toHaveURL('about:blank');
});

test('切换标签页不留下返回记录，按一次返回就退出', async ({ app, page }) => {
  for (const name of ['心愿', '趋势', '设置', '资产', '设置']) {
    await page.getByRole('navigation').getByRole('link', { name }).click();
    await expect(app.title).toHaveText(name);
  }
  await app.pressSystemBack();
  await expect(page).toHaveURL('about:blank');
});

test('面板打开后，紧接着的按键落在面板里', async ({ app, page }) => {
  await app.goTo('new');
  await app.goTo('categories');
  await app.button('新增分类').click();
  await page.keyboard.press('Escape');
  await expect(app.sheet).toHaveCount(0);
  await expect(app.title).toHaveText('分类管理');
});
