import { useState } from 'preact/hooks';
import { reasonOf, useApp } from '../app/context.ts';
import { BackupError, decodeBackup, planMerge, type BackupDocument } from '../core/backup.ts';
import { exportCsv } from '../core/csv.ts';
import { sampleAssets } from '../data/samples.ts';
import { t } from '../i18n/index.ts';
import { backupProblemText, modeTitle, statusTitle, timeText } from '../i18n/titles.ts';
import { exportFile } from '../platform/host.ts';
import { Card, ConfirmSheet, Page, Sheet, ValueRow, type Confirmation } from '../ui/basics.tsx';
import { Icon } from '../ui/icons.tsx';

export function BackupPage() {
  const app = useApp();
  const { library, perform, showNotice, state, today } = app;
  const [incoming, setIncoming] = useState<BackupDocument | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const samples = state.assets.filter((asset) => asset.isSample).length;

  const share = async (name: string, mime: string, parts: readonly string[] | AsyncIterable<string>) => {
    setExporting(mime);
    try {
      await exportFile(name, mime, parts);
    } catch (error) {
      showNotice({ title: t.error.title, message: t.backup.exportFailed(reasonOf(error)) });
    } finally {
      setExporting(null);
    }
  };
  const exportJson = () => share(`Feel-${today}.json`, 'application/json', library.exportBackup());
  const exportList = () => share(`Feel-${today}.csv`, 'text/csv', [
    exportCsv(state.assets, today, app.calculator, {
      headers: csvHeaders(), status: statusTitle, mode: modeTitle, categoryNames: app.categoryNames,
    }),
  ]);
  /** 图片多时要等几秒。期间不能再点，点过的一行显示正在处理。 */
  const exportRow = (mime: string, label: string, onClick: () => Promise<void>) => (
    <button type="button" class="row" disabled={exporting !== null} onClick={onClick}>
      <span class="row-text">{label}</span>
      {exporting === mime ? <span class="value muted small">{t.common.loading}</span> : <Icon name="chevron" size={18} />}
    </button>
  );
  const open = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      setIncoming(decodeBackup(await file.text()));
    } catch (error) {
      const message = error instanceof BackupError ? backupProblemText(error) : t.backup.readFailed(reasonOf(error));
      showNotice({ title: t.error.title, message });
    }
  };
  const eraseAll = () => setConfirmation({
    title: t.backup.eraseTitle, message: t.backup.eraseMessage, action: t.backup.eraseContinue, isDestructive: true,
    onConfirm: () => setConfirmation({
      title: t.backup.eraseFinalTitle, message: t.backup.eraseFinalMessage, action: t.backup.erase, isDestructive: true,
      onConfirm: async () => {
        if (await perform((library) => library.deleteEverything())) showNotice({ title: t.backup.erased });
      },
    }),
  });

  return (
    <Page title={t.settings.backup} showsBack>
      <Card>
        {exportRow('application/json', t.backup.exportJSON, exportJson)}
        {exportRow('text/csv', t.backup.exportCSV, exportList)}
        <p class="muted small">{t.backup.exportHint}</p>
        {/* 读屏软件不会朗读按钮里文字的变化。 */}
        <p class="visually-hidden" role="status">{exporting !== null && t.common.loading}</p>
      </Card>
      <Card>
        <label class="row">
          <span class="row-text">{t.backup.importJSON}</span><Icon name="chevron" size={18} />
          {/* 手机上同时只能打开一个系统界面。如果这时在选择文件，分享或保存界面就打不开。 */}
          <input
            type="file" accept=".json,application/json" class="visually-hidden" disabled={exporting !== null} onChange={open}
          />
        </label>
        <p class="muted small">{t.backup.importHint}</p>
      </Card>
      <Card title={t.sample.title}>
        <button
          type="button" class="row"
          onClick={async () => {
            if (await perform((library) => library.importSamples(sampleAssets(today)))) showNotice({ title: t.sample.imported });
          }}
        >
          <span class="row-text">{t.sample.importAction}</span>
        </button>
        {samples > 0 && (
          <button
            type="button" class="row destructive-text"
            onClick={() => setConfirmation({
              title: t.sample.deleteTitle, message: t.backup.eraseFinalMessage, action: t.common.delete, isDestructive: true,
              onConfirm: () => void perform((library) => library.deleteSamples()),
            })}
          >
            <span class="row-text">{t.sample.deleteAction(samples)}</span>
          </button>
        )}
      </Card>
      <Card>
        <button type="button" class="row destructive-text" onClick={eraseAll}>
          <span class="row-text">{t.backup.erase}</span>
        </button>
      </Card>
      {incoming && (
        <ImportSheet document={incoming} onClose={() => setIncoming(null)} onReplace={() => {
          setIncoming(null);
          setConfirmation({
            title: t.backup.replaceTitle, message: t.backup.replaceHint, action: t.backup.replace, isDestructive: true,
            onConfirm: async () => {
              if (await perform((library) => library.replaceAll(incoming))) showNotice({ title: t.backup.imported });
            },
          });
        }} />
      )}
      <ConfirmSheet request={confirmation} onClose={() => setConfirmation(null)} />
    </Page>
  );
}

function ImportSheet({ document, onClose, onReplace }: {
  document: BackupDocument; onClose: () => void; onReplace: () => void;
}) {
  const { perform, showNotice, state } = useApp();
  const plan = planMerge(state.assets, document.assets);
  const merge = async () => {
    onClose();
    if (await perform((library) => library.merge(document))) showNotice({ title: t.backup.imported });
  };
  return (
    <Sheet title={t.backup.previewTitle} onClose={onClose}>
      <ValueRow label={t.backup.exportedAt} value={timeText(document.exportedAt)} />
      <ValueRow label={t.backup.itemCount} value={String(document.assets.length)} />
      <ValueRow label={t.backup.categoryCount} value={String(document.categories.length)} />
      <ValueRow label={t.backup.imageCount} value={String(document.images.size)} />
      <hr />
      <button type="button" class="button is-primary" onClick={merge}>{t.backup.merge}</button>
      <p class="muted small">{t.backup.mergeHint(plan.inserted.size, plan.updated.size, plan.skipped.size)}</p>
      <button type="button" class="button destructive-text" onClick={onReplace}>{t.backup.replace}</button>
      <p class="muted small">{t.backup.replaceHint}</p>
      <button type="button" class="button" onClick={onClose}>{t.common.cancel}</button>
    </Sheet>
  );
}

/** 顺序与 core/csv.ts 的 row() 一致。 */
function csvHeaders(): string[] {
  return [
    t.field.name, t.field.category, t.field.tags, t.field.status, t.field.purchasePrice, t.field.purchaseDate,
    t.field.valuation, t.expense.total, t.field.retiredDate, t.field.soldDate, t.field.soldPrice, t.field.costMode,
    t.cost.heldDays, t.usage.total, t.cost.netCost, t.cost.unit, t.cost.target, t.field.note,
  ];
}
