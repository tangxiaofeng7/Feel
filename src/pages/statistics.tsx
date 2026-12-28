import { useMemo, useState } from 'preact/hooks';
import { categoryOf, useApp } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import { isTracked } from '../core/models.ts';
import {
  categoryShares, hints, monthlyActivity, trend, TREND_RANGES, type CategoryShare, type TrendPoint, type TrendRange,
} from '../core/statistics.ts';
import { t } from '../i18n/index.ts';
import { categoryTitle, dayText } from '../i18n/titles.ts';
import { Card, EmptyState, Metric, Page, Segmented, ValueRow } from '../ui/basics.tsx';
import { CategoryIcon, Icon, safeColor } from '../ui/icons.tsx';
import { LineChart } from '../ui/line-chart.tsx';

const RANGE_TITLES: Record<TrendRange, string> = {
  month: t.stats.rangeMonth, quarter: t.stats.rangeQuarter, year: t.stats.rangeYear, all: t.stats.rangeAll,
};

export function StatisticsPage() {
  const { state: { assets }, portfolio, today } = useApp();
  const [range, setRange] = useState<TrendRange>('year');
  const tracked = useMemo(() => assets.filter(isTracked), [assets]);
  const points = useMemo(() => trend(tracked, range, today, portfolio), [tracked, range, today, portfolio]);
  if (tracked.length === 0) {
    return (
      <Page title={t.tab.statistics}>
        <EmptyState icon="trend" title={t.stats.emptyTitle} message={t.stats.emptyMessage} />
      </Page>
    );
  }
  return (
    <Page title={t.tab.statistics}>
      <MonthCard />
      <Card title={t.stats.trend}>
        <Segmented
          label={t.stats.trend} value={range} onChange={setRange}
          options={TREND_RANGES.map((value) => ({ value, label: RANGE_TITLES[value] }))}
        />
        <TrendCharts points={points} />
      </Card>
      <ShareCard shares={categoryShares(tracked, portfolio)} />
      <RankingCard />
      <HintCard />
    </Page>
  );
}

function MonthCard() {
  const { state: { assets }, today, money } = useApp();
  const activity = monthlyActivity(assets, today);
  return (
    <Card title={t.stats.thisMonth}>
      <div class="metrics">
        <Metric label={t.stats.added} value={String(activity.added)} />
        <Metric label={t.stats.retired} value={String(activity.retired)} />
        <Metric label={t.stats.sold} value={String(activity.sold)} />
      </div>
      {activity.added > 0 && <ValueRow label={t.stats.addedAmount} value={money.amount(activity.addedAmount)} />}
      {activity.sold > 0 && <ValueRow label={t.stats.soldAmount} value={money.amount(activity.soldAmount)} />}
    </Card>
  );
}

/** 总资产和日均成本量级相差很大，因此分成两张图，不共用坐标轴。 */
function TrendCharts({ points }: { points: readonly TrendPoint[] }) {
  const { money } = useApp();
  if (points.length === 0) return <p class="muted">{t.stats.trendEmpty}</p>;
  const labels = points.map((point) => dayText(point.day));
  return (
    <>
      <LineChart
        title={t.home.totalAssets}
        points={points.map(({ totalAssets }, index) => ({
          label: labels[index]!, value: totalAssets.toPlotValue(), text: money.amount(totalAssets),
        }))}
      />
      <LineChart
        title={t.home.totalDailyCost}
        points={points.map(({ totalDailyCost }, index) => ({
          label: labels[index]!, value: totalDailyCost.toPlotValue(), text: money.unitCost(totalDailyCost),
        }))}
      />
      <p class="muted small">{t.stats.trendNote}</p>
    </>
  );
}

function ShareCard({ shares }: { shares: readonly CategoryShare[] }) {
  const app = useApp();
  return (
    <Card title={t.stats.categoryShare}>
      {shares.length === 0 && <p class="muted">{t.stats.categoryEmpty}</p>}
      <ul class="shares">
        {shares.map((share) => {
          const category = categoryOf(app, share.categoryID);
          const color = category?.colorHex ?? '8D99AE';
          const percent = share.fraction * 100;
          return (
            <li key={share.categoryID ?? ''}>
              <CategoryIcon symbol={category?.symbol ?? 'tag'} color={color} />
              <span class="share-name">{categoryTitle(category)}</span>
              <span class="share-amount">
                <span class="value">{app.money.amount(share.value)}</span>
                <span class="share-percent muted">{percent < 1 ? '<1' : Math.round(percent)}%</span>
              </span>
              <span class="share-track" aria-hidden="true">
                <span style={{ width: `${percent}%`, background: safeColor(color) }} />
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function RankingCard() {
  const { state: { assets }, portfolio, today, money } = useApp();
  const items = portfolio.topDailyCosts(assets, today, 5);
  return (
    <Card title={t.stats.ranking}>
      {items.length === 0 && <p class="muted">{t.stats.rankingEmpty}</p>}
      {items.map(({ asset, dailyCost }, index) => (
        <a key={asset.id} class="row" href={hrefTo('asset', asset.id)}>
          <span class="rank">{index + 1}</span>
          <span class="row-text"><span>{asset.name}</span></span>
          <span class="value">{money.unitCost(dailyCost)}</span>
        </a>
      ))}
    </Card>
  );
}

function HintCard() {
  const { state: { assets }, portfolio, today, money } = useApp();
  const items = hints(assets, today, portfolio);
  return (
    <Card title={t.stats.hints}>
      {items.length === 0 && <p class="muted">{t.stats.hintsEmpty}</p>}
      {items.map((hint) => (
        <a key={`${hint.asset.id}-${hint.kind}`} class="row is-hint" href={hrefTo('asset', hint.asset.id)}>
          <Icon name={hint.kind === 'idle' ? 'idle' : 'alert'} />
          <span class="row-text">
            <span>{hint.asset.name}</span>
            <span class="muted small">
              {hint.kind === 'idle' ? t.stats.idle(hint.days) : t.stats.highCost(money.unitCost(hint.unitCost))}
            </span>
          </span>
        </a>
      ))}
    </Card>
  );
}
