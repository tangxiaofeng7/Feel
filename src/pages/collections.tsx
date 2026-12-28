import { useState } from 'preact/hooks';
import { useApp } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import type { Asset, Category } from '../core/models.ts';
import { customOrder } from '../core/query.ts';
import { TRASH_RETENTION_DAYS } from '../data/library.ts';
import { t } from '../i18n/index.ts';
import { categoryTitle, presetTitle, timeText } from '../i18n/titles.ts';
import { AssetImage } from '../ui/asset.tsx';
import {
  Card, ConfirmSheet, EditorSheet, EmptyState, Field, FieldGroup, IconButton, Page, type Confirmation,
} from '../ui/basics.tsx';
import { CATEGORY_SYMBOLS, CategoryIcon, Icon, safeColor, type CategorySymbol } from '../ui/icons.tsx';
import { MoveButtons } from './settings.tsx';

const SYMBOL_NAMES: Readonly<Record<CategorySymbol, string>> = t.symbol;
const COLORS = [
  ['4DA3FF', t.color.blue], ['7C8CFF', t.color.indigo], ['C77DFF', t.color.purple], ['FF6F91', t.color.pink],
  ['E07A5F', t.color.terracotta], ['FF9F45', t.color.orange], ['F2C14E', t.color.yellow], ['6BCB77', t.color.green],
  ['2EC4B6', t.color.teal], ['8D99AE', t.color.gray],
] as const;

export function CategoriesPage() {
  const { perform, state: { categories, assets } } = useApp();
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const askToDelete = (category: Category) => {
    setEditing(null);
    setConfirmation({
      title: t.category.deleteTitle(categoryTitle(category)), message: t.category.deleteMessage,
      action: t.common.delete, isDestructive: true,
      onConfirm: () => void perform((library) => library.deleteCategory(category.id)),
    });
  };
  return (
    <Page
      title={t.settings.categories} showsBack
      actions={<IconButton icon="add" label={t.category.add} onClick={() => setEditing('new')} />}
    >
      <Card>
        {categories.map((category, index) => (
          <div key={category.id} class="reorder-row">
            <button type="button" class="row" onClick={() => setEditing(category)}>
              <CategoryIcon symbol={category.symbol} color={category.colorHex} />
              <span class="row-text">{categoryTitle(category)}</span>
              <span class="muted">{assets.filter((asset) => asset.categoryID === category.id && !asset.deletedAt).length}</span>
            </button>
            <MoveButtons
              canMoveUp={index > 0} canMoveDown={index < categories.length - 1}
              onMove={(step) => void perform((library) => library.moveCategory(category.id, step))}
            />
          </div>
        ))}
      </Card>
      {editing && (
        <CategorySheet
          category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDelete={askToDelete}
        />
      )}
      <ConfirmSheet request={confirmation} onClose={() => setConfirmation(null)} />
    </Page>
  );
}

/** category 为 null 时新增。 */
function CategorySheet({ category, onClose, onDelete }: {
  category: Category | null; onClose: () => void; onDelete: (category: Category) => void;
}) {
  const { perform } = useApp();
  const preset = presetTitle(category?.presetKey ?? null);
  const [name, setName] = useState(category?.name || (preset ?? ''));
  const [symbol, setSymbol] = useState(category?.symbol ?? 'tag');
  const [colorHex, setColorHex] = useState(category?.colorHex ?? '4DA3FF');
  const trimmed = name.trim();
  // 名称没改过的预置分类继续跟随系统语言。
  const save = () => perform((library) =>
    library.saveCategory(category?.id ?? null, { name: trimmed === preset ? '' : trimmed, symbol, colorHex }),
  );
  return (
    <EditorSheet title={category ? t.category.edit : t.category.add} canSave={trimmed !== ''} onSave={save} onClose={onClose}>
      <Field label={t.field.name}>
        <input type="text" value={name} autocomplete="off" onInput={(event) => setName(event.currentTarget.value)} />
      </Field>
      <FieldGroup label={t.category.icon}>
        <div class="options" role="group" aria-label={t.category.icon}>
          {CATEGORY_SYMBOLS.map((key) => (
            <button
              key={key} type="button" aria-label={SYMBOL_NAMES[key]} aria-pressed={key === symbol}
              onClick={() => setSymbol(key)}
            >
              <CategoryIcon symbol={key} color={colorHex} />
            </button>
          ))}
        </div>
      </FieldGroup>
      <FieldGroup label={t.category.color}>
        <div class="options" role="group" aria-label={t.category.color}>
          {COLORS.map(([color, label]) => (
            <button
              key={color} type="button" aria-label={label} aria-pressed={color === colorHex}
              onClick={() => setColorHex(color)}
            >
              <span class="color-dot" style={{ background: safeColor(color) }} />
            </button>
          ))}
        </div>
      </FieldGroup>
      {category && (
        <button type="button" class="button destructive-text" onClick={() => onDelete(category)}>
          <Icon name="delete" size={18} />{t.common.delete}
        </button>
      )}
    </EditorSheet>
  );
}

/** 自定义排序。置顶物品始终在前，因此只在各自的分组内有意义。 */
export function ReorderPage() {
  const { perform, state } = useApp();
  const assets = customOrder(state.assets);
  return (
    <Page title={t.sort.reorder} showsBack>
      <Card>
        {assets.map((asset, index) => (
          <div key={asset.id} class="reorder-row">
            <span class="row">
              <span class="thumbnail"><AssetImage asset={asset} /></span>
              <span class="row-text">{asset.name}</span>
              {asset.isPinned && <Icon name="pin" size={16} />}
            </span>
            <MoveButtons
              canMoveUp={assets[index - 1]?.isPinned === asset.isPinned}
              canMoveDown={assets[index + 1]?.isPinned === asset.isPinned}
              onMove={(step) => void perform((library) => library.moveAsset(asset.id, step))}
            />
          </div>
        ))}
      </Card>
    </Page>
  );
}

export function ArchivePage() {
  const { perform, state } = useApp();
  const assets = state.assets.filter((asset) => asset.isArchived && !asset.deletedAt);
  return (
    <Page title={t.settings.archive} showsBack>
      {assets.length === 0
        ? <EmptyState icon="archive" title={t.detail.archiveEmpty} message={t.detail.archiveHint} />
        : (
          <Card>
            {assets.map((asset) => (
              <StoredRow
                key={asset.id} asset={asset} action={t.detail.unarchive}
                onAction={() => void perform((library) => library.setArchived(asset.id, false))}
              />
            ))}
            <p class="muted small">{t.detail.archiveHint}</p>
          </Card>
        )}
    </Page>
  );
}

export function TrashPage() {
  const { perform, state } = useApp();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const assets = state.assets.filter((asset) => asset.deletedAt);
  const confirm = (title: string, items: readonly Asset[]) => setConfirmation({
    title, message: t.backup.eraseFinalMessage, action: t.trash.deleteForever, isDestructive: true,
    onConfirm: () => void perform((library) => library.deletePermanently(items.map((asset) => asset.id))),
  });
  return (
    <Page
      title={t.settings.trash} showsBack
      actions={assets.length > 0 && (
        <button type="button" class="button destructive-text" onClick={() => confirm(t.trash.emptyTitle, assets)}>
          {t.trash.emptyAction}
        </button>
      )}
    >
      {assets.length === 0
        ? <EmptyState icon="delete" title={t.trash.empty} message={t.trash.hint(TRASH_RETENTION_DAYS)} />
        : (
          <Card>
            {assets.map((asset) => (
              <StoredRow
                key={asset.id} asset={asset} action={t.trash.restore} detail={timeText(asset.deletedAt!)}
                onAction={() => void perform((library) => library.restoreFromTrash(asset.id))}
                onDelete={() => confirm(t.trash.deleteTitle(asset.name), [asset])}
              />
            ))}
            <p class="muted small">{t.trash.hint(TRASH_RETENTION_DAYS)}</p>
          </Card>
        )}
      <ConfirmSheet request={confirmation} onClose={() => setConfirmation(null)} />
    </Page>
  );
}

function StoredRow({ asset, action, detail, onAction, onDelete }: {
  asset: Asset; action: string; detail?: string; onAction: () => void; onDelete?: () => void;
}) {
  return (
    <div class="reorder-row">
      <a class="row" href={hrefTo('asset', asset.id)}>
        <span class="row-text">
          <span>{asset.name}</span>
          {detail && <span class="muted small">{detail}</span>}
        </span>
      </a>
      <button type="button" class="button is-small" onClick={onAction}>{action}</button>
      {onDelete && <IconButton icon="delete" label={t.trash.deleteForever} onClick={onDelete} />}
    </div>
  );
}
