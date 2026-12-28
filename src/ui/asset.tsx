import { useApp, useAssetImage, categoryOf } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import type { CostBreakdown, TargetProgress } from '../core/cost.ts';
import type { AssetStatus, CostMode } from '../core/enums.ts';
import { createUsage, type Asset } from '../core/models.ts';
import { t } from '../i18n/index.ts';
import { remainingText, statusTitle, unitCostTitle } from '../i18n/titles.ts';
import { cx } from './basics.tsx';
import { CategoryIcon, Icon } from './icons.tsx';

/** 物品图片；没有图片时显示分类图标。 */
export function AssetImage({ asset, preview }: { asset: Asset; preview?: string | null }) {
  const app = useApp();
  const saved = useAssetImage(asset.id);
  const url = preview === undefined ? saved : preview;
  const category = categoryOf(app, asset.categoryID);
  return (
    <span class={cx('asset-image', app.state.settings.cardStyle === 'sticker' && 'is-sticker', !url && 'is-blank')}>
      {url
        ? <img src={url} alt="" draggable={false} />
        : <CategoryIcon symbol={category?.symbol ?? 'box'} color={category?.colorHex ?? '8D99AE'} size={48} />}
    </span>
  );
}

export function StatusBadge({ status }: { status: AssetStatus }) {
  const icon = ({ active: 'reached', retired: 'archive', sold: 'sell', wishlist: 'wish' } as const)[status];
  return (
    <span class={`badge is-${status}`}>
      <Icon name={icon} size={13} />
      {statusTitle(status)}
    </span>
  );
}

export function SampleBadge() {
  return <span class="badge is-sample">{t.sample.badge}</span>;
}

/** isCounting：退役或卖出后进度不再变化，因此不提示“还差多少”。 */
export function TargetBar({ progress, mode, isCounting }: {
  progress: TargetProgress; mode: CostMode; isCounting: boolean;
}) {
  const pending = isCounting ? remainingText(mode, progress.remainingUnits) : t.cost.targetProgress;
  const text = progress.remainingUnits === 0 ? t.cost.targetReached : pending;
  // 没到 100% 时向下取整，避免“100%”和“还差 1 天”同时出现。
  const percent = Math.floor(progress.fraction * 100);
  return (
    <span class="target">
      <span
        class="target-track" role="progressbar" aria-label={t.cost.targetProgress}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      >
        <span class={cx(progress.fraction > 0 && 'is-started')} style={{ width: `${progress.fraction * 100}%` }} />
      </span>
      <span class="target-text"><span>{text}</span><span>{percent}%</span></span>
    </span>
  );
}

/** 首页的单个物品。+1 按钮与链接并列而非嵌套，避免点按冲突。 */
export function AssetTile({ asset, cost }: { asset: Asset; cost: CostBreakdown }) {
  const { money } = useApp();
  const quantity = cost.mode === 'perUse' ? t.cost.uses(cost.usageCount) : t.cost.days(cost.heldDays);
  return (
    <li class="tile">
      <a href={hrefTo('asset', asset.id)}>
        <AssetImage asset={asset} />
        <span class="tile-text">
          <span class="tile-name">
            {asset.isPinned && <Icon name="pin" size={14} />}
            <span>{asset.name}</span>
          </span>
          <span class="tile-badges">
            <StatusBadge status={asset.status} />
            {asset.isSample && <SampleBadge />}
          </span>
          <span class="tile-cost">
            <span class="muted">{unitCostTitle(cost.mode)}</span>
            <strong>{money.unitCost(cost.unitCost)}</strong>
          </span>
          <span class="tile-detail muted">
            <span>{money.amount(asset.purchasePrice)}</span>
            <span>{quantity}</span>
          </span>
          {cost.target && <TargetBar progress={cost.target} mode={cost.mode} isCounting={asset.status === 'active'} />}
        </span>
      </a>
      {asset.costMode === 'perUse' && asset.status === 'active' && <AddUseButton asset={asset} />}
    </li>
  );
}

export function AddUseButton({ asset }: { asset: Asset }) {
  const { library, perform, today } = useApp();
  return (
    <button
      type="button" class="button add-use" aria-label={t.detail.addUseTo(asset.name)}
      onClick={() => perform(() => library.addUsage(asset.id, createUsage({ day: today })))}
    >
      <Icon name="add" size={16} />
      {t.detail.addUse}
    </button>
  );
}
