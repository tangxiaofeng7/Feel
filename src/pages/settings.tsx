import type { ComponentChildren } from 'preact';
import { useApp } from '../app/context.ts';
import { hrefTo } from '../app/router.ts';
import { Decimal } from '../core/decimal.ts';
import {
  ACCENTS, ASSET_SORTS, CARD_STYLES, DAY_COUNTINGS, DENSITIES, LAYOUTS, THEMES, TOTAL_SCOPES, VALUE_BASES,
} from '../core/enums.ts';
import { CURRENCIES } from '../core/money.ts';
import { moved, type Step } from '../core/order.ts';
import type { SettingsChange } from '../data/library.ts';
import { t } from '../i18n/index.ts';
import { sortTitle } from '../i18n/titles.ts';
import { isInsideApp } from '../platform/host.ts';
import { Card, Field, FieldGroup, IconButton, Page, Segmented, Select, Toggle, ValueRow } from '../ui/basics.tsx';
import { Icon } from '../ui/icons.tsx';
import { SortDirection } from './home.tsx';

const REPOSITORY = 'https://github.com/tangxiaofeng7/Feel';

export function SettingsPage() {
  const { state: { assets } } = useApp();
  const archived = assets.filter((asset) => asset.isArchived && !asset.deletedAt).length;
  const trashed = assets.filter((asset) => asset.deletedAt).length;
  return (
    <Page title={t.tab.settings}>
      <Card title={t.settings.personalize}>
        <SettingsLink page="appearance">{t.settings.appearance}</SettingsLink>
        <SettingsLink page="home-settings">{t.settings.home}</SettingsLink>
        <SettingsLink page="categories">{t.settings.categories}</SettingsLink>
        <SettingsLink page="calculation">{t.settings.calculation}</SettingsLink>
      </Card>
      <Card title={t.settings.data}>
        <SettingsLink page="backup">{t.settings.backup}</SettingsLink>
        <SettingsLink page="archive" count={archived}>{t.settings.archive}</SettingsLink>
        <SettingsLink page="trash" count={trashed}>{t.settings.trash}</SettingsLink>
      </Card>
      <Card title={t.settings.about}>
        <ValueRow label={t.about.version} value={__APP_VERSION__} />
        <ValueRow label={t.about.license} value="MIT" />
        <a class="row" href={REPOSITORY} target="_blank" rel="noreferrer">
          <span class="row-text">{t.about.repository}</span><Icon name="chevron" size={18} />
        </a>
        <p class="muted small">{isInsideApp ? t.about.privacyText : t.about.exportNote}</p>
      </Card>
    </Page>
  );
}

function SettingsLink({ page, count, children }: { page: string; count?: number; children: ComponentChildren }) {
  return (
    <a class="row" href={hrefTo(page)}>
      <span class="row-text">{children}</span>
      {count ? <span class="muted">{count}</span> : null}
      <Icon name="chevron" size={18} />
    </a>
  );
}

function useSettings() {
  const { perform, state: { settings } } = useApp();
  return { settings, update: (change: SettingsChange) => void perform((library) => library.updateSettings(change)) };
}

export function AppearancePage() {
  const { settings, update } = useSettings();
  return (
    <Page title={t.settings.appearance} showsBack>
      <Card title={t.appearance.theme}>
        <Segmented
          label={t.appearance.theme} value={settings.theme} onChange={(theme) => update({ theme })}
          options={THEMES.map((value) => ({ value, label: t.appearance[value] }))}
        />
      </Card>
      <Card title={t.appearance.accent}>
        <div class="swatches" role="group" aria-label={t.appearance.accent}>
          {ACCENTS.map((accent) => (
            <button
              key={accent} type="button" class="swatch" data-accent={accent} aria-pressed={settings.accent === accent}
              onClick={() => update({ accent })}
            >
              <span>{settings.accent === accent && <Icon name="check" size={18} />}</span>
              {t.accent[accent]}
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.appearance.cards}>
        <FieldGroup label={t.appearance.layout}>
          <Segmented
            label={t.appearance.layout} value={settings.layout} onChange={(layout) => update({ layout })}
            options={LAYOUTS.map((value) => ({ value, label: t.appearance[value] }))}
          />
        </FieldGroup>
        <FieldGroup label={t.appearance.cardStyle}>
          <Segmented
            label={t.appearance.cardStyle} value={settings.cardStyle} onChange={(cardStyle) => update({ cardStyle })}
            options={CARD_STYLES.map((value) => ({ value, label: t.appearance[value] }))}
          />
        </FieldGroup>
        <FieldGroup label={t.appearance.density}>
          <Segmented
            label={t.appearance.density} value={settings.density} onChange={(density) => update({ density })}
            options={DENSITIES.map((value) => ({ value, label: t.appearance[value] }))}
          />
        </FieldGroup>
      </Card>
    </Page>
  );
}

export function HomeSettingsPage() {
  const app = useApp();
  const { settings, update } = useSettings();
  const modules = settings.homeModules;
  return (
    <Page title={t.settings.home} showsBack>
      <Card title={t.settings.modules}>
        {modules.map((item, index) => (
          <div key={item.module} class="reorder-row">
            <Toggle
              label={t.module[item.module]} checked={item.isVisible}
              onChange={(isVisible) => update(({ homeModules }) => ({
                homeModules: homeModules.map((other) => (other.module === item.module ? { ...other, isVisible } : other)),
              }))}
            />
            <MoveButtons
              canMoveUp={index > 0} canMoveDown={index < modules.length - 1}
              onMove={(step) => update(({ homeModules }) => ({
                homeModules: moved(homeModules, (other) => other.module === item.module, step),
              }))}
            />
          </div>
        ))}
        <p class="muted small">{t.settings.modulesHint}</p>
      </Card>
      <Card title={t.settings.list}>
        <Field label={t.settings.defaultSort}>
          <Select
            value={settings.defaultSort} onChange={(defaultSort) => update({ defaultSort })}
            options={ASSET_SORTS.map((value) => ({ value, label: sortTitle(value) }))}
          />
        </Field>
        {settings.defaultSort === 'custom'
          ? <a class="row" href={hrefTo('reorder')}><span class="row-text">{t.sort.reorder}</span><Icon name="chevron" size={18} /></a>
          : <SortDirection />}
        <Toggle label={t.settings.showsRetired} checked={settings.showsRetired} onChange={(showsRetired) => update({ showsRetired })} />
        <Toggle label={t.settings.showsSold} checked={settings.showsSold} onChange={(showsSold) => update({ showsSold })} />
      </Card>
      <Card title={t.settings.newItem}>
        <Field label={t.settings.defaultCategory}>
          <Select
            value={settings.defaultCategoryID ?? ''} onChange={(id) => update({ defaultCategoryID: id || null })}
            options={[
              { value: '', label: t.category.none },
              ...app.state.categories.map(({ id }) => ({ value: id, label: app.categoryNames.get(id) ?? '' })),
            ]}
          />
        </Field>
      </Card>
    </Page>
  );
}

export function CalculationPage() {
  const { money } = useApp();
  const { settings, update } = useSettings();
  return (
    <Page title={t.settings.calculation} showsBack>
      <Card>
        <FieldGroup label={t.calculation.dayCounting}>
          <Segmented
            label={t.calculation.dayCounting} value={settings.dayCounting} onChange={(dayCounting) => update({ dayCounting })}
            options={DAY_COUNTINGS.map((value) => ({ value, label: t.calculation[value] }))}
          />
        </FieldGroup>
        <FieldGroup label={t.calculation.scope}>
          <Segmented
            label={t.calculation.scope} value={settings.totalScope} onChange={(totalScope) => update({ totalScope })}
            options={TOTAL_SCOPES.map((value) => ({ value, label: t.calculation[value] }))}
          />
        </FieldGroup>
        <FieldGroup label={t.calculation.basis}>
          <Segmented
            label={t.calculation.basis} value={settings.valueBasis} onChange={(valueBasis) => update({ valueBasis })}
            options={VALUE_BASES.map((value) => ({ value, label: t.calculation[value] }))}
          />
        </FieldGroup>
        <p class="muted small">{t.calculation.hint}</p>
      </Card>
      <Card title={t.calculation.money}>
        <Field label={t.calculation.currency}>
          <Select
            value={settings.currencyCode} onChange={(currencyCode) => update({ currencyCode })}
            options={CURRENCIES.map((value) => ({ value, label: value }))}
          />
        </Field>
        <FieldGroup label={t.calculation.digits}>
          <Segmented
            label={t.calculation.digits} value={String(settings.fractionDigits)}
            onChange={(digits) => update({ fractionDigits: Number(digits) })}
            options={['0', '1', '2'].map((value) => ({ value, label: value }))}
          />
        </FieldGroup>
        <ValueRow label={t.calculation.example} value={money.amount(Decimal.parse('12345.67')!)} />
        <p class="muted small">{t.calculation.moneyHint}</p>
      </Card>
    </Page>
  );
}

/** 用按钮而不是拖动来排序，触屏、键盘和读屏软件都能操作。 */
export function MoveButtons({ canMoveUp, canMoveDown, onMove }: {
  canMoveUp: boolean; canMoveDown: boolean; onMove: (step: Step) => void;
}) {
  return (
    <span class="move-buttons">
      <IconButton icon="up" label={t.common.moveUp} disabled={!canMoveUp} onClick={() => onMove(-1)} />
      <IconButton icon="down" label={t.common.moveDown} disabled={!canMoveDown} onClick={() => onMove(1)} />
    </span>
  );
}
