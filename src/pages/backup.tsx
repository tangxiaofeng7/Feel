import { useState } from 'preact/hooks';
import { useApp } from '../app/context.ts';
import { BackupError, decodeBackup, encodeBackup, planMerge, type BackupDocument } from '../core/backup.ts';
import { exportCsv } from '../core/csv.ts';
import { sampleAssets } from '../data/samples.ts';
import { t } from '../i18n/index.ts';
import { modeTitle, statusTitle, timeText } from '../i18n/titles.ts';
import { exportFile } from '../platform/host.ts';
import { Card, ConfirmSheet, Page, Sheet, ValueRow, type Confirmation } from '../ui/basics.tsx';
import { Icon } from '../ui/icons.tsx';

export function BackupPage() {
  const app = useApp();
  const { library, perform, showNotice, state, today } = app;
  const [incoming, setIncoming] = useState<BackupDocument | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const samples = state.assets.filter((asset) => asset.isSample).length;

  const share = async (name: string, mime: string, makeText: () => Promise<string>) => {
    try {
      await exportFile(name, mime, await makeText());
    } catch (error) {
      showNotice({ title: t.error.title, message: t.backup.exportFailed(reasonOf(error)) });
    }
  };
  const exportJson = () => share(`Feel-${today}.json`, 'application/json', async () => encodeBackup(await library.makeBackup()));
  const exportList = () => share(`Feel-${today}.csv`, 'text/csv', async () =>
    exportCsv(state.assets, today, app.calculator, {
      headers: csvHeaders(), status: statusTitle, mode: modeTitle, categoryNames: app.categoryNames,
    }),
  );
  const open = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      setIncoming(decodeBackup(await file.text()));
    } catch (error) {
      showNotice({ title: t.error.title, message: importErrorText(error) });
    }
  };
  const eraseAll = () => setConfirmation({
    title: t.backup.eraseTitle, message: t.backup.eraseMessage, action: t.backup.eraseContinue, isDestructive: true,
    onConfirm: () => setConfirmation({
      title: t.backup.eraseFinalTitle, message: t.backup.eraseFinalMessage, action: t.backup.erase, isDestructive: true,
      onConfirm: async () => {
        if (await perform(() => library.deleteEverything())) showNotice({ title: t.backup.erased });
      },
    }),
  });

  return (
    <Page title={t.settings.backup} showsBack>
      <Card>
        <button type="button" class="row" onClick={exportJson}>
          <span class="row-text">{t.backup.exportJSON}</span><Icon name="chevron" size={18} />
        </button>
        <button type="button" class="row" onClick={exportList}>
          <span class="row-text">{t.backup.exportCSV}</span><Icon name="chevron" size={18} />
        </button>
        <p class="muted small">{t.backup.exportHint}</p>
      </Card>
      <Card>
        <label class="row">
          <span class="row-text">{t.backup.importJSON}</span><Icon name="chevron" size={18} />
          <input type="file" accept=".json,application/json" class="visually-hidden" onChange={open} />
        </label>
        <p class="muted small">{t.backup.importHint}</p>
      </Card>
      <Card title={t.sample.title}>
        <button
          type="button" class="row"
          onClick={async () => {
            if (await perform(() => library.importSamples(sampleAssets(today)))) showNotice({ title: t.sample.imported });
          }}
        >
          <span class="row-text">{t.sample.importAction}</span>
        </button>
        {samples > 0 && (
          <button
            type="button" class="row destructive-text"
            onClick={() => setConfirmation({
              title: t.sample.deleteTitle, message: t.backup.eraseFinalMessage, action: t.common.delete, isDestructive: true,
              onConfirm: () => void perform(() => library.deleteSamples()),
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
              if (await perform(() => library.replaceAll(incoming))) showNotice({ title: t.backup.imported });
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
  const { library, perform, showNotice, state } = useApp();
  const plan = planMerge(state.assets, document.assets);
  const merge = async () => {
    onClose();
    if (await perform(() => library.merge(document))) showNotice({ title: t.backup.imported });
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

function importErrorText(error: unknown): string {
  if (!(error instanceof BackupError)) return t.backup.readFailed(reasonOf(error));
  switch (error.problem) {
    case 'unreadable': return t.backup.unreadable;
    case 'notFeelBackup': return t.backup.notFeel;
    case 'newerVersion': return t.backup.newerVersion;
    case 'duplicateIdentifier':
    case 'brokenReference': return t.backup.inconsistent;
    case 'invalidAsset': return t.backup.invalidAsset(error.assetName);
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
