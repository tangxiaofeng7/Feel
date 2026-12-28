import { expect } from '@playwright/test';
import { createExpense, createUsage, presetCategoryId, PRESET_CATEGORIES, type Category } from '../../../src/core/models.ts';
import type { Messages } from '../../../src/i18n/index.ts';
import type { App } from './app.ts';
import { asset, day, dec, idOf, ROUTES, type SavedData } from './data.ts';

// 用来撑破布局的数据：超长名称、超长标签、最大金额和全部分类。普通数据看不出布局问题。

const LONG = '一个名字特别特别长的物品用来检查换行会不会撑破布局包括各种窄小的屏幕';
const UNBROKEN = 'Supercalifragilisticexpialidocious_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789';
const MAX = '999999999999.99';

const CATEGORIES: readonly Category[] = [
  ...PRESET_CATEGORIES,
  ...[LONG, UNBROKEN, '乐器'].map((name, index) => ({
    id: idOf(900 + index), name, symbol: 'guitar', colorHex: 'FF9F45', sortOrder: 9 + index, presetKey: null,
  })),
];

export const EXTREME: SavedData = {
  categories: CATEGORIES,
  assets: [
    asset(1, LONG, MAX, '2001-01-01', {
      costMode: 'perUse', initialUsageCount: 1_000_000, targetUnitCost: dec('0.01'), categoryID: idOf(900),
      currentValuation: dec(MAX), isPinned: true, isSample: true, note: `${UNBROKEN}\n${LONG}`,
      tags: ['很长的标签'.repeat(8), 'LongTagWithoutSpaces'.repeat(4), '短'],
      usage: Array.from({ length: 6 }, (_, index) =>
        createUsage({ id: idOf(200 + index), day: day('2026-01-01'), count: 1_000_000, note: UNBROKEN })),
      expenses: [
        createExpense({ id: idOf(101), amount: dec(MAX), day: day('2026-12-28'), kind: 'maintenance', note: UNBROKEN }),
        createExpense({ id: idOf(102), amount: dec('1'), day: day('2026-12-28'), isIncludedInCost: false }),
      ],
    }),
    asset(2, UNBROKEN, MAX, '2026-12-28', { targetUnitCost: dec('0.0001'), categoryID: idOf(901) }),
    asset(3, LONG, MAX, '2020-01-01', {
      status: 'sold', retiredDay: day('2020-02-01'), soldDay: day('2020-03-01'), soldPrice: dec(MAX), targetUnitCost: dec('5'),
    }),
    asset(4, '普通', '1000', '2020-01-01', {
      status: 'retired', retiredDay: day('2020-02-01'), categoryID: presetCategoryId('entertainment'),
    }),
    asset(5, UNBROKEN, MAX, '2020-01-01', {
      costMode: 'perDistance', currentMileage: dec('1234567.8'), targetUnitCost: dec('0.0001'), categoryID: presetCategoryId('digital'),
    }),
    asset(6, LONG, MAX, '2020-01-01', { status: 'wishlist', targetUnitCost: dec('0.0001'), expectedYears: dec('100') }),
    asset(7, UNBROKEN, MAX, '2020-01-01', { isArchived: true }),
    asset(8, UNBROKEN, MAX, '2020-01-01', { deletedAt: '2026-12-20T00:00:00.000Z' }),
  ],
};

export interface Screen {
  readonly name: string;
  readonly open: (app: App, t: Messages) => Promise<void>;
  /** 检查完之后怎样才能去别的页面。默认关闭所有面板。 */
  readonly close?: (app: App) => Promise<void>;
}

const sheet = (name: string, route: string, open: (app: App, t: Messages) => Promise<void>): Screen => ({
  name,
  open: async (app, t) => {
    await app.goTo(route);
    await open(app, t);
    await expect(app.sheet).toBeVisible();
  },
});
/** 留下了未保存的修改，会拦住离开。 */
const restart = (app: App) => app.restart();
const inMenu = (choose: (t: Messages) => string) => async (app: App, t: Messages) => {
  await app.button(t.common.more).click();
  await app.sheet.getByRole('button', { name: choose(t), exact: true }).click();
};
const click = (...names: ((t: Messages) => string)[]) => async (app: App, t: Messages) => {
  for (const name of names) await app.page.getByRole('button', { name: name(t), exact: true }).last().click();
};
const chooseFile = async (app: App, name: string, text: string) =>
  app.page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
const exportBackup = async (app: App, t: Messages): Promise<string> => {
  await app.button(t.backup.exportJSON).click();
  await expect.poll(() => app.shell.exports.length).toBeGreaterThan(0);
  return app.shell.exports.at(-1)!.text;
};

/** 全部页面和全部弹出面板。 */
export const SCREENS: readonly Screen[] = [
  ...ROUTES.map((route) => ({ name: route.replace(/-0000-4000-8000-0+/, '…'), open: (app: App) => app.goTo(route) })),
  {
    name: '校验提示',
    open: async (app, t) => {
      await app.goTo('new');
      await app.button(t.common.save).click();
      await expect(app.page.getByRole('alert')).toBeVisible();
    },
  },
  sheet('排序', 'home', (app) => app.page.locator('.sort-button').click()),
  sheet('更多', `asset/${idOf(1)}`, click((t) => t.common.more)),
  sheet('退役', `asset/${idOf(1)}`, click((t) => t.detail.retire)),
  sheet('卖出', `asset/${idOf(1)}`, click((t) => t.detail.sell)),
  sheet('补记使用', `asset/${idOf(1)}`, click((t) => t.usage.add)),
  sheet('添加费用', `asset/${idOf(1)}`, click((t) => t.expense.add)),
  sheet('编辑费用', `asset/${idOf(1)}`, (app) => app.page.locator('button.row').first().click()),
  sheet('删除物品', `asset/${idOf(1)}`, inMenu((t) => t.common.delete)),
  sheet('购入心愿', `asset/${idOf(6)}`, click((t) => t.wish.convert)),
  {
    ...sheet('放弃修改', 'new', async (app, t) => {
      await app.page.locator('textarea').fill('x');
      await app.button(t.common.back).click();
    }),
    close: restart,
  },
  sheet('新增分类', 'categories', click((t) => t.category.add)),
  sheet('编辑分类', 'categories', (app) => app.page.locator('button.row').nth(9).click()),
  sheet('删除分类', 'categories', async (app, t) => {
    await app.page.locator('button.row').nth(9).click();
    await app.sheet.getByRole('button', { name: t.common.delete, exact: true }).click();
  }),
  sheet('永久删除', 'trash', click((t) => t.trash.deleteForever)),
  sheet('清空数据', 'backup', click((t) => t.backup.erase)),
  sheet('再次确认清空', 'backup', click((t) => t.backup.erase, (t) => t.backup.eraseContinue)),
  sheet('删除示例', 'backup', (app, t) => app.button(t.sample.deleteAction(1)).click()),
  sheet('错误提示', 'backup', (app) => chooseFile(app, 'x.json', 'not json')),
  {
    name: '正在导出',
    open: async (app, t) => {
      await app.goTo('backup');
      app.shell.pause();
      await app.button(t.backup.exportJSON).click();
      await expect(app.content).toContainText(t.common.loading);
    },
    close: (app) => app.shell.resume(),
  },
  sheet('导入预览', 'backup', async (app, t) => chooseFile(app, 'backup.json', await exportBackup(app, t))),
  sheet('覆盖导入', 'backup', async (app, t) => {
    await chooseFile(app, 'backup.json', await exportBackup(app, t));
    await app.sheet.getByRole('button', { name: t.backup.replace, exact: true }).click();
  }),
  {
    ...sheet('裁剪', 'new', async (app, t) => {
      await app.page.locator('input[type=file]').first().setInputFiles('test/browser/support/photo.jpg');
      await app.page.clock.runFor(100);
      await app.button(t.image.crop).click();
      await expect(app.page.locator('.crop-frame img')).toBeVisible();
    }),
    close: restart,
  },
];
