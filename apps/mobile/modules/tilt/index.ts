import { NativeModule, requireOptionalNativeModule } from 'expo';

/** Which way things fall, in m/s² across the screen: held upright, y is about -9.8. The same way around as Reanimated's gravity. */
type Events = { onTilt: (pull: { x: number; y: number }) => void };

/**
 * How the phone is held, from the accelerometer. Every phone has one; Android's own "gravity", which Reanimated reads,
 * is missing on phones without a gyroscope, like the Samsung A12. Listens only while somebody asks.
 */
declare class TiltNativeModule extends NativeModule<Events> {}

// Optional: builds from before it exists get this code too, over the air. There the hearts just lie still, as they did.
export default requireOptionalNativeModule<TiltNativeModule>('Tilt');
