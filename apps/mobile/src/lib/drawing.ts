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

/**
 * A photo on the canvas. Sits above the background color and under the ink. `cx`/`cy` is its
 * center in canvas (layout) coordinates; `w`×`h` its size at scale 1; `rotation` in radians.
 */
export type PhotoLayer = {
  id: string;
  image: SkImage;
  cx: number;
  cy: number;
  w: number;
  h: number;
  scale: number;
  rotation: number;
};

export const MAX_PHOTOS = 4;
export const MIN_PHOTO_SCALE = 0.15;
export const MAX_PHOTO_SCALE = 6;

/** A new photo layer, sized to fit inside the canvas (a little smaller when it isn't the first). */
export function newPhotoLayer(image: SkImage, canvas: { width: number; height: number }, index: number): PhotoLayer {
  const fit = Math.min(canvas.width / image.width(), canvas.height / image.height());
  const shrink = index === 0 ? 1 : 0.7;
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    image,
    cx: canvas.width / 2 + index * 18,
    cy: canvas.height / 2 + index * 18,
    w: image.width() * fit,
    h: image.height() * fit,
    scale: shrink,
    rotation: 0,
  };
}

/** True if canvas point (x, y) lands on the layer (accounts for its move, scale and rotation). */
export function hitsLayer(l: PhotoLayer, x: number, y: number): boolean {
  const dx = x - l.cx;
  const dy = y - l.cy;
  const cos = Math.cos(-l.rotation);
  const sin = Math.sin(-l.rotation);
  const lx = (dx * cos - dy * sin) / l.scale;
  const ly = (dx * sin + dy * cos) / l.scale;
  return Math.abs(lx) <= l.w / 2 && Math.abs(ly) <= l.h / 2;
}

/** Topmost layer under the point, if any. */
export function layerAt(layers: PhotoLayer[], x: number, y: number): PhotoLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) if (hitsLayer(layers[i]!, x, y)) return layers[i]!;
  return null;
}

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

/**
 * Renders the drawing offscreen at `outWidth` px wide (keeping the on-screen aspect ratio),
 * with the photo (if any) underneath, and returns PNG bytes.
 */
export function renderPng(opts: {
  strokes: Stroke[];
  canvasWidth: number;
  canvasHeight: number;
  photos: PhotoLayer[];
  background: string;
  outWidth: number;
}): { bytes: Uint8Array; width: number; height: number } {
  const { strokes, canvasWidth, canvasHeight, photos, background, outWidth } = opts;
  const scale = outWidth / canvasWidth;
  const W = Math.round(outWidth);
  const H = Math.round(canvasHeight * scale);
  const surface = Skia.Surface.Make(W, H);
  if (!surface) throw new Error('Could not create drawing surface');
  const canvas = surface.getCanvas();

  canvas.drawColor(Skia.Color(background));
  // Photos in order (first = bottom), each with its own move/scale/rotation, in canvas coordinates.
  const photoPaint = Skia.Paint();
  photoPaint.setAntiAlias(true);
  for (const l of photos) {
    canvas.save();
    canvas.scale(scale, scale);
    canvas.translate(l.cx, l.cy);
    canvas.rotate((l.rotation * 180) / Math.PI, 0, 0);
    canvas.scale(l.scale, l.scale);
    canvas.drawImageRect(
      l.image,
      Skia.XYWHRect(0, 0, l.image.width(), l.image.height()),
      Skia.XYWHRect(-l.w / 2, -l.h / 2, l.w, l.h),
      photoPaint,
    );
    canvas.restore();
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
  photos: PhotoLayer[];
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

/** Longest side kept for photos: plenty for a ~1080 px drawing, and keeps several photos light on memory. */
const MAX_PHOTO_SIDE = 2048;

/** Loads a local image (picker result) as an SkImage for drawing/export, downscaled if it's huge. */
export async function loadSkImage(uri: string): Promise<SkImage | null> {
  const data = await Skia.Data.fromURI(uri);
  const img = Skia.Image.MakeImageFromEncoded(data);
  if (!img) return null;
  const k = MAX_PHOTO_SIDE / Math.max(img.width(), img.height());
  if (k >= 1) return img;
  const w = Math.round(img.width() * k);
  const h = Math.round(img.height() * k);
  const surface = Skia.Surface.Make(w, h);
  if (!surface) return img;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  surface.getCanvas().drawImageRect(img, Skia.XYWHRect(0, 0, img.width(), img.height()), Skia.XYWHRect(0, 0, w, h), paint);
  surface.flush();
  return surface.makeImageSnapshot().makeNonTextureImage();
}
