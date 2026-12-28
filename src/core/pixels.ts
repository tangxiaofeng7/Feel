/** RGBA 像素处理。只依赖数组，不依赖浏览器，方便测试。 */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** 与背景参考色的最大距离（RGB 欧氏距离的平方）。 */
const BACKGROUND_TOLERANCE = 38 ** 2;
/** 与相邻背景像素的最大差距，允许背景有平缓的明暗过渡。 */
const NEIGHBOR_TOLERANCE = 10 ** 2;

/**
 * 去除纯色背景：从图片四边向内蔓延，删掉与边缘颜色相近且连成一片的区域，再裁到剩余内容。
 * 背景不够干净，或几乎什么都没剩下时返回 null。
 */
export function removePlainBackground(source: Pixels): Pixels | null {
  const { width, height, data } = source;
  const border = borderIndexes(width, height);
  const reference = medianColor(data, border);
  const isBackground = new Uint8Array(width * height);
  const stack: number[] = [];

  const visit = (index: number, from: number | null) => {
    if (isBackground[index]) return;
    const offset = index * 4;
    const nearReference = distance(data, offset, reference) <= BACKGROUND_TOLERANCE;
    const nearNeighbor =
      from !== null &&
      distance(data, offset, [data[from * 4]!, data[from * 4 + 1]!, data[from * 4 + 2]!]) <= NEIGHBOR_TOLERANCE &&
      distance(data, offset, reference) <= BACKGROUND_TOLERANCE * 4;
    if (!nearReference && !nearNeighbor) return;
    isBackground[index] = 1;
    stack.push(index);
  };

  for (const index of border) visit(index, null);
  const removedOnBorder = border.filter((index) => isBackground[index]).length;
  if (removedOnBorder < border.length * 0.7) return null;

  let removed = 0;
  while (stack.length > 0) {
    const index = stack.pop()!;
    removed += 1;
    const x = index % width;
    if (x > 0) visit(index - 1, index);
    if (x < width - 1) visit(index + 1, index);
    if (index >= width) visit(index - width, index);
    if (index < width * (height - 1)) visit(index + width, index);
  }
  const removedShare = removed / (width * height);
  if (removedShare < 0.03 || removedShare > 0.985) return null;
  return cropToContent(applyMask(source, isBackground));
}

/** 沿不透明轮廓加一圈白边。普通照片得到圆角白框，去除背景后得到贴纸轮廓。 */
export function addStickerOutline(source: Pixels): Pixels {
  const radius = Math.max(Math.round(Math.max(source.width, source.height) * 0.025), 2);
  const padding = radius + 2;
  const width = source.width + padding * 2;
  const height = source.height + padding * 2;
  const data = new Uint8ClampedArray(width * height * 4);
  const distances = new Float32Array(width * height).fill(1e6);

  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const alpha = source.data[(y * source.width + x) * 4 + 3]!;
      if (alpha >= 128) distances[(y + padding) * width + x + padding] = 0;
    }
  }
  spreadDistances(distances, width, height);

  for (let index = 0; index < width * height; index += 1) {
    const x = (index % width) - padding;
    const y = Math.floor(index / width) - padding;
    const isInside = x >= 0 && y >= 0 && x < source.width && y < source.height;
    const from = isInside ? (y * source.width + x) * 4 : -1;
    const alpha = from < 0 ? 0 : source.data[from + 3]! / 255;
    const outline = Math.min(Math.max(radius + 0.5 - distances[index]!, 0), 1);
    const total = alpha + outline * (1 - alpha);
    for (let channel = 0; channel < 3; channel += 1) {
      const color = from < 0 ? 0 : source.data[from + channel]!;
      const mixed = total === 0 ? 0 : (color * alpha + 255 * outline * (1 - alpha)) / total;
      data[index * 4 + channel] = mixed;
    }
    data[index * 4 + 3] = total * 255;
  }
  return { width, height, data };
}

export function hasTransparency({ data }: Pixels): boolean {
  for (let offset = 3; offset < data.length; offset += 4) if (data[offset]! < 255) return true;
  return false;
}

function borderIndexes(width: number, height: number): number[] {
  const result: number[] = [];
  for (let x = 0; x < width; x += 1) result.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) result.push(y * width, y * width + width - 1);
  return result;
}

function medianColor(data: Uint8ClampedArray, indexes: number[]): number[] {
  return [0, 1, 2].map((channel) => {
    const values = indexes.map((index) => data[index * 4 + channel]!).sort((a, b) => a - b);
    return values[values.length >> 1]!;
  });
}

function distance(data: Uint8ClampedArray, offset: number, color: readonly number[]): number {
  const red = data[offset]! - color[0]!;
  const green = data[offset + 1]! - color[1]!;
  const blue = data[offset + 2]! - color[2]!;
  return red * red + green * green + blue * blue;
}

/** 删除背景。边界像素按周围背景的比例变淡，避免锯齿。 */
function applyMask({ width, height, data }: Pixels, isBackground: Uint8Array): Pixels {
  const result = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4 + 3;
      if (isBackground[index]) {
        result[offset] = 0;
        continue;
      }
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const isInside = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height;
          if (isInside && isBackground[index + dy * width + dx]) neighbors += 1;
        }
      }
      if (neighbors > 0) result[offset] = data[offset]! * (1 - neighbors / 9);
    }
  }
  return { width, height, data: result };
}

function cropToContent(source: Pixels): Pixels | null {
  let left = source.width, top = source.height, right = -1, bottom = -1;
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      if (source.data[(y * source.width + x) * 4 + 3]! < 16) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return null;
  const width = right - left + 1;
  const height = bottom - top + 1;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const start = ((y + top) * source.width + left) * 4;
    data.set(source.data.subarray(start, start + width * 4), y * width * 4);
  }
  return { width, height, data };
}

/** 两遍扫描求每个像素到最近不透明像素的近似距离。 */
function spreadDistances(distances: Float32Array, width: number, height: number): void {
  const relax = (index: number, neighbor: number, cost: number) => {
    const candidate = distances[neighbor]! + cost;
    if (candidate < distances[index]!) distances[index] = candidate;
  };
  const scan = (direction: 1 | -1) => {
    for (let step = 0; step < width * height; step += 1) {
      const index = direction === 1 ? step : width * height - 1 - step;
      const x = index % width;
      const y = Math.floor(index / width);
      const hasRow = direction === 1 ? y > 0 : y < height - 1;
      const row = index - width * direction;
      if (direction === 1 ? x > 0 : x < width - 1) relax(index, index - direction, 1);
      if (!hasRow) continue;
      relax(index, row, 1);
      if (x > 0) relax(index, row - 1, Math.SQRT2);
      if (x < width - 1) relax(index, row + 1, Math.SQRT2);
    }
  };
  scan(1);
  scan(-1);
}
