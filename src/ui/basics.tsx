import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useNavigation } from '../app/router.ts';
import { t } from '../i18n/index.ts';
import { Icon, type IconName } from './icons.tsx';

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

export function IconButton({ icon, label, onClick, disabled }: {
  icon: IconName; label: string; onClick: () => void; disabled?: boolean;
}) {
  return (
    <button type="button" class="icon-button" aria-label={label} title={label} onClick={() => onClick()} disabled={disabled}>
      <Icon name={icon} />
    </button>
  );
}

/** 页面骨架：标题栏加内容。showsBack 用于二级页面。 */
export function Page({ title, showsBack = false, actions, children }: {
  title: string; showsBack?: boolean; actions?: ComponentChildren; children: ComponentChildren;
}) {
  const { goBack } = useNavigation();
  useLayoutEffect(() => {
    document.title = `${title} · ${t.app.appName}`;
  }, [title]);
  return (
    <div class="page">
      <header class={cx('page-header', showsBack && 'is-secondary')}>
        {showsBack && <IconButton icon="back" label={t.common.back} onClick={goBack} />}
        <h1>{title}</h1>
        <div class="page-actions">{actions}</div>
      </header>
      <main class="page-content">{children}</main>
    </div>
  );
}

export function Card({ title, accessory, children }: {
  title?: string; accessory?: ComponentChildren; children: ComponentChildren;
}) {
  return (
    <section class="card">
      {title && (
        <div class="card-header">
          <h2>{title}</h2>
          {accessory}
        </div>
      )}
      {children}
    </section>
  );
}

/** 左标签右数值，放不下时自动换行。 */
export function ValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div class="value-row">
      <span class="muted">{label}</span>
      <span class="value">{value}</span>
    </div>
  );
}

/** 小标题加大数字。 */
export function Metric({ label, value, isHero = false }: { label: string; value: string; isHero?: boolean }) {
  return (
    <div class={cx('metric', isHero && 'is-hero')}>
      <span class="muted">{label}</span>
      <strong style={{ '--length': value.length }}>{value}</strong>
    </div>
  );
}

export function EmptyState({ icon, title, message, children }: {
  icon: IconName; title: string; message: string; children?: ComponentChildren;
}) {
  return (
    <div class="empty">
      <span class="empty-icon"><Icon name={icon} size={36} /></span>
      <h2>{title}</h2>
      <p class="muted">{message}</p>
      {children}
    </div>
  );
}

export interface Choice<T extends string> {
  readonly value: T;
  readonly label: string;
}

/** 少量选项并排显示。 */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly Choice<T>[]; value: T; onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset class="segmented">
      <legend class="visually-hidden">{label}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name={name} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** 标签在上、控件在下，用于单选组等不能放进 label 的控件。 */
export function FieldGroup({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="field is-stacked">
      <span aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

export function Select<T extends string>({ value, options, onChange }: {
  value: T; options: readonly Choice<T>[]; onChange: (value: T) => void;
}) {
  return (
    <select value={value} onChange={(event) => onChange(event.currentTarget.value as T)}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

export function Toggle({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label class="field toggle">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
    </label>
  );
}

/** 从底部弹出的面板。手机上贴底，宽屏上居中。 */
export function Sheet({ title, onClose, children }: {
  title: string; onClose: () => void; children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleID = useId();
  // 按下和松开都在面板外才算点外面，否则拖选文字时会误关。只有一头在外面时，click 的目标也是面板本身，所以要看坐标。
  const startedOutside = useRef(false);
  const isOutside = (event: MouseEvent) => {
    const { left, right, top, bottom } = ref.current!.getBoundingClientRect();
    const isInside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
    return event.target === ref.current && !isInside;
  };
  useLayoutEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-labelledby={titleID}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        startedOutside.current = isOutside(event);
      }}
      onClick={(event) => startedOutside.current && isOutside(event) && onClose()}
    >
      <div class="sheet-body">
        <h2 id={titleID}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

/** 带取消和保存按钮的编辑面板。onSave 返回 true 时关闭。 */
export function EditorSheet({ title, canSave, onSave, onClose, children }: {
  title: string; canSave: boolean; onSave: () => Promise<boolean>; onClose: () => void; children: ComponentChildren;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const save = async () => {
    setIsSaving(true);
    if (await onSave()) onClose();
    else setIsSaving(false);
  };
  // 保存完成前不能关闭，否则再次打开时看到和保存的都是旧内容。
  const close = () => {
    if (!isSaving) onClose();
  };
  return (
    <Sheet title={title} onClose={close}>
      <form
        class="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave && !isSaving) void save();
        }}
      >
        {children}
        <div class="button-row">
          <button type="button" class="button" onClick={close} disabled={isSaving}>{t.common.cancel}</button>
          <button type="submit" class="button is-primary" disabled={!canSave || isSaving}>{t.common.save}</button>
        </div>
      </form>
    </Sheet>
  );
}

export interface Confirmation {
  readonly title: string;
  readonly message?: string;
  readonly action: string;
  readonly isDestructive?: boolean;
  readonly onConfirm: () => void;
}

export function ConfirmSheet({ request, onClose }: { request: Confirmation | null; onClose: () => void }) {
  if (!request) return null;
  return (
    <Sheet title={request.title} onClose={onClose}>
      {request.message && <p class="muted">{request.message}</p>}
      <div class="button-row">
        <button type="button" class="button" onClick={onClose}>{t.common.cancel}</button>
        <button
          type="button"
          class={cx('button', request.isDestructive ? 'is-destructive' : 'is-primary')}
          onClick={() => {
            onClose();
            request.onConfirm();
          }}
        >
          {request.action}
        </button>
      </div>
    </Sheet>
  );
}

export interface MenuItem {
  readonly icon: IconName;
  readonly label: string;
  readonly isDestructive?: boolean;
  readonly onSelect: () => void;
}

export function MenuButton({ items }: { items: readonly MenuItem[] }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <IconButton icon="more" label={t.common.more} onClick={() => setIsOpen(true)} />
      {isOpen && (
        <Sheet title={t.common.more} onClose={() => setIsOpen(false)}>
          <div class="menu">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                class={cx(item.isDestructive && 'destructive-text')}
                onClick={() => {
                  setIsOpen(false);
                  item.onSelect();
                }}
              >
                <Icon name={item.icon} />
                {item.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
