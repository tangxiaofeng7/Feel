import type { Page } from '@playwright/test';
import { en } from '../../src/i18n/en.ts';
import type { Messages } from '../../src/i18n/index.ts';
import { zh } from '../../src/i18n/zh.ts';
import { expect, test, type App } from './support/app.ts';
import { auditAccessibility, auditLayout } from './support/audit.ts';
import { EXTREME, SCREENS } from './support/screens.ts';

const LANGUAGES = { 'zh-CN': zh, 'en-US': en } as const;
/** 小屏手机、普通手机、平板、电脑。 */
const SIZES = [
  { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1440, height: 900 },
];

/** 逐个打开全部页面和面板，把每一处的问题都列出来。 */
async function auditEveryScreen(app: App, t: Messages, audit: (page: Page) => Promise<string[]>): Promise<void> {
  for (const { name, open, leavesChanges } of SCREENS) {
    await test.step(name, async () => {
      await open(app, t);
      expect.soft(await audit(app.page), name).toEqual([]);
      if (leavesChanges) await app.restart();
      else await app.closeSheets();
    });
  }
}

for (const [locale, t] of Object.entries(LANGUAGES)) {
  test.describe(`极端数据 ${locale}`, () => {
    test.describe.configure({ timeout: 90_000 });
    test.use({ locale, saved: EXTREME });

    for (const viewport of SIZES) {
      test.describe(() => {
        test.use({ viewport });
        test(`${viewport.width} 宽时文字不溢出、不重叠、不被挤压`, ({ app }) => auditEveryScreen(app, t, auditLayout));
      });
      test.describe(() => {
        const settings = { layout: 'list', density: 'compact', cardStyle: 'plain', currencyCode: 'TWD' } as const;
        test.use({ viewport, saved: { ...EXTREME, settings } });
        test(`${viewport.width} 宽的列表布局和紧凑密度`, async ({ app }) => {
          expect(await auditLayout(app.page)).toEqual([]);
        });
      });
    }

    // 都用最小的屏幕。文字变大或变宽后换行很多是正常的，只检查有没有超出屏幕，或者被挤得看不到。
    const STYLES = {
      两倍字号: ':root { font-size: 200% }',
      // iPhone 的数字比 Windows 的宽。拉开字距来模拟，结果不受本机装了哪些字体影响。
      较宽的字体: '* { letter-spacing: 0.08em !important }',
    };
    for (const [name, content] of Object.entries(STYLES)) {
      test.describe(() => {
        test.use({ viewport: SIZES[0]! });
        test(`${name}时内容仍在屏幕内`, ({ app }) => auditEveryScreen(app, t, async (page) => {
          await page.addStyleTag({ content });
          return (await auditLayout(page)).filter((problem) => /溢出|超出|断开|太窄：|太短/.test(problem));
        }));
      });
    }

    for (const theme of ['dark', 'light'] as const) {
      test.describe(() => {
        test.use({ saved: { ...EXTREME, settings: { theme } } });
        test(`${theme} 主题没有无障碍问题`, ({ app }) => auditEveryScreen(app, t, auditAccessibility));
      });
    }
  });
}
