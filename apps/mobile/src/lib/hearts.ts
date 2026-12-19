import { Skia, type SkCanvas, type SkPaint, type SkPath } from '@shopify/react-native-skia';

/** A path, how wide it is and where its middle is, so `stamp` can draw it at any size. */
type Shape = { path: SkPath; size: number; cx: number; cy: number };
const unit = (svg: string, size: number, cx: number, cy: number): Shape => ({ path: Skia.Path.MakeFromSVGString(svg)!, size, cx, cy });

export const HEART = unit(
  'M12 21s-7.5-4.6-9.6-9.3C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.7 0 5.7 3.9 4.2 7.2C19.5 16.4 12 21 12 21z',
  20,
  12,
  12.5,
);
/** A four-pointed sparkle. */
export const STAR = unit(
  'M10 0C10.700 6 14 9.300 20 10C14 10.700 10.700 14 10 20C9.300 14 6 10.700 0 10C6 9.300 9.300 6 10 0Z',
  20,
  10,
  10,
);
export const DROP = unit('M12 2C12 2 19 11 19 15.500A7 7 0 0 1 5 15.500C5 11 12 2 12 2Z', 16, 12, 13);

/** Always the same "random" number for the same n. */
export const rand = (n: number) => {
  'worklet';
  const v = Math.sin(n * 12.9898 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};

export const stamp = (canvas: SkCanvas, shape: Shape, paint: SkPaint, x: number, y: number, size: number, degrees = 0) => {
  'worklet';
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate(degrees, 0, 0);
  canvas.scale(size / shape.size, size / shape.size);
  canvas.translate(-shape.cx, -shape.cy);
  canvas.drawPath(shape.path, paint);
  canvas.restore();
};
