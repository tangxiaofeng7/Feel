import { useState } from 'preact/hooks';
import { categoryOf, form, useApp } from '../app/context.ts';
import { goBack, navigate, replaceRoute } from '../app/router.ts';
import type { CostBreakdown } from '../core/cost.ts';
import { EXPENSE_KINDS, type ExpenseKind } from '../core/enums.ts';
import { createExpense, createUsage, includedExpenses, totalExpenses, usageCount, type Asset, type Expense } from '../core/models.ts';
import { compareText } from '../core/portfolio.ts';
import { latestUsage, TRASH_RETENTION_DAYS } from '../data/library.ts';
import { t } from '../i18n/index.ts';
import { categoryTitle, dayText, kindTitle, modeTitle, targetTitle, unitCostTitle } from '../i18n/titles.ts';
import { AddUseButton, AssetImage, SampleBadge, StatusBadge, TargetBar } from '../ui/asset.tsx';
import {
  Card, ConfirmSheet, EditorSheet, EmptyState, Field, IconButton, MenuButton, Metric, Page, Select, Toggle, ValueRow,
  type Confirmation, type MenuItem,
} from '../ui/basics.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { DayInput } from './editor.tsx';
import { convertRequest, WishEstimateView } from './wishlist.tsx';

type OpenSheet = { kind: 'retire' } | { kind: 'sell' } | { kind: 'usage' } | { kind: 'expense'; expense: Expense | null };

export function DetailPage({ id }: { id: string }) {
  const app = useApp();
  const { library, perform, today } = app;
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const asset = app.state.assets.find((item) => item.id === id);
  if (!asset) {
    return (
      <Page title={t.detail.basicInfo} showsBack>
        <EmptyState icon="alert" title={t.detail.missing} message="" />
      </Page>
    );
  }

  const isWish = asset.status === 'wishlist';
  const isInTrash = asset.deletedAt !== null;
  const cost = app.calculator.evaluate(asset, today);
  const askToDelete = () => setConfirmation({
    title: t.detail.deleteTitle(asset.name), message: t.detail.deleteMessage(TRASH_RETENTION_DAYS),
    action: t.detail.moveToTrash, isDestructive: true,
    onConfirm: async () => {
      if (await perform(() => library.moveToTrash(id))) goBack();
    },
  });
  const duplicate = () => perform(async () => {
    const copyID = await library.duplicate(asset, t.detail.copyName(asset.name));
    replaceRoute('asset', copyID);
  });
  const items: MenuItem[] = [
    { icon: 'copy', label: t.detail.duplicate, onSelect: duplicate },
    ...(isWish ? [] : [
      {
        icon: 'pin', label: asset.isPinned ? t.detail.unpin : t.detail.pin,
        onSelect: () => perform(() => library.setPinned(id, !asset.isPinned)),
      },
      {
        icon: 'archive', label: asset.isArchived ? t.detail.unarchive : t.detail.archive,
        onSelect: () => perform(() => library.setArchived(id, !asset.isArchived)),
      },
    ] satisfies MenuItem[]),
    { icon: 'delete', label: t.common.delete, isDestructive: true, onSelect: askToDelete },
  ];
  const actions = isInTrash
    ? <button type="button" class="button" onClick={() => perform(() => library.restoreFromTrash(id))}>{t.trash.restore}</button>
    : (
      <>
        <IconButton icon="edit" label={t.common.edit} onClick={() => navigate('edit', id)} />
        <MenuButton items={items} />
      </>
    );

  return (
    <Page title={asset.name} showsBack actions={actions}>
      {isInTrash && <p class="notice"><Icon name="delete" size={18} />{t.detail.inTrash}</p>}
      {asset.isArchived && <p class="notice"><Icon name="archive" size={18} />{t.detail.archiveHint}</p>}
      <div class="detail-image"><AssetImage asset={asset} /></div>
      <div class="detail-badges">
        <StatusBadge status={asset.status} />
        {asset.isPinned && <span class="badge"><Icon name="pin" size={13} />{t.detail.pinned}</span>}
        {asset.isSample && <SampleBadge />}
      </div>
      {isWish
        ? <Card title={t.wish.estimate}><WishEstimateView asset={asset} /></Card>
        : <CostCard asset={asset} cost={cost} />}
      {!isInTrash && (
        <div class="button-row">
          {isWish && (
            <button type="button" class="button is-primary" onClick={() => setConfirmation(convertRequest(app, asset))}>
              <Icon name="check" />{t.wish.convert}
            </button>
          )}
          {asset.status === 'active' && (
            <button type="button" class="button" onClick={() => setSheet({ kind: 'retire' })}>
              <Icon name="archive" />{t.detail.retire}
            </button>
          )}
          {(asset.status === 'active' || asset.status === 'retired') && (
            <button type="button" class="button" onClick={() => setSheet({ kind: 'sell' })}>
              <Icon name="sell" />{t.detail.sell}
            </button>
          )}
          {(asset.status === 'retired' || asset.status === 'sold') && (
            <button type="button" class="button" onClick={() => perform(() => library.reactivate(id))}>
              <Icon name="restore" />{t.detail.reactivate}
            </button>
          )}
        </div>
      )}
      {!isWish && asset.costMode === 'perUse' && (
        <UsageCard asset={asset} isReadOnly={isInTrash} onAdd={() => setSheet({ kind: 'usage' })} />
      )}
      {!isWish && (
        <ExpenseCard asset={asset} isReadOnly={isInTrash} onEdit={(expense) => setSheet({ kind: 'expense', expense })} />
      )}
      <InfoCard asset={asset} />
      {sheet?.kind === 'retire' && <StatusSheet asset={asset} isSale={false} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'sell' && <StatusSheet asset={asset} isSale onClose={() => setSheet(null)} />}
      {sheet?.kind === 'usage' && <UsageSheet asset={asset} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'expense' && <ExpenseSheet asset={asset} expense={sheet.expense} onClose={() => setSheet(null)} />}
      <ConfirmSheet request={confirmation} onClose={() => setConfirmation(null)} />
    </Page>
  );
}

function CostCard({ asset, cost }: { asset: Asset; cost: CostBreakdown }) {
  const { money } = useApp();
  const { target } = cost;
  return (
    <Card title={t.detail.costAnalysis}>
      <Metric label={unitCostTitle(cost.mode)} value={money.unitCost(cost.unitCost)} isHero />
      {target && asset.targetUnitCost && (
        <>
          <TargetBar progress={target} mode={cost.mode} isCounting={asset.status === 'active'} />
          <ValueRow label={targetTitle(cost.mode)} value={money.unitCost(asset.targetUnitCost)} />
          {asset.status === 'active' && target.remainingUnits > 0 && target.projectedDay && (
            <ValueRow label={t.cost.projectedDate} value={dayText(target.projectedDay)} />
          )}
        </>
      )}
      <hr />
      <ValueRow label={t.cost.netCost} value={money.amount(cost.netCost)} />
      <ValueRow label={t.cost.heldDays} value={t.cost.days(cost.heldDays)} />
      {cost.mode !== 'perDay' && <ValueRow label={t.cost.daily} value={money.unitCost(cost.dailyCost)} />}
      {cost.netCost.isNegative && <p class="muted small">{t.cost.profitNote}</p>}
    </Card>
  );
}

function InfoCard({ asset }: { asset: Asset }) {
  const app = useApp();
  const { money } = app;
  const rows: [string, string | null][] = [
    [t.field.category, categoryTitle(categoryOf(app, asset.categoryID))],
    ...(asset.status === 'wishlist'
      ? [[t.field.expectedPrice, money.amount(asset.purchasePrice)]] satisfies [string, string][]
      : [
        [t.field.purchasePrice, money.amount(asset.purchasePrice)],
        [t.field.purchaseDate, dayText(asset.purchaseDay)],
        [t.field.costMode, modeTitle(asset.costMode)],
      ] satisfies [string, string][]),
    [t.field.valuation, asset.currentValuation && money.amount(asset.currentValuation)],
    [t.field.mileage, asset.costMode === 'perDistance' ? (asset.currentMileage?.toString() ?? null) : null],
    [t.field.retiredDate, asset.retiredDay && dayText(asset.retiredDay)],
    [t.field.soldDate, asset.soldDay && dayText(asset.soldDay)],
    [t.field.soldPrice, asset.soldPrice && money.amount(asset.soldPrice)],
    [t.field.tags, asset.tags.map((tag) => `#${tag}`).join(' ') || null],
  ];
  return (
    <Card title={t.detail.basicInfo}>
      {rows.map(([label, value]) => value !== null && <ValueRow key={label} label={label} value={value} />)}
      {asset.note && <><hr /><p class="note">{asset.note}</p></>}
    </Card>
  );
}

const KIND_ICONS: Record<ExpenseKind, IconName> = {
  accessory: 'puzzle', repair: 'tools', insurance: 'shield', fuel: 'fuel', maintenance: 'settings', other: 'coins',
};

function ExpenseCard({ asset, isReadOnly, onEdit }: {
  asset: Asset; isReadOnly: boolean; onEdit: (expense: Expense | null) => void;
}) {
  const { money } = useApp();
  const total = totalExpenses(asset);
  const included = includedExpenses(asset);
  const expenses = [...asset.expenses].sort((a, b) => compareText(b.day, a.day));
  return (
    <Card
      title={t.expense.title}
      accessory={!isReadOnly && <IconButton icon="add" label={t.expense.add} onClick={() => onEdit(null)} />}
    >
      {expenses.length === 0 && <p class="muted">{t.expense.empty}</p>}
      {expenses.map((expense) => (
        <button key={expense.id} type="button" class="row" disabled={isReadOnly} onClick={() => onEdit(expense)}>
          <Icon name={KIND_ICONS[expense.kind]} />
          <span class="row-text">
            <span>{expense.note || kindTitle(expense.kind)}</span>
            <span class="muted small">
              {dayText(expense.day)}{!expense.isIncludedInCost && ` · ${t.expense.excluded}`}
            </span>
          </span>
          <span class="value">{money.amount(expense.amount)}</span>
        </button>
      ))}
      {expenses.length > 0 && (
        <>
          <hr />
          <ValueRow label={t.expense.total} value={money.amount(total)} />
          {!included.equals(total) && <ValueRow label={t.expense.includedTotal} value={money.amount(included)} />}
        </>
      )}
    </Card>
  );
}

const COLLAPSED_USAGE = 5;

function UsageCard({ asset, isReadOnly, onAdd }: { asset: Asset; isReadOnly: boolean; onAdd: () => void }) {
  const { library, perform } = useApp();
  const [showsAll, setShowsAll] = useState(false);
  const latest = latestUsage(asset);
  const entries = [...asset.usage].sort((a, b) => compareText(b.day, a.day) || compareText(b.createdAt, a.createdAt));
  return (
    <Card
      title={t.usage.title}
      accessory={!isReadOnly && <IconButton icon="calendarAdd" label={t.usage.add} onClick={onAdd} />}
    >
      <Metric label={t.usage.total} value={t.cost.uses(usageCount(asset))} />
      {!isReadOnly && asset.status === 'active' && <AddUseButton asset={asset} />}
      {!isReadOnly && latest && (
        <button type="button" class="link-button" onClick={() => perform(() => library.undoLastUsage(asset.id))}>
          <Icon name="undo" size={16} />{t.usage.undo(latest.count)}
        </button>
      )}
      {(showsAll ? entries : entries.slice(0, COLLAPSED_USAGE)).map((entry) => (
        <div key={entry.id} class="row">
          <span class="row-text">
            <span>{dayText(entry.day)}</span>
            {entry.note && <span class="muted small">{entry.note}</span>}
          </span>
          <span class="value">+{entry.count}</span>
          {!isReadOnly && (
            <IconButton
              icon="remove" label={t.common.delete} onClick={() => perform(() => library.deleteUsage(asset.id, entry.id))}
            />
          )}
        </div>
      ))}
      {entries.length > COLLAPSED_USAGE && (
        <button type="button" class="link-button" onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? t.common.showLess : t.common.showAll}
        </button>
      )}
    </Card>
  );
}

/** 退役或卖出。 */
function StatusSheet({ asset, isSale, onClose }: { asset: Asset; isSale: boolean; onClose: () => void }) {
  const { library, perform, today } = useApp();
  const [day, setDay] = useState(today);
  const [priceText, setPriceText] = useState('');
  const earliest = (isSale && asset.retiredDay) || asset.purchaseDay;
  const price = form.parse(priceText);
  const isDayValid = day >= earliest && day <= today;
  const save = () => perform(() =>
    isSale && price ? library.sell(asset.id, day, price) : library.retire(asset.id, day),
  );
  return (
    <EditorSheet
      title={isSale ? t.detail.sell : t.detail.retire} canSave={isDayValid && (!isSale || price !== null)}
      onSave={save} onClose={onClose}
    >
      <Field label={isSale ? t.field.soldDate : t.field.retiredDate}>
        <DayInput value={day} min={earliest} max={today} onChange={setDay} />
      </Field>
      {isSale && (
        <Field label={t.field.soldPrice}>
          <input
            type="text" inputmode="decimal" autocomplete="off" value={priceText} placeholder="0"
            onInput={(event) => setPriceText(event.currentTarget.value)}
          />
        </Field>
      )}
      <p class="muted small">{isDayValid ? t.detail.statusHint : t.detail.dayTooEarly(dayText(earliest))}</p>
    </EditorSheet>
  );
}

function UsageSheet({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { library, perform, today } = useApp();
  const [day, setDay] = useState(today);
  const [countText, setCountText] = useState('1');
  const [note, setNote] = useState('');
  const count = form.parseCount(countText);
  return (
    <EditorSheet
      title={t.usage.add} canSave={count !== null && count > 0 && day <= today} onClose={onClose}
      onSave={() => perform(() => library.addUsage(asset.id, createUsage({ day, count: count ?? 1, note: note.trim() })))}
    >
      <Field label={t.field.date}><DayInput value={day} max={today} onChange={setDay} /></Field>
      <Field label={t.usage.total}>
        <input
          type="text" inputmode="numeric" autocomplete="off" value={countText}
          onInput={(event) => setCountText(event.currentTarget.value)}
        />
      </Field>
      <Field label={t.field.note}>
        <input
          type="text" value={note} placeholder={t.common.optional} onInput={(event) => setNote(event.currentTarget.value)}
        />
      </Field>
    </EditorSheet>
  );
}

function ExpenseSheet({ asset, expense, onClose }: { asset: Asset; expense: Expense | null; onClose: () => void }) {
  const { library, perform, today } = useApp();
  const [amountText, setAmountText] = useState(expense ? form.editable(expense.amount) : '');
  const [day, setDay] = useState(expense?.day ?? today);
  const [kind, setKind] = useState<ExpenseKind>(expense?.kind ?? 'accessory');
  const [note, setNote] = useState(expense?.note ?? '');
  const [isIncludedInCost, setIsIncluded] = useState(expense?.isIncludedInCost ?? true);
  const amount = form.parse(amountText);
  const save = async () => {
    if (!amount) return false;
    const fields = { amount, day, kind, note: note.trim(), isIncludedInCost };
    return perform(() => library.saveExpense(asset.id, expense ? { ...expense, ...fields } : createExpense(fields)));
  };
  return (
    <EditorSheet
      title={expense ? t.expense.edit : t.expense.add} canSave={amount !== null && day <= today} onSave={save}
      onClose={onClose}
    >
      <Field label={t.expense.amount}>
        <input
          type="text" inputmode="decimal" autocomplete="off" value={amountText} placeholder="0"
          onInput={(event) => setAmountText(event.currentTarget.value)}
        />
      </Field>
      <Field label={t.expense.kind}>
        <Select value={kind} options={EXPENSE_KINDS.map((value) => ({ value, label: kindTitle(value) }))} onChange={setKind} />
      </Field>
      <Field label={t.field.date}><DayInput value={day} max={today} onChange={setDay} /></Field>
      <Field label={t.field.note}>
        <input
          type="text" value={note} placeholder={t.common.optional} onInput={(event) => setNote(event.currentTarget.value)}
        />
      </Field>
      <Toggle label={t.expense.include} checked={isIncludedInCost} onChange={setIsIncluded} />
      <p class="muted small">{t.expense.includeHint}</p>
      {expense && (
        <button
          type="button" class="button destructive-text"
          onClick={async () => {
            if (await perform(() => library.deleteExpense(asset.id, expense.id))) onClose();
          }}
        >
          <Icon name="delete" size={18} />{t.common.delete}
        </button>
      )}
    </EditorSheet>
  );
}
