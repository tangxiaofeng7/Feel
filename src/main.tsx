import './styles.css';
import { render } from 'preact';
import { App } from './app/app.tsx';
import { loadLibrary, NewerLibraryError } from './data/library-file.ts';
import { Library } from './data/library.ts';
import { isChinese, t } from './i18n/index.ts';
import { openFileStore } from './platform/host.ts';
import { EmptyState } from './ui/basics.tsx';

const root = document.getElementById('app')!;
document.documentElement.lang = isChinese ? 'zh-CN' : 'en';

async function start(): Promise<void> {
  const files = openFileStore();
  const { state, wasRecovered } = await loadLibrary(files);
  const library = new Library(files, state);
  try {
    await library.purgeExpiredTrash();
  } catch (error) {
    // 清理失败不影响使用，下次启动会重试。
    console.warn('Could not purge the trash', error);
  }
  const notice = wasRecovered ? { title: t.error.title, message: t.error.recovered } : null;
  render(<App library={library} initialNotice={notice} />, root);
}

start().catch((error: unknown) => {
  const reason = error instanceof Error ? error.message : String(error);
  const message = error instanceof NewerLibraryError ? t.error.storeNewer : t.error.storeMessage(reason);
  render(<EmptyState icon="alert" title={t.error.storeTitle} message={message} />, root);
});
