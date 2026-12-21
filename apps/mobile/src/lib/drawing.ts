import {
  BlendMode,
  BlurStyle,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  TextDirection,
  type SkCanvas,
  type SkImage,
  type SkPaint,
  type SkParagraph,
} from '@shopify/react-native-skia';
import { DRAWING_QUALITY, saveWebp, type ReadyPicture } from './pictures';

export type Point = { x: number; y: number };

export type Stroke = {
  color: string;
  width: number;
  erase: boolean;
  /** SVG path data in canvas (layout) coordinates. */
  d: string;
  /** pen: a plain line (also shapes) · glow: neon line · fill: filled shapes (the heart brush). Default pen. */
  style?: 'pen' | 'glow' | 'fill';
};

/** Glow brush: a blurred halo in the color plus a lighter core line. Used on screen and in the export. */
export function glowParts(color: string, width: number) {
  return {
    halo: { color, width: width * 1.8, blur: Math.max(3, width * 0.8), opacity: 0.9 },
    core: { color: mix(color, '#FFFFFF', 0.6), width: Math.max(1.5, width * 0.55) },
  };
}

function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1, 7), 16);
  const pb = parseInt(b.slice(1, 7), 16);
  const ch = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return `#${[16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A photo on the canvas. Sits above the background color and under the ink. `cx`/`cy` is its
 * center in canvas (layout) coordinates; `w`×`h` its size at scale 1; `rotation` in radians.
 */
export type PhotoLayer = {
  kind: 'photo';
  id: string;
  image: SkImage;
  cx: number;
  cy: number;
  w: number;
  h: number;
  scale: number;
  rotation: number;
};

/** A line of text on the canvas, above the ink. Moves, resizes and rotates like a photo. */
export type TextLayer = {
  kind: 'text';
  id: string;
  text: string;
  color: string;
  /** A thin contrasting border around the letters. */
  border: boolean;
  cx: number;
  cy: number;
  /** Size of the text box at scale 1 (measured with TEXT_SIZE). */
  w: number;
  h: number;
  scale: number;
  rotation: number;
};

export type Layer = PhotoLayer | TextLayer;

export const MAX_PHOTOS = 4;
export const MAX_TEXTS = 6;
export const MAX_TEXT_LENGTH = 60;
/** Font size of text at scale 1, in canvas units. */
export const TEXT_SIZE = 40;

/** A line of text ready to draw: its border first, then the letters. */
export type Words = { border: SkParagraph | null; letters: SkParagraph; width: number; height: number };
/** How wide the border is, for letters one unit big. Half of it lies under the letters. */
const BORDER = 0.17;
/** The first letter that has a direction says where the line starts. */
const RIGHT_TO_LEFT = /^[^A-Za-z\u00C0-\u058F]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;

/**
 * Sets a line of text in the phone's bold font. As a paragraph, because plain text in Skia only knows the letters of
 * that one font: Arabic and emoji come from others, and Arabic letters have to join.
 */
export function setWords(text: string, color: string, border: boolean, size: number = TEXT_SIZE): Words {
  const line = (paint: SkPaint) => {
    const p = Skia.ParagraphBuilder.Make({
      maxLines: 1,
      textDirection: RIGHT_TO_LEFT.test(text) ? TextDirection.RTL : TextDirection.LTR,
    })
      .pushStyle({ fontFamilies: ['sans-serif'], fontSize: size, fontStyle: { weight: 700 } }, paint)
      .addText(text)
      .build();
    p.layout(100000);
    const width = Math.ceil(p.getMaxIntrinsicWidth()) + 1;
    p.layout(width);
    return { p, width };
  };
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(color));
  const letters = line(fill);
  return {
    border: border ? line(strokePaint(textOutline(color), size * BORDER)).p : null,
    letters: letters.p,
    width: letters.width,
    height: letters.p.getHeight(),
  };
}

/** The biggest size, up to `most`, at which a line fits into `room`. */
export function sizeFor(text: string, room: number, most: number): number {
  return text ? Math.min(most, (room / setWords(text, '#000000', false).width) * TEXT_SIZE) : most;
}

/** The box around a line: a little air, and enough height for tall scripts. */
const boxOf = (w: Words) => ({ w: Math.max(w.width, 10) + TEXT_SIZE * 0.4, h: Math.max(TEXT_SIZE * 1.35, w.height) });

/** Outline color that keeps text readable on any photo: dark around light text, white around dark. */
export function textOutline(color: string): string {
  const n = parseInt(color.slice(1, 7), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#3A1F2A' : '#FFFFFF';
}

/** A new text layer in the middle of the canvas (nudged down for each one already there). */
export function newTextLayer(
  text: string,
  color: string,
  border: boolean,
  canvas: { width: number; height: number },
  index: number,
): TextLayer {
  const box = boxOf(setWords(text, color, false));
  return {
    kind: 'text',
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text,
    color,
    border,
    cx: canvas.width / 2,
    cy: canvas.height * 0.4 + index * 28,
    ...box,
    // Long lines start smaller so they fit the screen.
    scale: Math.min(1.2, (canvas.width * 0.86) / box.w),
    rotation: 0,
  };
}

/** Re-measures a text layer after its words or look changed. */
export function retext(l: TextLayer, text: string, color: string, border: boolean): TextLayer {
  return { ...l, text, color, border, ...boxOf(setWords(text, color, false)) };
}
export const MIN_PHOTO_SCALE = 0.15;
export const MAX_PHOTO_SCALE = 6;

/** A new photo layer, sized to fit inside the canvas (a little smaller when it isn't the first). */
export function newPhotoLayer(image: SkImage, canvas: { width: number; height: number }, index: number): PhotoLayer {
  const fit = Math.min(canvas.width / image.width(), canvas.height / image.height());
  const shrink = index === 0 ? 1 : 0.7;
  return {
    kind: 'photo',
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
export function hitsLayer(l: Layer, x: number, y: number): boolean {
  const dx = x - l.cx;
  const dy = y - l.cy;
  const cos = Math.cos(-l.rotation);
  const sin = Math.sin(-l.rotation);
  const lx = (dx * cos - dy * sin) / l.scale;
  const ly = (dx * sin + dy * cos) / l.scale;
  return Math.abs(lx) <= l.w / 2 && Math.abs(ly) <= l.h / 2;
}

/** Topmost layer under the point, if any. Text sits above photos, so it's checked first. */
export function layerAt(layers: Layer[], x: number, y: number): Layer | null {
  for (const kind of ['text', 'photo'] as const) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i]!;
      if (l.kind === kind && hitsLayer(l, x, y)) return l;
    }
  }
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

type RenderOptions = {
  strokes: Stroke[];
  canvasWidth: number;
  canvasHeight: number;
  layers: Layer[];
  background: string;
  outWidth: number;
};

/** Renders the drawing offscreen at `outWidth` px wide (keeping the on-screen aspect ratio), with the photos underneath. */
export function renderImage(opts: RenderOptions): SkImage {
  const { strokes, canvasWidth, canvasHeight, layers, background, outWidth } = opts;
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
  for (const l of layers) {
    if (l.kind !== 'photo') continue;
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
  for (const s of strokes) drawStroke(canvas, s);
  canvas.restore();

  // Text on top of everything.
  for (const l of layers) {
    if (l.kind !== 'text') continue;
    canvas.save();
    canvas.scale(scale, scale);
    canvas.translate(l.cx, l.cy);
    canvas.rotate((l.rotation * 180) / Math.PI, 0, 0);
    canvas.scale(l.scale, l.scale);
    const words = setWords(l.text, l.color, l.border);
    words.border?.paint(canvas, -words.width / 2, -words.height / 2);
    words.letters.paint(canvas, -words.width / 2, -words.height / 2);
    canvas.restore();
  }
  surface.flush();

  return surface.makeImageSnapshot();
}

function strokePaint(color: string, width: number): ReturnType<typeof Skia.Paint> {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeWidth(width);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  paint.setColor(Skia.Color(color));
  return paint;
}

/** One stroke onto the ink layer, in canvas coordinates (same look as on screen). */
function drawStroke(canvas: SkCanvas, s: Stroke) {
  const path = Skia.Path.MakeFromSVGString(s.d);
  if (!path) return;
  if (s.erase) {
    const paint = strokePaint('#000000', s.width);
    paint.setBlendMode(BlendMode.Clear);
    canvas.drawPath(path, paint);
  } else if (s.style === 'fill') {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(s.color));
    canvas.drawPath(path, paint);
  } else if (s.style === 'glow') {
    const { halo, core } = glowParts(s.color, s.width);
    const h = strokePaint(halo.color, halo.width);
    h.setAlphaf(halo.opacity);
    h.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, halo.blur, true));
    canvas.drawPath(path, h);
    canvas.drawPath(path, strokePaint(core.color, core.width));
  } else {
    canvas.drawPath(path, strokePaint(s.color, s.width));
  }
}

/** The finished drawing as a WebP file in the cache, about 1080 px wide. A drawing on a photo used to be several MB as a PNG. */
export const exportDrawingFile = (opts: Omit<RenderOptions, 'outWidth'>): Promise<ReadyPicture> =>
  saveWebp(renderImage({ ...opts, outWidth: OUTPUT_WIDTH }), DRAWING_QUALITY);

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
