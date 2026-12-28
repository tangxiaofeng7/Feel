import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../app/context.ts';
import { CropGeometry, MAX_CROP_SCALE, type Point } from '../core/crop.ts';
import type { Asset } from '../core/models.ts';
import { t } from '../i18n/index.ts';
import { cropPhoto, cutOutPhoto, importPhoto, loadPhoto, outlinePhoto } from '../platform/photos.ts';
import { AssetImage } from './asset.tsx';
import { Sheet } from './basics.tsx';
import { Icon, type IconName } from './icons.tsx';

/** 选图、拍照、裁剪、去背景和贴纸白边。 */
export function ImageEditor({ asset, image, original, isChanged, onChange, isBusy, onBusyChange }: {
  asset: Asset; image: string | null; original: string | null; isChanged: boolean;
  onChange: (image: string | null | undefined) => void;
  /** 正在处理图片。由页面保管，这时不能保存，离开前也要提醒。 */
  isBusy: boolean; onBusyChange: (isBusy: boolean) => void;
}) {
  const { showNotice } = useApp();
  const [isCropping, setIsCropping] = useState(false);
  /** 去背景和加白边都从这张底图开始，重复点按不会叠加。 */
  const [plain, setPlain] = useState<string | null>(null);

  const run = async (work: () => Promise<string | null>, isPlain: boolean) => {
    onBusyChange(true);
    try {
      // 先让“正在处理”显示出来，再占用主线程。
      await new Promise((resolve) => setTimeout(resolve, 50));
      const result = await work();
      if (result === null) {
        showNotice({ title: t.image.cutout, message: t.image.cutoutFailed });
        return;
      }
      onChange(result);
      if (isPlain) setPlain(result);
    } catch {
      showNotice({ title: t.error.title, message: t.image.loadFailed });
    } finally {
      onBusyChange(false);
    }
  };
  const pick = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void run(() => importPhoto(file), true);
  };
  const tool = (icon: IconName, label: string, onClick: () => void) => (
    <button type="button" class="tool" disabled={isBusy} onClick={onClick}><Icon name={icon} />{label}</button>
  );
  const source = plain ?? image;

  return (
    <section class="card image-editor" aria-label={t.image.preview}>
      <div class="image-stage" aria-busy={isBusy}>
        <AssetImage asset={asset} preview={image} />
        {isBusy && <span class="busy" role="status">{t.common.loading}</span>}
      </div>
      <div class="tools">
        <label class="tool">
          <Icon name="library" />{image ? t.image.change : t.image.library}
          <input type="file" accept="image/*" class="visually-hidden" disabled={isBusy} onChange={pick} />
        </label>
        <label class="tool">
          <Icon name="camera" />{t.image.camera}
          <input type="file" accept="image/*" capture="environment" class="visually-hidden" disabled={isBusy} onChange={pick} />
        </label>
        {image && source && (
          <>
            {tool('crop', t.image.crop, () => setIsCropping(true))}
            {tool('cutout', t.image.cutout, () => void run(() => cutOutPhoto(source), true))}
            {tool('sticker', t.image.sticker, () => void run(() => outlinePhoto(source), false))}
            {tool('delete', t.image.remove, () => {
              onChange(null);
              setPlain(null);
            })}
          </>
        )}
        {isChanged && original !== null && tool('undo', t.image.revert, () => {
          onChange(undefined);
          setPlain(null);
        })}
      </div>
      {isCropping && image && (
        <CropSheet
          image={image} onClose={() => setIsCropping(false)}
          onCrop={(geometry, scale, offset) => void run(() => cropPhoto(image, geometry.cropBox(scale, offset)), true)}
        />
      )}
    </section>
  );
}

/** 单指拖动、双指或滑块缩放；方向键也可以移动。 */
function CropSheet({ image, onClose, onCrop }: {
  image: string; onClose: () => void; onCrop: (geometry: CropGeometry, scale: number, offset: Point) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<CropGeometry | null>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const pointers = useRef(new Map<number, Point>());

  useLayoutEffect(() => {
    let isCurrent = true;
    void loadPhoto(image).then(({ naturalWidth, naturalHeight }) => {
      if (isCurrent && frame.current) setGeometry(new CropGeometry(naturalWidth, naturalHeight, frame.current.clientWidth));
    });
    return () => void (isCurrent = false);
  }, [image]);

  const zoomTo = (next: number) => {
    if (!geometry) return;
    const clamped = geometry.clampScale(next);
    const ratio = clamped / scale;
    setScale(clamped);
    setOffset(geometry.clampOffset({ x: offset.x * ratio, y: offset.y * ratio }, clamped));
  };
  const move = (dx: number, dy: number) =>
    geometry && setOffset(geometry.clampOffset({ x: offset.x + dx, y: offset.y + dy }, scale));

  const onPointerMove = (event: PointerEvent) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    if (other) {
      const gap = (point: Point) => Math.max(Math.hypot(point.x - other.x, point.y - other.y), 1);
      zoomTo((scale * gap(next)) / gap(previous));
    } else {
      move(next.x - previous.x, next.y - previous.y);
    }
  };
  const release = (event: PointerEvent) => void pointers.current.delete(event.pointerId);
  const size = geometry?.displayedSize(scale);
  const arrows: Record<string, [number, number]> = {
    ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10],
  };

  return (
    <Sheet title={t.image.crop} onClose={onClose}>
      <p class="muted">{t.image.zoomHint}</p>
      <div
        ref={frame} class="crop-frame" tabIndex={0} role="group" aria-label={t.image.zoomHint}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }}
        onPointerMove={onPointerMove} onPointerUp={release} onPointerCancel={release}
        onKeyDown={(event) => {
          const step = arrows[event.key];
          if (!step) return;
          event.preventDefault();
          move(...step);
        }}
      >
        {size && (
          <img
            src={image} alt="" draggable={false}
            style={{
              width: `${size.width}px`, height: `${size.height}px`,
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
            }}
          />
        )}
      </div>
      <input
        type="range" min={1} max={MAX_CROP_SCALE} step={0.01} value={scale} aria-label={t.image.zoom}
        onInput={(event) => zoomTo(Number(event.currentTarget.value))}
      />
      <div class="button-row">
        <button type="button" class="button" onClick={onClose}>{t.common.cancel}</button>
        <button
          type="button" class="button is-primary" disabled={!geometry}
          onClick={() => {
            if (geometry) onCrop(geometry, scale, offset);
            onClose();
          }}
        >
          {t.common.done}
        </button>
      </div>
    </Sheet>
  );
}
