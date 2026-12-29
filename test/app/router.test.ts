import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeBrowser, rendered, runHook } from './support.ts';

type Router = typeof import('../../src/app/router.ts');
let loaded = 0;

/** 每个测试使用新的浏览器和新的路由，互不影响。 */
async function open(hash = '', visited = 0): Promise<{
  browser: FakeBrowser; router: Router; page: () => string; top: () => number;
}> {
  const browser = new FakeBrowser(hash, visited);
  Object.assign(globalThis, { window: browser, location: browser.location, history: browser.history });
  loaded += 1;
  const router = await import(`../../src/app/router.ts?${loaded}`) as Router;
  const { results } = runHook(router.useRoute);
  const page = () => {
    const { page: name, param } = results.at(-1)!;
    return param === null ? name : `${name}/${param}`;
  };
  return { browser, router, page, top: () => results.at(-1)!.top };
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

test('返回和前进时回到离开前的位置，新打开的页面和切换标签页从顶部开始', async () => {
  const { browser, router, page, top } = await open('#/home');
  const { results } = runHook(router.useNavigation);
  const navigation = () => results.at(-1)!;
  // 依次是：滚动到哪里，怎样离开，到了哪一页，从哪里开始显示。
  for (const [scrollY, go, ...expected] of [
    [900, () => navigation().navigate('asset', 'A'), 'asset/A', 0],
    [50, () => navigation().navigate('edit', 'A'), 'edit/A', 0],
    [20, () => browser.history.back(), 'asset/A', 50],
    [50, () => browser.history.forward(), 'edit/A', 20],
    [20, () => browser.history.back(), 'asset/A', 50],
    [50, () => browser.history.back(), 'home', 900],
    [900, () => navigation().navigate('asset', 'B'), 'asset/B', 0],
    [70, () => browser.history.back(), 'home', 900],
    [900, () => navigation().replaceRoute('settings'), 'settings', 0],
  ] as const) {
    browser.scrollY = scrollY;
    go();
    await settled();
    assert.deepEqual([page(), top()], expected);
  }
});

test('离开时可以让上一页从顶部开始', async () => {
  const { browser, router, page, top } = await open('#/home');
  const { results } = runHook(router.useNavigation);
  browser.scrollY = 900;
  results.at(-1)!.navigate('new');
  await settled();
  results.at(-1)!.leave('home', { startsAtTop: true });
  await settled();
  assert.deepEqual([page(), top()], ['home', 0]);
});

test('每个页面都不让浏览器自己恢复滚动位置', async () => {
  const { browser, router } = await open('#/home');
  const { results } = runHook(router.useNavigation);
  const modes = [browser.history.scrollRestoration];
  results.at(-1)!.navigate('asset', 'ID');
  await settled();
  modes.push(browser.history.scrollRestoration);
  results.at(-1)!.replaceRoute('settings');
  await settled();
  modes.push(browser.history.scrollRestoration);
  assert.deepEqual(modes, ['manual', 'manual', 'manual']);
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
