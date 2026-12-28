import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { CostCalculator } from '../core/cost.ts';
import { today as currentDay, type Day } from '../core/day.ts';
import { DraftForm } from '../core/draft.ts';
import type { Category } from '../core/models.ts';
import { MoneyFormatter, numberStyleOf } from '../core/money.ts';
import { PortfolioCalculator } from '../core/portfolio.ts';
import type { LibraryState } from '../data/library-file.ts';
import type { Library } from '../data/library.ts';
import { categoryTitle } from '../i18n/titles.ts';
import { t } from '../i18n/index.ts';

/** 界面共用的数据、计算口径和操作。 */
export interface AppContext {
  readonly library: Library;
  readonly state: LibraryState;
  readonly today: Day;
  readonly portfolio: PortfolioCalculator;
  readonly calculator: CostCalculator;
  readonly money: MoneyFormatter;
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly notice: Notice | null;
  readonly showNotice: (notice: Notice | null) => void;
  /** 执行可能失败的操作，失败时弹出提示。返回是否成功。 */
  readonly perform: (action: () => Promise<unknown>) => Promise<boolean>;
}

export interface Notice {
  readonly title: string;
  readonly message?: string;
}

/** 按设备的数字习惯解析输入框。 */
export const form = new DraftForm(numberStyleOf(navigator.language));

const Context = createContext<AppContext | null>(null);
export const AppProvider = Context.Provider;

export function useApp(): AppContext {
  const app = useContext(Context);
  if (!app) throw new Error('useApp must be used inside AppProvider');
  return app;
}

export function categoryOf(app: AppContext, id: string | null): Category | undefined {
  return app.state.categories.find((category) => category.id === id);
}

export function useAppContext(library: Library, initialNotice: Notice | null): AppContext {
  const [state, setState] = useState(library.state);
  const [notice, showNotice] = useState(initialNotice);
  const today = useToday();
  useEffect(() => library.subscribe(() => setState(library.state)), [library]);

  const portfolio = new PortfolioCalculator(state.settings);
  return {
    library,
    state,
    today,
    portfolio,
    calculator: portfolio.cost,
    money: new MoneyFormatter(state.settings),
    categoryNames: new Map(state.categories.map((category) => [category.id, categoryTitle(category)])),
    notice,
    showNotice,
    perform: async (action) => {
      try {
        await action();
        return true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        showNotice({ title: t.error.title, message: t.error.saveFailed(reason) });
        return false;
      }
    },
  };
}

/** 跨过零点或回到前台后自动更新。 */
function useToday(): Day {
  const [day, setDay] = useState(currentDay);
  useEffect(() => {
    const refresh = () => setDay(currentDay());
    const timer = setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return day;
}

/** 读取物品图片，图片更换后自动重新读取。 */
export function useAssetImage(assetID: string): string | null {
  const { library, state } = useApp();
  const name = state.images.get(assetID);
  const [image, setImage] = useState<{ name: string; url: string | null } | null>(null);
  useEffect(() => {
    if (name === undefined) return;
    let isCurrent = true;
    library.image(assetID).then(
      (url) => isCurrent && setImage({ name, url }),
      () => isCurrent && setImage({ name, url: null }),
    );
    return () => void (isCurrent = false);
  }, [library, assetID, name]);
  return name !== undefined && image?.name === name ? image.url : null;
}
