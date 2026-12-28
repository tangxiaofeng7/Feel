import { defineConfig } from '@playwright/test';

/** 直接使用系统里的浏览器，不需要下载。可用环境变量 FEEL_BROWSER 指定 chrome 或 msedge。 */
const channel = process.env['FEEL_BROWSER'] ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const isCI = process.env['CI'] !== undefined;

export default defineConfig({
  outputDir: '../../build/browser',
  fullyParallel: true,
  // CI 的机器只做这一件事，用满全部处理器。
  workers: isCI ? '100%' : '50%',
  forbidOnly: isCI,
  // 时好时坏说明测试或界面有问题，要找出原因，不能靠重试掩盖。
  retries: 0,
  reporter: isCI ? [['github'], ['list']] : 'list',
  // 只影响失败时等多久。机器繁忙时也要留出余量。
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    channel,
    actionTimeout: 10_000,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
  },
});
