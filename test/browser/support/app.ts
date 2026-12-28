import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { store, type SavedData } from './data.ts';
import { ORIGIN, Shell } from './shell.ts';

/** 测试里的“现在”。预期结果都按这一天手算。 */
export const NOW = '2026-12-28T10:00:00+08:00';

/** 新增物品时填写的内容，键是界面上的标签。 */
export interface Entry {
  readonly 名称: string;
  readonly 购入价格?: string;
  readonly 购入日期?: string;
  readonly 当前估值?: string;
  readonly 预计价格?: string;
  readonly 预计使用年限?: string;
  readonly 状态?: '服役中' | '已退役' | '已卖出';
  readonly 卖出前已退役?: boolean;
  readonly 退役日期?: string;
  readonly 卖出日期?: string;
  readonly 卖出价格?: string;
  readonly 成本模式?: '按天' | '按次' | '里程（实验）';
  readonly 已使用次数?: string;
  readonly '当前里程（公里）'?: string;
  /** 目标日均、单次或每公里成本，取决于成本模式。 */
  readonly 目标?: string;
  readonly 分类?: string;
  readonly 标签?: readonly string[];
  readonly 备注?: string;
}

/** 按用户看到的文字操作界面。 */
export class App {
  readonly page: Page;
  readonly shell: Shell;

  constructor(page: Page, shell: Shell) {
    this.page = page;
    this.shell = shell;
  }

  // 定位

  get title(): Locator {
    return this.page.getByRole('heading', { level: 1 });
  }

  get content(): Locator {
    return this.page.getByRole('main');
  }

  /** 最上层的弹出面板。 */
  get sheet(): Locator {
    return this.page.locator('dialog[open]').last();
  }

  get tiles(): Locator {
    return this.page.locator('.tile');
  }

  get tileNames(): Locator {
    return this.page.locator('.tile-name');
  }

  button(name: string): Locator {
    return this.page.getByRole('button', { name, exact: true });
  }

  field(label: string): Locator {
    return this.page.getByLabel(label, { exact: true });
  }

  select(label: string): Locator {
    return this.page.getByRole('combobox', { name: label, exact: true });
  }

  card(title: string): Locator {
    return this.page.locator('.card', { has: this.page.getByRole('heading', { name: title, exact: true }) });
  }

  /** “标签 …… 数值”一行里的数值。 */
  value(label: string): Locator {
    return this.page.locator('.value-row', { has: this.page.getByText(label, { exact: true }) }).locator('.value');
  }

  /** 小标题下面的大数字。 */
  metric(label: string): Locator {
    return this.page.locator('.metric', { has: this.page.getByText(label, { exact: true }) }).locator('strong');
  }

  /** 并排显示的选项。 */
  option(group: string, name: string): Locator {
    return this.page.getByRole('group', { name: group, exact: true }).getByText(name, { exact: true });
  }

  /** 页面上能看到的全部内容，包括输入框里的值和图表的读数。 */
  everythingShown(): Promise<string> {
    return this.page.evaluate(() => {
      const values = [...document.querySelectorAll<HTMLInputElement>('input, select, textarea')].map((input) =>
        (/checkbox|radio/.test(input.type) ? String(input.checked) : input.value));
      const charts = [...document.querySelectorAll('[aria-valuetext]')].map((chart) => chart.getAttribute('aria-valuetext'));
      const pressed = [...document.querySelectorAll('[aria-pressed]')].map((button) => button.getAttribute('aria-pressed'));
      const { theme, accent, density } = document.documentElement.dataset;
      return [document.body.innerText, values, charts, pressed, theme, accent, density].join('\n');
    });
  }

  // 操作

  /** 直接改变网址来切换页面。返回时新页面已经渲染，不需要再等待。 */
  async goTo(route: string): Promise<void> {
    await this.page.evaluate((hash) => {
      if ((location.hash || '#/home') === hash) return undefined;
      return new Promise<void>((resolve) => {
        window.addEventListener('hashchange', () => resolve(), { once: true });
        location.hash = hash;
      });
    }, `#/${route}`);
  }

  /** 系统返回键或返回手势，处理顺序与三个外壳相同。 */
  async pressSystemBack(): Promise<void> {
    await this.page.evaluate(() => {
      if (!window.feelBack?.()) history.back();
    }).catch((error: unknown) => {
      // 已经退出 App，页面不在了。
      if (!String(error).includes('context was destroyed')) throw error;
    });
  }

  async save(): Promise<void> {
    await this.page.getByRole('banner').getByRole('button', { name: '保存' }).click();
  }

  async fill({ 状态, 卖出前已退役, 成本模式, 目标, 分类, 标签 = [], ...fields }: Partial<Entry>): Promise<void> {
    if (状态) await this.option('状态', 状态).click();
    if (卖出前已退役) await this.field('卖出前已退役').check();
    if (成本模式) await this.option('成本模式', 成本模式).click();
    for (const [label, text] of Object.entries(fields)) await this.field(label).fill(text);
    if (目标) await this.page.getByLabel(/^目标/).fill(目标);
    if (分类) await this.select('分类').selectOption({ label: 分类 });
    for (const tag of 标签) {
      await this.field('标签').fill(tag);
      await this.field('标签').press('Enter');
    }
  }

  /** 从首页新增物品；填了“预计价格”时从心愿页新增心愿。 */
  async add(entry: Entry): Promise<void> {
    const isWish = entry.预计价格 !== undefined;
    await this.goTo(isWish ? 'wishlist' : 'home');
    await this.page.getByRole('link', { name: isWish ? '添加心愿' : '添加物品', exact: true }).first().click();
    await this.fill(entry);
    await this.save();
    await expect(this.page.locator('.tile, .wish').filter({ hasText: entry.名称 })).toBeVisible();
    // 时钟是停住的。过一秒再继续，让创建时间有先后。
    await this.page.clock.runFor(1000);
  }

  /** 从首页打开物品详情。 */
  async openAsset(name: string): Promise<void> {
    await this.goTo('home');
    await this.page.getByRole('link', { name }).click();
    await expect(this.title).toHaveText(name);
  }

  /** 重新打开 App，已保存的数据仍在。 */
  async restart(): Promise<void> {
    await this.page.goto('about:blank');
    await this.page.goto(`${ORIGIN}/index.html`);
    await expect(this.title).toBeVisible();
  }

  /** 用系统返回键关闭所有面板。 */
  async closeSheets(): Promise<void> {
    await this.page.evaluate(async () => {
      // 每次关闭一个，等界面更新后再关下一个。最多同时有两个：页面上的面板和提示。
      for (let count = 0; count < 2 && window.feelBack?.(); count += 1) await Promise.resolve();
    });
    await expect(this.sheet).toHaveCount(0);
  }

  async chooseFromMenu(name: string): Promise<void> {
    await this.button('更多').click();
    await this.sheet.getByRole('button', { name, exact: true }).click();
  }
}

/**
 * 浏览器会悄悄忽略无效的内联样式，例如没有单位的 width（Preact 11 不会自动加 px）。
 * 在网页里改为输出错误，于是任何一个测试遇到都会失败。
 */
function reportInvalidStyles(): void {
  // 无效的值不会改变原来的样式，要在空白的元素上试一次才看得出来。
  const probe = document.createElement('div').style as unknown as Record<string, unknown>;
  const { get } = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'style')!;
  Object.defineProperty(HTMLElement.prototype, 'style', {
    get(this: HTMLElement) {
      return new Proxy(get!.call(this) as Record<string, unknown> & object, {
        get: (style, key: string) => {
          const value = style[key];
          return typeof value === 'function' ? value.bind(style) as unknown : value;
        },
        set: (style, key: string, value: unknown) => {
          style[key] = value;
          probe[key] = '';
          probe[key] = value;
          if (value !== '' && probe[key] === '') console.error(`无效的样式 ${key}: ${String(value)}`);
          return true;
        },
      });
    },
  });
}

interface Fixtures {
  /** 打开 App 之前已经保存的数据，默认没有。 */
  readonly saved: SavedData | null;
  /** 已经打开首页的 App，运行在模拟的手机外壳里。 */
  readonly app: App;
  /** 打开 App 之前可以先放入文件。 */
  readonly shell: Shell;
  /** 收集报错、警告和联网请求，测试结束时必须为空。 */
  readonly problems: string[];
}

export const test = base.extend<Fixtures>({
  saved: [null, { option: true }],
  // 停住时钟，只有测试主动推进时才会触发定时器和 requestAnimationFrame。
  // useEffect 因此永远等不到绘制，凡是依赖它的功能都会稳定失败，而不是偶尔失败。
  page: async ({ page }, use) => {
    // 装好之后时钟会先走起来，只能停在将来的时刻。提前一小时，机器再慢也不会错过。
    await page.clock.install({ time: new Date(Date.parse(NOW) - 3_600_000) });
    await page.clock.pauseAt(new Date(NOW));
    await page.addInitScript(reportInvalidStyles);
    await use(page);
  },
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) problems.push(message.text());
    });
    page.on('request', (request) => {
      if (!/^(data|blob|file):/.test(request.url()) && !request.url().startsWith(ORIGIN)) {
        problems.push(`联网请求：${request.url()}`);
      }
    });
    await use(problems);
    expect(problems, '不应该有报错、警告或联网请求').toEqual([]);
  },
  shell: async ({ page }, use) => {
    const shell = new Shell(page);
    await shell.install();
    await use(shell);
  },
  app: async ({ page, shell, problems, saved }, use) => {
    void problems;
    if (saved) store(shell, saved);
    const app = new App(page, shell);
    await page.goto(`${ORIGIN}/index.html`);
    await expect(app.title).toBeVisible();
    await use(app);
  },
});

export { expect };
