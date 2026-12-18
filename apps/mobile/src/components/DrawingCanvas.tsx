import { Canvas, Group, Image, Path, Rect, type SkImage } from '@shopify/react-native-skia';
import { useRef, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { pointsToPath, type Point, type Stroke } from '../lib/drawing';

type Props = {
  strokes: Stroke[];
  onStrokeEnd: (stroke: Stroke) => void;
  color: string;
  width: number;
  erase: boolean;
  photo: SkImage | null;
  background: string;
  onSize: (size: { width: number; height: number }) => void;
};

/** Full-size Skia canvas: photo (optional) underneath, ink on its own layer so the eraser only removes ink. */
export function DrawingCanvas({ strokes, onStrokeEnd, color, width, erase, photo, background, onSize }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState<string | null>(null);
  const points = useRef<Point[]>([]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setSize({ width: w, height: h });
    onSize({ width: w, height: h });
  };

  const point = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });

  const start = (e: GestureResponderEvent) => {
    points.current = [point(e)];
    setCurrent(pointsToPath(points.current));
  };
  const move = (e: GestureResponderEvent) => {
    const p = point(e);
    const last = points.current[points.current.length - 1];
    if (last && Math.abs(last.x - p.x) < 1.5 && Math.abs(last.y - p.y) < 1.5) return;
    points.current.push(p);
    setCurrent(pointsToPath(points.current));
  };
  const end = () => {
    if (points.current.length) onStrokeEnd({ color, width, erase, d: pointsToPath(points.current) });
    points.current = [];
    setCurrent(null);
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={onLayout}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={start}
      onResponderMove={move}
      onResponderRelease={end}
      onResponderTerminate={end}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Rect x={0} y={0} width={size.width} height={size.height} color={background} />
        {photo ? <Image image={photo} x={0} y={0} width={size.width} height={size.height} fit="cover" /> : null}
        <Group layer>
          {strokes.map((s, i) => (
            <Path
              key={i}
              path={s.d}
              style="stroke"
              strokeWidth={s.width}
              strokeCap="round"
              strokeJoin="round"
              color={s.erase ? '#000000' : s.color}
              blendMode={s.erase ? 'clear' : 'srcOver'}
            />
          ))}
          {current ? (
            <Path
              path={current}
              style="stroke"
              strokeWidth={width}
              strokeCap="round"
              strokeJoin="round"
              color={erase ? '#000000' : color}
              blendMode={erase ? 'clear' : 'srcOver'}
            />
          ) : null}
        </Group>
      </Canvas>
    </View>
  );
}
