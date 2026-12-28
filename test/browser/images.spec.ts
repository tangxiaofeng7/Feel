import type { Page } from '@playwright/test';
import { expect, test, type App } from './support/app.ts';

const PHOTO = 'test/browser/support/photo.jpg';

/** 图片的尺寸，以及透明像素所占的比例。 */
const inspect = (page: Page, url: string) => page.evaluate(async (source) => {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const pen = canvas.getContext('2d')!;
  pen.drawImage(image, 0, 0);
  const { data } = pen.getImageData(0, 0, image.width, image.height);
  const transparent = data.filter((value, index) => index % 4 === 3 && value < 10).length;
  return { width: image.width, height: image.height, transparent: transparent / (data.length / 4) };
}, url);

test.beforeEach(({ app }) => app.goTo('new'));

const picture = (app: App) => app.page.locator('.image-stage img');
const source = async (app: App) => (await picture(app).getAttribute('src'))!;
/** 执行一个处理图片的操作，等它完成。 */
async function process(app: App, start: () => Promise<unknown>): Promise<void> {
  await start();
  await expect(app.page.getByRole('status')).toBeVisible();
  await app.page.clock.runFor(100);
  await expect(app.page.getByRole('status')).toHaveCount(0);
}
const pick = (app: App, file: Parameters<ReturnType<App['field']>['setInputFiles']>[0]) =>
  process(app, () => app.field('从相册选择').setInputFiles(file));

test('选图、去背景、加白边、裁剪，保存后仍在', async ({ app, page }) => {
  await app.fill({ 名称: '带图', 购入价格: '1' });
  await pick(app, PHOTO);
  const original = await source(app);
  const { width, height } = await inspect(page, original);
  expect(Math.max(width, height)).toBeLessThanOrEqual(1200);

  await process(app, () => app.button('去除纯色背景').click());
  const cutout = await source(app);
  expect((await inspect(page, cutout)).transparent).toBeGreaterThan(0.3);

  await process(app, () => app.button('加贴纸白边').click());
  const outlined = await source(app);
  expect(outlined).not.toBe(cutout);
  await process(app, () => app.button('加贴纸白边').click());
  expect(await source(app), '重复点按不会叠加').toBe(outlined);

  await app.button('裁剪').click();
  const frame = page.locator('.crop-frame');
  const preview = frame.locator('img');
  await expect(preview).toBeVisible();
  // 不缩放时，图片较短的一边正好填满裁剪框。
  const { width: normal, height: tall } = (await preview.boundingBox())!;
  expect(Math.min(normal, tall)).toBeCloseTo((await frame.boundingBox())!.width, 0);
  await page.getByRole('slider', { name: '缩放' }).fill('2');
  await expect.poll(async () => (await preview.boundingBox())!.width / normal).toBeCloseTo(2, 1);
  const before = await preview.getAttribute('style');
  const box = (await frame.boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 130, { steps: 4 });
  await page.mouse.up();
  await expect(preview).not.toHaveAttribute('style', before!);
  await process(app, () => app.button('完成').click());
  const cropped = await source(app);
  const size = await inspect(page, cropped);
  expect(size.width).toBe(size.height);

  await app.save();
  await expect(app.tiles.locator('img')).toHaveAttribute('src', cropped);
  await page.reload();
  await expect(app.tiles.locator('img')).toHaveAttribute('src', cropped);

  await app.openAsset('带图');
  await app.button('编辑').click();
  await app.button('移除图片').click();
  await expect(picture(app)).toHaveCount(0);
  await app.button('还原图片').click();
  await expect(picture(app)).toHaveAttribute('src', cropped);
  await app.button('移除图片').click();
  await app.save();
  await expect(app.title).toHaveText('带图');
  await expect(page.locator('.detail-image img')).toHaveCount(0);
});

test('无法识别的图片有提示', async ({ app }) => {
  await pick(app, { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') });
  await expect(app.sheet).toContainText('无法处理这张图片');
});

test('背景杂乱时提示并保留原图', async ({ app, page }) => {
  // 200×200 的棋盘格，四边没有统一的颜色。
  const checkered = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 200, height: 200 });
    const pen = canvas.getContext('2d')!;
    for (let index = 0; index < 400; index += 1) {
      pen.fillStyle = (index + Math.floor(index / 20)) % 2 ? '#000' : '#f50';
      pen.fillRect((index % 20) * 10, Math.floor(index / 20) * 10, 10, 10);
    }
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await pick(app, { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from(checkered, 'base64') });
  const original = await source(app);
  await process(app, () => app.button('去除纯色背景').click());
  await expect(app.sheet).toContainText('背景不够干净');
  expect(await source(app)).toBe(original);
});
