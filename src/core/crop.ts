export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface CropBox extends Point {
  readonly size: number;
}

export const MAX_CROP_SCALE = 5;

/** 方形裁剪框的几何计算。图片以“填满裁剪框”为 1 倍缩放，偏移量以屏幕像素为单位。 */
export class CropGeometry {
  readonly width: number;
  readonly height: number;
  readonly side: number;

  constructor(width: number, height: number, side: number) {
    this.width = width;
    this.height = height;
    this.side = side;
  }

  displayedSize(scale: number): { width: number; height: number } {
    const factor = (this.side / Math.max(Math.min(this.width, this.height), 1)) * scale;
    return { width: this.width * factor, height: this.height * factor };
  }

  clampScale(scale: number): number {
    return clamp(scale, 1, MAX_CROP_SCALE);
  }

  /** 保证图片始终盖住裁剪框，不露出空白。 */
  clampOffset(offset: Point, scale: number): Point {
    const margin = this.margins(scale);
    return { x: clamp(offset.x, -margin.x, margin.x), y: clamp(offset.y, -margin.y, margin.y) };
  }

  /** 裁剪框对应的原图像素区域。 */
  cropBox(scale: number, offset: Point): CropBox {
    const safeScale = this.clampScale(scale);
    const safeOffset = this.clampOffset(offset, safeScale);
    const margin = this.margins(safeScale);
    const pixelsPerPoint = this.width / Math.max(this.displayedSize(safeScale).width, 1);
    return {
      x: (margin.x - safeOffset.x) * pixelsPerPoint,
      y: (margin.y - safeOffset.y) * pixelsPerPoint,
      size: this.side * pixelsPerPoint,
    };
  }

  /** 图片在裁剪框左右、上下各超出多少。 */
  private margins(scale: number): Point {
    const { width, height } = this.displayedSize(scale);
    return { x: Math.max((width - this.side) / 2, 0), y: Math.max((height - this.side) / 2, 0) };
  }
}

function clamp(value: number, lower: number, upper: number): number {
  return Math.min(Math.max(value, lower), upper);
}
