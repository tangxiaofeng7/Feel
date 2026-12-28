import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeBrowser, rendered, runHook } from './support.ts';

type Router = typeof import('../../src/app/router.ts');
let loaded = 0;

/** 每个测试使用新的浏览器和新的路由，互不影响。 */
async function open(hash = '', visited = 0): Promise<{ browser: FakeBrowser; router: Router; page: () => string }> {
  const browser = new FakeBrowser(hash, visited);
  Object.assign(globalThis, { window: browser, location: browser.location, history: browser.history });
  loaded += 1;
  const router = await import(`../../src/app/router.ts?${loaded}`) as Router;
  const { results } = runHook(router.useRoute);
  const page = () => {
    const { page: name, param } = results.at(-1)!;
    return param === null ? name : `${name}/${param}`;
  };
  return { browser, router, page };
}
/** 等待异步的 hashchange 和随后的渲染。 */
const settled = async () => {
  for (let round = 0; round < 4; round += 1) await rendered();
};

test('从网址得到页面和参数，没有时为首页', async () => {
  for (const [hash, expected] of [['', 'home'], ['#/', 'home'], ['#/settings', 'settings'], ['#/asset/ID', 'asset/ID']] as const) {
    assert.equal((await open(hash)).page(), expected, hash);
  }
  const { router } = await open();
  assert.deepEqual([router.hrefTo('home'), router.hrefTo('asset', 'ID')], ['#/home', '#/asset/ID']);
});

test('有未保存的修改时拦住离开，网址恢复原样；确认后可以离开', async () => {
  const { browser, router, page } = await open('#/home');
  browser.location.hash = '#/new';
  await settled();
  let asked = 0;
  const { stop } = runHook(() => {
    router.useLeaveGuard(() => {
      asked += 1;
      return false;
    });
    return router.useNavigation();
  });
  const { results } = runHook(router.useNavigation);

  browser.history.back();
  await settled();
  assert.deepEqual([page(), browser.location.hash, asked], ['new', '#/new', 1]);

  results.at(-1)!.leave();
  await settled();
  assert.deepEqual([page(), browser.location.hash, asked], ['home', '#/home', 1], '不再询问');
  stop();
});

test('确认离开只管一次，下一个页面仍会询问', async () => {
  const { browser, router, page } = await open('#/home');
  const { results } = runHook(router.useNavigation);
  browser.location.hash = '#/new';
  await settled();
  results.at(-1)!.leave();
  await settled();
  browser.location.hash = '#/edit/ID';
  await settled();
  const { stop } = runHook(() => router.useLeaveGuard(() => false));
  browser.history.back();
  await settled();
  assert.equal(page(), 'edit/ID');
  stop();
});

test('渲染之后拦截函数立即更新，看到的是最新的内容', async () => {
  const { browser, router, page } = await open('#/home');
  browser.location.hash = '#/new';
  await settled();
  // 只运行微任务，不等画面绘制：useEffect 在这时还没有执行。
  const { stop } = runHook(() => router.useLeaveGuard(() => false));
  await Promise.resolve();
  browser.location.hash = '#/home';
  browser.dispatchEvent(new Event('hashchange'));
  await settled();
  assert.equal(page(), 'new');
  stop();
});

test('没有上一页时，返回改为前往指定页面；之前访问过别的网页也不会离开 App', async () => {
  for (const visited of [0, 3]) {
    const { browser, router, page } = await open('#/new-wish', visited);
    const { results } = runHook(router.useNavigation);
    results.at(-1)!.goBack('wishlist');
    await settled();
    assert.deepEqual([page(), browser.location.hash, browser.history.length], ['wishlist', '#/wishlist', visited + 1]);
  }
});

test('切换标签页不增加返回记录，之后仍能正确返回', async () => {
  const { browser, router, page } = await open('#/home', 1);
  const { results } = runHook(router.useNavigation);
  results.at(-1)!.replaceRoute('settings');
  await settled();
  results.at(-1)!.navigate('trash');
  await settled();
  assert.equal(browser.history.length, 3);
  results.at(-1)!.goBack();
  await settled();
  assert.equal(page(), 'settings');
  results.at(-1)!.goBack();
  await settled();
  assert.equal(page(), 'home', '前面是别的网页，因此前往首页');
});

test('已经离开的页面不能再跳转', async () => {
  const { browser, router, page } = await open('#/home');
  const { results } = runHook(router.useNavigation);
  browser.location.hash = '#/asset/ID';
  await settled();
  const old = results.at(-1)!;
  browser.location.hash = '#/settings';
  await settled();
  old.goBack();
  old.leave();
  old.replaceRoute('trash');
  old.navigate('trash');
  await settled();
  assert.equal(page(), 'settings');
  results.at(-1)!.navigate('trash');
  await settled();
  assert.equal(page(), 'trash');
});
