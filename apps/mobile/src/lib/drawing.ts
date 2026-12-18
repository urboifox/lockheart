import { MAX_DRAWING_BYTES } from '@lockheart/shared';
import {
  BlendMode,
  ImageFormat,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkImage,
} from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';

export type Point = { x: number; y: number };

export type Stroke = {
  color: string;
  width: number;
  erase: boolean;
  /** SVG path data in canvas (layout) coordinates. */
  d: string;
};

export const PALETTE = ['#E8456B', '#3A1F2A', '#FF9F1C', '#FFD23F', '#2EC4B6', '#3A86FF', '#8338EC', '#FFFFFF'];
export const SIZES = [4, 10, 22];
export const OUTPUT_WIDTH = 1080;
export const CANVAS_BG = '#FFFFFF';
/** Background (paper) colors: soft tones that ink reads well on, plus a dark one. */
export const BACKGROUNDS = ['#FFFFFF', '#FFE4EA', '#FFF3D6', '#E3F4EC', '#E1ECFB', '#EDE4FA', '#3A1F2A', '#111111'];

/** Smooth SVG path through points using quadratic curves between midpoints. */
export function pointsToPath(points: Point[]): string {
  if (points.length === 0) return '';
  const r = (n: number) => Math.round(n * 10) / 10;
  const [first] = points;
  if (points.length === 1) return `M${r(first!.x)} ${r(first!.y)} L${r(first!.x + 0.1)} ${r(first!.y)}`;
  let d = `M${r(first!.x)} ${r(first!.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const n = points[i + 1]!;
    d += ` Q${r(p.x)} ${r(p.y)} ${r((p.x + n.x) / 2)} ${r((p.y + n.y) / 2)}`;
  }
  const last = points[points.length - 1]!;
  d += ` L${r(last.x)} ${r(last.y)}`;
  return d;
}

/** Source rect that "covers" a dest of size w×h with an image (centered crop). */
export function coverSourceRect(img: SkImage, w: number, h: number) {
  const iw = img.width();
  const ih = img.height();
  const scale = Math.max(w / iw, h / ih);
  const cw = w / scale;
  const ch = h / scale;
  return Skia.XYWHRect((iw - cw) / 2, (ih - ch) / 2, cw, ch);
}

/**
 * Renders the drawing offscreen at `outWidth` px wide (keeping the on-screen aspect ratio),
 * with the photo (if any) underneath, and returns PNG bytes.
 */
export function renderPng(opts: {
  strokes: Stroke[];
  canvasWidth: number;
  canvasHeight: number;
  photo: SkImage | null;
  background: string;
  outWidth: number;
}): { bytes: Uint8Array; width: number; height: number } {
  const { strokes, canvasWidth, canvasHeight, photo, background, outWidth } = opts;
  const scale = outWidth / canvasWidth;
  const W = Math.round(outWidth);
  const H = Math.round(canvasHeight * scale);
  const surface = Skia.Surface.Make(W, H);
  if (!surface) throw new Error('Could not create drawing surface');
  const canvas = surface.getCanvas();

  canvas.drawColor(Skia.Color(background));
  if (photo) {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    canvas.drawImageRect(photo, coverSourceRect(photo, W, H), Skia.XYWHRect(0, 0, W, H), paint);
  }

  // Strokes go on their own layer so the eraser clears ink but never the photo/background.
  canvas.saveLayer();
  canvas.scale(scale, scale);
  for (const s of strokes) {
    const path = Skia.Path.MakeFromSVGString(s.d);
    if (!path) continue;
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(s.width);
    paint.setStrokeCap(StrokeCap.Round);
    paint.setStrokeJoin(StrokeJoin.Round);
    paint.setColor(Skia.Color(s.erase ? '#000000' : s.color));
    if (s.erase) paint.setBlendMode(BlendMode.Clear);
    canvas.drawPath(path, paint);
  }
  canvas.restore();
  surface.flush();

  const image = surface.makeImageSnapshot();
  return { bytes: image.encodeToBytes(ImageFormat.PNG, 100), width: W, height: H };
}

/**
 * Exports to a PNG file in the cache, about 1080 px wide. Photos can make PNGs big, so if the
 * file would exceed the server's 5 MB limit it retries at smaller widths.
 */
export async function exportDrawingFile(opts: {
  strokes: Stroke[];
  canvasWidth: number;
  canvasHeight: number;
  photo: SkImage | null;
  background: string;
}): Promise<{ file: File; width: number; height: number }> {
  const limit = MAX_DRAWING_BYTES - 64 * 1024;
  for (const outWidth of [OUTPUT_WIDTH, 960, 840, 720, 600]) {
    const { bytes, width, height } = renderPng({ ...opts, outWidth });
    if (bytes.length > limit && outWidth !== 600) continue;
    const file = new File(Paths.cache, `drawing-${Date.now()}.png`);
    file.create({ overwrite: true });
    await file.write(bytes);
    return { file, width, height };
  }
  throw new Error('unreachable');
}

/** Loads a local image (picker result) as an SkImage for drawing/export. */
export async function loadSkImage(uri: string): Promise<SkImage | null> {
  const data = await Skia.Data.fromURI(uri);
  return Skia.Image.MakeImageFromEncoded(data);
}
