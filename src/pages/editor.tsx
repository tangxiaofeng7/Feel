import { useMemo, useState } from 'preact/hooks';
import { form, useApp, useAssetImage } from '../app/context.ts';
import { useLeaveGuard, useNavigation } from '../app/router.ts';
import { parseDay, type Day } from '../core/day.ts';
import { Decimal } from '../core/decimal.ts';
import { newDraft, normalizeTags, type AssetDraft } from '../core/draft.ts';
import { COST_MODES, OWNED_STATUSES } from '../core/enums.ts';
import { createAsset, type Asset } from '../core/models.ts';
import { t } from '../i18n/index.ts';
import { dayText, issueText, modeTitle, remainingText, statusTitle, targetTitle, unitCostTitle } from '../i18n/titles.ts';
import { Card, ConfirmSheet, Field, FieldGroup, Page, Segmented, Select, Toggle, ValueRow } from '../ui/basics.tsx';
import { Icon } from '../ui/icons.tsx';
import { ImageEditor } from '../ui/image-editor.tsx';
import { WishEstimateView } from './wishlist.tsx';

/** 添加或编辑物品、心愿。source 为空表示新建。 */
export function EditorPage({ source, isWish = false }: { source?: Asset; isWish?: boolean }) {
  const app = useApp();
  const { today, state: { categories, settings } } = app;
  const { leave } = useNavigation();
  const [blank] = useState(() => createAsset({ name: '', purchasePrice: Decimal.zero, purchaseDay: today }));
  // 只记下用户改过的字段，其余始终取自最新数据：打开页面时，前一个操作可能还没有保存完。
  const [changes, setChanges] = useState<Partial<AssetDraft>>({});
  const [tagText, setTagText] = useState('');
  const [newImage, setNewImage] = useState<string | null | undefined>(undefined);
  const [isImageBusy, setIsImageBusy] = useState(false);
  const [showsIssues, setShowsIssues] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmsDiscard, setConfirmsDiscard] = useState(false);

  const base = source ?? blank;
  const draft: AssetDraft = {
    ...(source
      ? form.fromAsset(source, today)
      : newDraft(isWish ? 'wishlist' : 'active', settings.defaultCategoryID, today)),
    ...changes,
  };
  const savedImage = useAssetImage(base.id);
  const isWishDraft = draft.status === 'wishlist';
  const isDirty = Object.keys(changes).length > 0 || newImage !== undefined || isImageBusy || tagText.trim() !== '';
  const issues = form.validate(draft, today);
  const edit = (change: Partial<AssetDraft>) => setChanges((current) => ({ ...current, ...change }));

  useLeaveGuard(() => {
    // 已经开始保存，不能再说放弃；保存完成后会自动离开。
    if (isSaving) return false;
    if (isDirty) setConfirmsDiscard(true);
    return !isDirty;
  });

  const addTag = () => {
    edit({ tags: normalizeTags([...draft.tags, tagText]) });
    setTagText('');
  };

  const save = async () => {
    if (isSaving) return;
    if (issues.length > 0) {
      setShowsIssues(true);
      window.scrollTo({ top: 0 });
      return;
    }
    setIsSaving(true);
    const final = tagText.trim() ? { ...changes, tags: normalizeTags([...draft.tags, tagText]) } : changes;
    const isSaved = await app.perform((library) => source
      ? library.update(source.id, (asset) => form.apply({ ...form.fromAsset(asset, today), ...final }, asset), newImage)
      : library.create(form.apply({ ...draft, ...final }, blank), newImage ?? null),
    );
    // 新增的通常排在最前面，从顶部开始才看得到。
    if (isSaved) leave(isWishDraft ? 'wishlist' : 'home', { startsAtTop: !source });
    else setIsSaving(false);
  };

  const title = isWishDraft
    ? (source ? t.editor.editWish : t.editor.newWish)
    : (source ? t.editor.editAsset : t.editor.newAsset);
  const amountInput = (key: 'priceText' | 'valuationText' | 'soldPriceText' | 'mileageText' | 'targetText' | 'yearsText', isOptional = false) => (
    <input
      type="text" inputmode="decimal" autocomplete="off" value={draft[key]} placeholder={isOptional ? t.common.optional : '0'}
      onInput={(event) => edit({ [key]: event.currentTarget.value })}
    />
  );
  const dayInput = (key: 'purchaseDay' | 'retiredDay' | 'soldDay') => (
    <DayInput value={draft[key]} max={today} onChange={(day) => edit({ [key]: day })} />
  );

  return (
    <Page
      title={title} showsBack
      actions={
        <button type="button" class="button is-primary" onClick={save} disabled={isSaving || isImageBusy}>
          {t.common.save}
        </button>
      }
    >
      {showsIssues && issues.length > 0 && (
        <div role="alert">
          <ul class="issues">
            {issues.map((issue) => <li key={issue}><Icon name="alert" size={16} />{issueText(issue)}</li>)}
          </ul>
        </div>
      )}
      <ImageEditor
        asset={{ ...base, categoryID: draft.categoryID }} image={newImage === undefined ? savedImage : newImage}
        original={savedImage} isChanged={newImage !== undefined} onChange={setNewImage}
        isBusy={isImageBusy} onBusyChange={setIsImageBusy}
      />
      <Card title={t.editor.basic}>
        <Field label={t.field.name}>
          <input
            type="text" value={draft.name} placeholder={t.editor.namePrompt} autocomplete="off"
            onInput={(event) => edit({ name: event.currentTarget.value })}
          />
        </Field>
        <Field label={isWishDraft ? t.field.expectedPrice : t.field.purchasePrice}>{amountInput('priceText')}</Field>
        {!isWishDraft && <Field label={t.field.purchaseDate}>{dayInput('purchaseDay')}</Field>}
        <Field label={t.field.category}>
          <Select
            value={draft.categoryID ?? ''}
            options={[
              { value: '', label: t.category.none },
              ...categories.map(({ id }) => ({ value: id, label: app.categoryNames.get(id) ?? '' })),
            ]}
            onChange={(id) => edit({ categoryID: id || null })}
          />
        </Field>
        {!isWishDraft && <Field label={t.field.valuation}>{amountInput('valuationText', true)}</Field>}
      </Card>
      {!isWishDraft && (
        <Card title={t.field.status}>
          <Segmented
            label={t.field.status} value={draft.status} onChange={(status) => edit({ status })}
            options={OWNED_STATUSES.map((value) => ({ value, label: statusTitle(value) }))}
          />
          {draft.status === 'sold' && (
            <Toggle
              label={t.editor.retiredBeforeSale} checked={draft.wasRetiredBeforeSale}
              onChange={(wasRetiredBeforeSale) => edit({ wasRetiredBeforeSale })}
            />
          )}
          {(draft.status === 'retired' || (draft.status === 'sold' && draft.wasRetiredBeforeSale)) && (
            <Field label={t.field.retiredDate}>{dayInput('retiredDay')}</Field>
          )}
          {draft.status === 'sold' && (
            <>
              <Field label={t.field.soldDate}>{dayInput('soldDay')}</Field>
              <Field label={t.field.soldPrice}>{amountInput('soldPriceText')}</Field>
            </>
          )}
        </Card>
      )}
      <Card title={isWishDraft ? t.editor.plan : t.editor.costSection}>
        {!isWishDraft && (
          <FieldGroup label={t.field.costMode}>
            <Segmented
              label={t.field.costMode} value={draft.costMode} onChange={(costMode) => edit({ costMode })}
              options={COST_MODES.map((value) => ({ value, label: modeTitle(value) }))}
            />
          </FieldGroup>
        )}
        {!isWishDraft && draft.costMode === 'perUse' && (
          <Field label={t.field.initialUsage}>
            <input
              type="text" inputmode="numeric" autocomplete="off" value={draft.usageText} placeholder="0"
              onInput={(event) => edit({ usageText: event.currentTarget.value })}
            />
          </Field>
        )}
        {!isWishDraft && draft.costMode === 'perDistance' && (
          <Field label={t.field.mileage}>{amountInput('mileageText', true)}</Field>
        )}
        <Field label={isWishDraft ? t.cost.targetDaily : targetTitle(draft.costMode)}>{amountInput('targetText', true)}</Field>
        {isWishDraft && <Field label={t.field.expectedYears}>{amountInput('yearsText', true)}</Field>}
      </Card>
      {form.parse(draft.priceText) && <Preview asset={form.apply(draft, base)} />}
      <Card title={t.field.tags}>
        {draft.tags.length > 0 && (
          <div class="tags">
            {draft.tags.map((tag) => (
              <button
                key={tag} type="button" class="chip" aria-label={t.editor.removeTag(tag)}
                onClick={() => edit({ tags: draft.tags.filter((item) => item !== tag) })}
              >
                #{tag}<Icon name="close" size={14} />
              </button>
            ))}
          </div>
        )}
        <div class="inline-form">
          <input
            type="text" value={tagText} placeholder={t.editor.tagPrompt} aria-label={t.field.tags} enterkeyhint="done"
            onInput={(event) => setTagText(event.currentTarget.value)}
            onKeyDown={(event) => event.key === 'Enter' && !event.isComposing && addTag()}
          />
          {tagText.trim() && (
            <button type="button" class="icon-button" aria-label={t.editor.addTag(tagText.trim())} onClick={addTag}>
              <Icon name="add" />
            </button>
          )}
        </div>
      </Card>
      <Card title={t.field.note}>
        <textarea
          rows={3} value={draft.note} placeholder={t.editor.notePrompt} aria-label={t.field.note}
          onInput={(event) => edit({ note: event.currentTarget.value })}
        />
      </Card>
      {!isWishDraft && (
        <Card><Toggle label={t.detail.pin} checked={draft.isPinned} onChange={(isPinned) => edit({ isPinned })} /></Card>
      )}
      <ConfirmSheet
        request={confirmsDiscard
          ? { title: t.editor.discardTitle, action: t.editor.discard, isDestructive: true, onConfirm: () => leave() }
          : null}
        onClose={() => setConfirmsDiscard(false)}
      />
    </Page>
  );
}

export function DayInput({ value, min, max, onChange }: {
  value: Day; min?: Day; max?: Day; onChange: (day: Day) => void;
}) {
  return (
    <input
      type="date" value={value} min={min} max={max} required
      onChange={(event) => {
        const day = parseDay(event.currentTarget.value);
        if (day) onChange(day);
      }}
      onBlur={(event) => {
        // 日期必填。清空后离开时放回原来的日期，显示的与保存的保持一致。
        if (!event.currentTarget.value) event.currentTarget.value = value;
      }}
    />
  );
}

/** 随输入实时变化的试算结果。 */
function Preview({ asset }: { asset: Asset }) {
  const { calculator, money, today } = useApp();
  const cost = useMemo(() => calculator.evaluate(asset, today), [asset, calculator, today]);
  if (asset.status === 'wishlist') {
    return <Card title={t.editor.preview}><WishEstimateView asset={asset} /></Card>;
  }
  const { target } = cost;
  return (
    <Card title={t.editor.preview}>
      <ValueRow label={unitCostTitle(cost.mode)} value={money.unitCost(cost.unitCost)} />
      <ValueRow label={t.cost.heldDays} value={t.cost.days(cost.heldDays)} />
      {target && (
        <ValueRow
          label={t.cost.targetProgress}
          value={target.remainingUnits === 0 ? t.cost.targetReached : remainingText(cost.mode, target.remainingUnits)}
        />
      )}
      {target?.projectedDay && target.remainingUnits > 0 && asset.status === 'active' && (
        <ValueRow label={t.cost.projectedDate} value={dayText(target.projectedDay)} />
      )}
    </Card>
  );
}
