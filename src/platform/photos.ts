import type { CropBox } from '../core/crop.ts';
import { addStickerOutline, hasTransparency, removePlainBackground, type Pixels } from '../core/pixels.ts';

const MAX_SIZE = 1200;

/** 不能用 decode()：它把整张图解码到缓存，放不下就报错。画到画布时才解码，没有这个限制。 */
export function loadPhoto(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The image could not be loaded'));
    image.src = url;
  });
}

/** 统一方向、缩小尺寸，并通过重新编码去掉 EXIF（包含拍摄位置）。 */
export async function importPhoto(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadPhoto(url);
    const scale = Math.min(MAX_SIZE / Math.max(image.naturalWidth, image.naturalHeight, 1), 1);
    const width = Math.max(Math.round(image.naturalWidth * scale), 1);
    const height = Math.max(Math.round(image.naturalHeight * scale), 1);
    const context = createContext(width, height);
    context.drawImage(image, 0, 0, width, height);
    return encode(context);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function cropPhoto(url: string, box: CropBox): Promise<string> {
  const image = await loadPhoto(url);
  const size = Math.max(Math.round(Math.min(box.size, MAX_SIZE)), 1);
  const context = createContext(size, size);
  context.drawImage(image, box.x, box.y, box.size, box.size, 0, 0, size, size);
  return encode(context);
}

/** 背景不够干净时返回 null，由调用方保留原图。 */
export async function cutOutPhoto(url: string): Promise<string | null> {
  const result = removePlainBackground(await readPixels(url));
  return result && writePixels(result);
}

export async function outlinePhoto(url: string): Promise<string> {
  return writePixels(addStickerOutline(await readPixels(url)));
}

async function readPixels(url: string): Promise<Pixels> {
  const image = await loadPhoto(url);
  const context = createContext(image.naturalWidth, image.naturalHeight);
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
}

function writePixels({ width, height, data }: Pixels): string {
  const context = createContext(width, height);
  const image = context.createImageData(width, height);
  image.data.set(data);
  context.putImageData(image, 0, 0);
  return encode(context);
}

/** 带透明通道的存 PNG，其余存 JPEG。 */
function encode(context: CanvasRenderingContext2D): string {
  const { canvas } = context;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return hasTransparency(pixels) ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
}

function createContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas is not available');
  return context;
}
