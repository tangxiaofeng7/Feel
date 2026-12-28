import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

/**
 * 直接使用系统里的浏览器，不需要下载。与 CI 一样用 Chrome，Windows 上没有安装时用自带的 Edge。
 * 可用环境变量 FEEL_BROWSER 指定 chrome 或 msedge。
 */
const hasChrome = process.platform !== 'win32' || ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']
  .some((folder) => existsSync(`${process.env[folder]}/Google/Chrome/Application/chrome.exe`));
const channel = process.env['FEEL_BROWSER'] ?? (hasChrome ? 'chrome' : 'msedge');
const isCI = process.env['CI'] !== undefined;
/** 只影响失败时等多久。自己的电脑可能很忙，几个 Edge 同时启动时，同步账号还会让页面停住十几秒。 */
const patience = isCI ? 10_000 : 30_000;

export default defineConfig({
  outputDir: '../../build/browser',
  fullyParallel: true,
  // CI 的机器只做这一件事，用满全部处理器。
  workers: isCI ? '100%' : '50%',
  forbidOnly: isCI,
  // 时好时坏说明测试或界面有问题，要找出原因，不能靠重试掩盖。
  retries: 0,
  reporter: isCI ? [['github'], ['list']] : 'list',
  timeout: 60_000,
  expect: { timeout: patience },
  use: {
    channel,
    actionTimeout: patience,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 390, height: 844 },
    screenshot: 'only-on-failure',
  },
});
