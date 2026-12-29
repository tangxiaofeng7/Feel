import { createContext } from 'preact';
import { useContext, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { BackupError } from '../core/backup.ts';
import type { CostCalculator } from '../core/cost.ts';
import { today as currentDay, type Day } from '../core/day.ts';
import { DraftForm } from '../core/draft.ts';
import type { Category } from '../core/models.ts';
import { MoneyFormatter, numberStyleOf } from '../core/money.ts';
import { PortfolioCalculator } from '../core/portfolio.ts';
import { ChangedElsewhereError } from '../data/files.ts';
import type { LibraryState } from '../data/library-file.ts';
import { MissingItemError, type Library } from '../data/library.ts';
import { backupProblemText, categoryTitle } from '../i18n/titles.ts';
import { t } from '../i18n/index.ts';
import { useStore, type Store } from './store.ts';

/** 界面共用的数据、计算口径和操作。 */
export interface AppContext {
  /** 只提供读取。写入数据要通过 perform，失败时才会有提示。 */
  readonly library: Pick<Library, 'image' | 'exportBackup'>;
  readonly state: LibraryState;
  readonly today: Day;
  readonly portfolio: PortfolioCalculator;
  readonly calculator: CostCalculator;
  readonly money: MoneyFormatter;
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly notice: Notice | null;
  readonly showNotice: (notice: Notice | null) => void;
  /** 执行可能失败的操作，失败时弹出提示。返回是否成功。 */
  readonly perform: (action: (library: Library) => Promise<unknown>) => Promise<boolean>;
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
  const state = useStore(library);
  const today = useStore(calendar);
  const [notice, showNotice] = useState(initialNotice);
  const { settings, categories } = state;
  const portfolio = useMemo(() => new PortfolioCalculator(settings), [settings]);
  const money = useMemo(() => new MoneyFormatter(settings), [settings]);
  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.id, categoryTitle(category)])), [categories],
  );
  return {
    library,
    state,
    today,
    portfolio,
    calculator: portfolio.cost,
    money,
    categoryNames,
    notice,
    showNotice,
    perform: async (action) => {
      try {
        await action(library);
        return true;
      } catch (error) {
        showNotice({ title: t.error.title, message: t.error.saveFailed(reasonOf(error)) });
        return false;
      }
    },
  };
}

/** 向用户说明出错的原因。 */
export function reasonOf(error: unknown): string {
  if (error instanceof ChangedElsewhereError) return t.error.changedElsewhere;
  if (error instanceof MissingItemError) return t.error.missing;
  if (error instanceof BackupError) return backupProblemText(error);
  return error instanceof Error ? error.message : String(error);
}

/** 今天的日期，跨过零点或回到前台后更新。 */
const calendar: Store<Day> = {
  get state() {
    return currentDay();
  },
  subscribe(listener) {
    const timer = setInterval(listener, 30_000);
    document.addEventListener('visibilitychange', listener);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', listener);
    };
  },
};

/** 读取物品图片，图片更换后自动重新读取。isNeeded 为 false 时先不读，已经读到的保留。 */
export function useAssetImage(assetID: string, isNeeded = true): string | null {
  const { library, state } = useApp();
  const name = state.images.get(assetID);
  const [image, setImage] = useState<{ name: string; url: string | null } | null>(null);
  const isRead = image !== null && image.name === name;
  useLayoutEffect(() => {
    if (name === undefined || isRead || !isNeeded) return;
    let isCurrent = true;
    library.image(assetID, () => isCurrent).then(
      (url) => isCurrent && setImage({ name, url }),
      () => isCurrent && setImage({ name, url: null }),
    );
    return () => void (isCurrent = false);
  }, [library, assetID, name, isRead, isNeeded]);
  return isRead ? image.url : null;
}
