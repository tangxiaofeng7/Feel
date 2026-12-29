import { useLayoutEffect } from 'preact/hooks';
import type { Library } from '../data/library.ts';
import { t } from '../i18n/index.ts';
import { BackupPage } from '../pages/backup.tsx';
import { ArchivePage, CategoriesPage, ReorderPage, TrashPage } from '../pages/collections.tsx';
import { DetailPage } from '../pages/detail.tsx';
import { EditorPage } from '../pages/editor.tsx';
import { HomePage } from '../pages/home.tsx';
import { AppearancePage, CalculationPage, HomeSettingsPage, SettingsPage } from '../pages/settings.tsx';
import { StatisticsPage } from '../pages/statistics.tsx';
import { WishlistPage } from '../pages/wishlist.tsx';
import { reportAppearance } from '../platform/host.ts';
import { Sheet } from '../ui/basics.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import type { AppSettings } from '../core/settings.ts';
import { AppProvider, useApp, useAppContext, type Notice } from './context.ts';
import { hrefTo, TABS, useNavigation, useRoute, type Route, type Tab } from './router.ts';
import { useStore, type Store } from './store.ts';

export function App({ library, initialNotice }: { library: Library; initialNotice: Notice | null }) {
  const app = useAppContext(library, initialNotice);
  const route = useRoute();
  const tab = TABS.find((name) => name === route.page);
  useAppearance(app.state.settings);
  // 这时新页面的内容已经放好，够长了。
  useLayoutEffect(() => window.scrollTo(0, route.top), [route]);
  return (
    <AppProvider value={app}>
      <CurrentPage key={`${route.page}/${route.param}`} route={route} />
      {tab && <TabBar current={tab} />}
      {app.notice && (
        <Sheet title={app.notice.title} onClose={() => app.showNotice(null)}>
          {app.notice.message && <p class="muted">{app.notice.message}</p>}
          <button type="button" class="button is-primary" onClick={() => app.showNotice(null)}>{t.common.ok}</button>
        </Sheet>
      )}
    </AppProvider>
  );
}

function CurrentPage({ route: { page, param } }: { route: Route }) {
  const { state: { assets } } = useApp();
  switch (page) {
    case 'wishlist': return <WishlistPage />;
    case 'statistics': return <StatisticsPage />;
    case 'settings': return <SettingsPage />;
    case 'appearance': return <AppearancePage />;
    case 'home-settings': return <HomeSettingsPage />;
    case 'calculation': return <CalculationPage />;
    case 'categories': return <CategoriesPage />;
    case 'reorder': return <ReorderPage />;
    case 'backup': return <BackupPage />;
    case 'archive': return <ArchivePage />;
    case 'trash': return <TrashPage />;
    case 'new': return <EditorPage />;
    case 'new-wish': return <EditorPage isWish />;
    case 'asset': return <DetailPage id={param ?? ''} />;
    case 'edit': {
      const source = assets.find((asset) => asset.id === param);
      return source ? <EditorPage source={source} /> : <DetailPage id={param ?? ''} />;
    }
    default: return <HomePage />;
  }
}

const TAB_ICONS: Record<Tab, IconName> = { home: 'home', wishlist: 'wish', statistics: 'trend', settings: 'settings' };

function TabBar({ current }: { current: Tab }) {
  const { replaceRoute } = useNavigation();
  return (
    <nav class="tab-bar">
      {TABS.map((tab) => (
        <a
          key={tab} href={hrefTo(tab)} aria-current={tab === current ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault();
            replaceRoute(tab);
          }}
        >
          <Icon name={TAB_ICONS[tab]} size={22} />
          <span>{t.tab[tab]}</span>
        </a>
      ))}
    </nav>
  );
}

const darkScheme = matchMedia('(prefers-color-scheme: dark)');
/** 系统当前是否使用深色模式。 */
const systemDarkness: Store<boolean> = {
  get state() {
    return darkScheme.matches;
  },
  subscribe(listener) {
    darkScheme.addEventListener('change', listener);
    return () => darkScheme.removeEventListener('change', listener);
  },
};

/** 把外观偏好写到根元素上，由 CSS 负责具体样式。 */
function useAppearance({ theme, accent, density }: AppSettings): void {
  const isSystemDark = useStore(systemDarkness);
  const isDark = theme === 'system' ? isSystemDark : theme === 'dark';
  useLayoutEffect(() => {
    Object.assign(document.documentElement.dataset, { theme: isDark ? 'dark' : 'light', accent, density });
  }, [isDark, accent, density]);
  useLayoutEffect(() => reportAppearance(isDark), [isDark]);
}
