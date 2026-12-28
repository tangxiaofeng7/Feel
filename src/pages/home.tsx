import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import { ASSET_SORTS, OWNED_STATUSES, type AssetSort, type AssetStatus } from '../core/enums.ts';
import { isTracked } from '../core/models.ts';
import type { PortfolioSummary } from '../core/portfolio.ts';
import { queryAssets } from '../core/query.ts';
import { sampleAssets } from '../data/samples.ts';
import { t } from '../i18n/index.ts';
import { sortTitle, statusTitle } from '../i18n/titles.ts';
import { AssetTile, StatusBadge } from '../ui/asset.tsx';
import { Card, cx, EmptyState, IconButton, Metric, Page, Segmented, Sheet } from '../ui/basics.tsx';
import { CategoryIcon, Icon } from '../ui/icons.tsx';

/** 离开首页再回来时保留筛选条件；重新启动后恢复默认。 */
const filters = { text: '', categoryID: null as string | null, status: null as AssetStatus | null };

export function HomePage() {
  const { perform, portfolio, calculator, categoryNames, today, state: { settings, assets, categories } } = useApp();
  const { defaultSort, sortAscending, showsRetired, showsSold } = settings;
  const [text, setText] = useState(filters.text);
  const [categoryID, setCategoryID] = useState(filters.categoryID);
  const [status, setStatus] = useState(filters.status);
  const [showsSort, setShowsSort] = useState(false);
  Object.assign(filters, { text, categoryID, status });

  const selectedCategory = categories.some((category) => category.id === categoryID) ? categoryID : null;
  const tracked = useMemo(() => assets.filter(isTracked), [assets]);
  const summary = useMemo(() => portfolio.summary(tracked, today), [portfolio, tracked, today]);
  const results = useMemo(
    () => queryAssets(tracked, {
      text, categoryID: selectedCategory, status, sort: defaultSort, ascending: sortAscending, showsRetired, showsSold,
    }, { categoryNames, calculator, today }),
    [
      tracked, text, selectedCategory, status, defaultSort, sortAscending, showsRetired, showsSold,
      categoryNames, calculator, today,
    ],
  );

  const isGrid = settings.layout === 'grid';
  const actions = (
    <>
      <IconButton
        icon={isGrid ? 'list' : 'grid'} label={isGrid ? t.home.switchToList : t.home.switchToGrid}
        onClick={() => perform((library) => library.updateSettings({ layout: isGrid ? 'list' : 'grid' }))}
      />
      <a class="button is-primary is-round" href={hrefTo('new')} aria-label={t.home.add}><Icon name="add" /></a>
    </>
  );

  if (tracked.length === 0) {
    return <Page title={t.tab.home} actions={actions}><EmptyHome /></Page>;
  }
  return (
    <Page title={t.tab.home} actions={actions}>
      {settings.homeModules.filter((item) => item.isVisible).map(({ module }) => {
        switch (module) {
          case 'totals': return <Totals key={module} summary={summary} />;
          case 'statusBar': return <StatusOverview key={module} summary={summary} />;
          case 'perUse': return summary.perUse.itemCount > 0 && <PerUseSummary key={module} summary={summary} />;
          case 'categories': return (
            <div key={module} class="chips" role="group" aria-label={t.field.category}>
              <Chip isSelected={selectedCategory === null} onClick={() => setCategoryID(null)}>{t.home.allCategories}</Chip>
              {categories.map((category) => {
                const isSelected = selectedCategory === category.id;
                return (
                  <Chip key={category.id} isSelected={isSelected} onClick={() => setCategoryID(isSelected ? null : category.id)}>
                    <CategoryIcon symbol={category.symbol} size={16} />
                    {categoryNames.get(category.id)}
                  </Chip>
                );
              })}
            </div>
          );
        }
      })}
      <div class="toolbar">
        <label class="search">
          <Icon name="search" size={18} />
          <input
            type="search" enterkeyhint="search" value={text} placeholder={t.home.searchPrompt}
            aria-label={t.home.searchPrompt} onInput={(event) => setText(event.currentTarget.value)}
          />
        </label>
        <button type="button" class="button sort-button" onClick={() => setShowsSort(true)}>
          <span class="visually-hidden">{t.sort.title}</span>
          <span>{sortTitle(defaultSort)}</span>
          {defaultSort !== 'custom' && (sortAscending ? '↑' : '↓')}
        </button>
      </div>
      <div class="chips" role="group" aria-label={t.field.status}>
        <Chip isSelected={status === null} onClick={() => setStatus(null)}>{t.home.allStatuses}</Chip>
        {OWNED_STATUSES.map((item) => (
          <Chip key={item} isSelected={status === item} onClick={() => setStatus(item)}>{statusTitle(item)}</Chip>
        ))}
      </div>
      {results.length === 0
        ? <EmptyState icon="search" title={t.home.noMatchTitle} message={t.home.noMatchMessage} />
        : (
          <ul class={cx('tiles', isGrid ? 'is-grid' : 'is-list')}>
            {results.map((asset) => (
              <AssetTile key={asset.id} asset={asset} cost={calculator.evaluate(asset, today)} />
            ))}
          </ul>
        )}
      {showsSort && <SortSheet onClose={() => setShowsSort(false)} />}
    </Page>
  );
}

function EmptyHome() {
  const { perform, today } = useApp();
  return (
    <EmptyState icon="sticker" title={t.home.emptyTitle} message={t.home.emptyMessage}>
      <a class="button is-primary" href={hrefTo('new')}><Icon name="add" />{t.home.addFirst}</a>
      <button type="button" class="button" onClick={() => perform((library) => library.importSamples(sampleAssets(today)))}>
        {t.sample.importAction}
      </button>
    </EmptyState>
  );
}

function Totals({ summary }: { summary: PortfolioSummary }) {
  const { money } = useApp();
  return (
    <Card>
      <Metric label={t.home.totalAssets} value={money.amount(summary.totalAssets)} isHero />
      <Metric label={t.home.totalDailyCost} value={money.unitCost(summary.totalDailyCost)} />
    </Card>
  );
}

function PerUseSummary({ summary }: { summary: PortfolioSummary }) {
  const { money } = useApp();
  return (
    <Card title={t.home.perUseTitle}>
      <div class="metrics">
        <Metric label={t.home.perUseAverage} value={money.unitCost(summary.perUse.averageCost)} />
        <Metric label={t.home.perUseTotal} value={t.cost.uses(summary.perUse.totalUses)} />
      </div>
    </Card>
  );
}

/** 三种状态的数量和比例条。 */
function StatusOverview({ summary }: { summary: PortfolioSummary }) {
  return (
    <Card>
      <div class="status-bar" aria-hidden="true">
        {OWNED_STATUSES.filter((status) => summary.counts[status] > 0).map((status) => (
          <span key={status} class={`is-${status}`} style={{ flexGrow: summary.counts[status] }} />
        ))}
      </div>
      <div class="metrics is-centered">
        {OWNED_STATUSES.map((status) => (
          <div key={status}>
            <strong>{summary.counts[status]}</strong>
            <StatusBadge status={status} />
          </div>
        ))}
      </div>
    </Card>
  );
}

function Chip({ isSelected, onClick, children }: {
  isSelected: boolean; onClick: () => void; children: ComponentChildren;
}) {
  return <button type="button" class="chip" aria-pressed={isSelected} onClick={onClick}>{children}</button>;
}

function SortSheet({ onClose }: { onClose: () => void }) {
  const { perform, state: { settings } } = useApp();
  return (
    <Sheet title={t.sort.title} onClose={onClose}>
      <div class="menu">
        {ASSET_SORTS.map((sort: AssetSort) => (
          <button
            key={sort} type="button" aria-pressed={settings.defaultSort === sort}
            onClick={() => perform((library) => library.updateSettings({ defaultSort: sort }))}
          >
            <span class="menu-label">{sortTitle(sort)}</span>
            {settings.defaultSort === sort && <Icon name="check" />}
          </button>
        ))}
      </div>
      {settings.defaultSort === 'custom'
        ? <a class="button" href={hrefTo('reorder')}>{t.sort.reorder}</a>
        : <SortDirection />}
      <button type="button" class="button is-primary" onClick={onClose}>{t.common.done}</button>
    </Sheet>
  );
}

export function SortDirection() {
  const { perform, state: { settings } } = useApp();
  return (
    <Segmented
      label={t.sort.direction}
      value={settings.sortAscending ? 'ascending' : 'descending'}
      options={[{ value: 'descending', label: t.sort.descending }, { value: 'ascending', label: t.sort.ascending }]}
      onChange={(value) => perform((library) => library.updateSettings({ sortAscending: value === 'ascending' }))}
    />
  );
}
