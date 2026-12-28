import { useState } from 'preact/hooks';
import { useApp, type AppContext } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import { estimateWish } from '../core/cost.ts';
import { sum } from '../core/decimal.ts';
import type { Asset } from '../core/models.ts';
import { compareText } from '../core/portfolio.ts';
import { t } from '../i18n/index.ts';
import { AssetImage } from '../ui/asset.tsx';
import { Card, ConfirmSheet, EmptyState, Metric, Page, ValueRow, type Confirmation } from '../ui/basics.tsx';
import { Icon } from '../ui/icons.tsx';

export function WishlistPage() {
  const app = useApp();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const wishes = app.state.assets
    .filter((asset) => asset.status === 'wishlist' && !asset.deletedAt && !asset.isArchived)
    .sort((a, b) => compareText(b.createdAt, a.createdAt));
  const add = (
    <a class="button is-primary is-round" href={hrefTo('new-wish')} aria-label={t.editor.newWish}><Icon name="add" /></a>
  );
  if (wishes.length === 0) {
    return (
      <Page title={t.tab.wishlist} actions={add}>
        <EmptyState icon="wish" title={t.wish.emptyTitle} message={t.wish.emptyMessage}>
          <a class="button is-primary" href={hrefTo('new-wish')}><Icon name="add" />{t.editor.newWish}</a>
        </EmptyState>
      </Page>
    );
  }
  return (
    <Page title={t.tab.wishlist} actions={add}>
      <Card>
        <Metric label={t.wish.total} value={app.money.amount(sum(wishes.map((wish) => wish.purchasePrice)))} isHero />
      </Card>
      {wishes.map((wish) => (
        <section key={wish.id} class="card wish">
          <a class="wish-header" href={hrefTo('asset', wish.id)}>
            <AssetImage asset={wish} />
            <span class="row-text">
              <strong>{wish.name}</strong>
              <span class="muted">{app.money.amount(wish.purchasePrice)}</span>
            </span>
            <Icon name="chevron" />
          </a>
          <WishEstimateView asset={wish} />
          <button type="button" class="button" onClick={() => setConfirmation(convertRequest(app, wish))}>
            <Icon name="check" size={18} />{t.wish.convert}
          </button>
        </section>
      ))}
      <ConfirmSheet request={confirmation} onClose={() => setConfirmation(null)} />
    </Page>
  );
}

export function convertRequest({ library, perform, today }: AppContext, wish: Asset): Confirmation {
  return {
    title: t.wish.convertTitle(wish.name),
    message: t.wish.convertMessage,
    action: t.wish.convert,
    onConfirm: () => void perform(() => library.convertWish(wish.id, today)),
  };
}

/** 购买前的试算。 */
export function WishEstimateView({ asset }: { asset: Asset }) {
  const { money } = useApp();
  const { targetUnitCost, expectedYears } = asset;
  const estimate = estimateWish(asset.purchasePrice, targetUnitCost, expectedYears);
  if (!estimate.projectedDailyCost && estimate.daysToTarget === null) return <p class="muted">{t.wish.needsPlan}</p>;
  return (
    <>
      {estimate.projectedDailyCost && expectedYears && (
        <ValueRow label={t.wish.projectedDaily(expectedYears.toString())} value={money.unitCost(estimate.projectedDailyCost)} />
      )}
      {estimate.daysToTarget !== null && targetUnitCost && (
        <ValueRow label={t.wish.daysToTarget(money.unitCost(targetUnitCost))} value={t.cost.days(estimate.daysToTarget)} />
      )}
      {estimate.meetsTarget !== null && (
        <p class="verdict">
          <Icon name={estimate.meetsTarget ? 'reached' : 'alert'} size={16} />
          {estimate.meetsTarget ? t.wish.meetsTarget : t.wish.missesTarget}
        </p>
      )}
    </>
  );
}
