'use no memo';
import { FlexWidget, ImageWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import {
  daysTogether,
  daysUntilLocal,
  formatDate,
  formatDistance,
  initial,
  isTogether,
  type WidgetData,
  type WidgetDrawing,
} from '../lib/widget-data';

/** Widget names, as registered in app.json (react-native-android-widget plugin). */
export const WIDGETS = {
  distance: 'Distance',
  countdown: 'Countdown',
  together: 'Together',
  drawing: 'Drawing',
  heart: 'Heart',
} as const;

/** Click action of the heart widget: send a heartbeat without opening the app. */
export const SEND_HEART = 'SEND_HEART';
export type HeartWidgetState = 'idle' | 'sent' | 'error';
export type WidgetName = (typeof WIDGETS)[keyof typeof WIDGETS];

const ROSE = '#E8456B';
const INK = '#3A1F2A';
const MUTED = '#8C6B77';
const WHITE = '#FFFFFF';
const PLUM = '#8E3B5F';
/** Soft shadow so white text stays readable on light wallpapers (the distance widget has no background). */
const TEXT_SHADOW = { textShadowColor: '#00000080' as const, textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };
const DOT = '#E8456B66';
const BG = { from: '#FFF4F6', to: '#FFD9E2', orientation: 'TL_BR' } as const;
/** The countdown widget on the day itself: warm rose instead of blush. */
const BG_DAY = { from: '#F2668A', to: '#D93A62', orientation: 'TL_BR' } as const;

const heartSvg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.7 0 5.7 3.9 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg>`;
const calendarSvg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`;
const pinSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${ROSE}" d="M12 1.8c-4 0-7.2 3.1-7.2 7.1 0 5.4 7.2 13.3 7.2 13.3s7.2-7.9 7.2-13.3c0-4-3.2-7.1-7.2-7.1z"/><circle cx="12" cy="9" r="2.6" fill="#FFF7F9"/></svg>`;

function Shell({ children, uri, special }: { children: React.ReactNode; uri?: string; special?: boolean }) {
  return (
    <FlexWidget
      clickAction={uri ? 'OPEN_URI' : 'OPEN_APP'}
      clickActionData={uri ? { uri } : undefined}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundGradient: special ? BG_DAY : BG,
        borderRadius: 24,
        padding: 12,
      }}
    >
      {children}
    </FlexWidget>
  );
}

function NotPaired() {
  return (
    <Shell>
      <SvgWidget svg={heartSvg(ROSE)} style={{ width: 28, height: 28 }} />
      <TextWidget
        text="Open Lockheart to pair"
        maxLines={2}
        style={{
          fontSize: 13,
          color: MUTED,
          marginTop: 6,
          textAlign: 'center',
        }}
      />
    </Shell>
  );
}

function BigStat({ icon, big, small, footnote }: { icon: string; big: string; small: string; footnote?: string }) {
  return (
    <Shell>
      <SvgWidget svg={icon} style={{ width: 22, height: 22 }} />
      <TextWidget text={big} maxLines={1} style={{ fontSize: 40, color: ROSE, fontWeight: 'bold', marginTop: 2 }} />
      <TextWidget text={small} maxLines={2} truncate="END" style={{ fontSize: 13, color: INK, textAlign: 'center' }} />
      {footnote ? <TextWidget text={footnote} maxLines={1} style={{ fontSize: 11, color: MUTED, marginTop: 2 }} /> : null}
    </Shell>
  );
}

export function CountdownWidget({ data }: { data: WidgetData | null }) {
  if (!data?.paired) return <NotPaired />;
  if (!data.countdownDate) return <BigStat icon={calendarSvg(ROSE)} big="—" small="Set a date in the app" />;
  const days = daysUntilLocal(data.countdownDate);
  const label = data.countdownLabel || 'our date';
  if (days === 0)
    return (
      <Shell special>
        <SvgWidget svg={heartSvg(WHITE)} style={{ width: 26, height: 26 }} />
        <TextWidget text="Today" maxLines={1} style={{ fontSize: 38, color: WHITE, fontWeight: 'bold', marginTop: 2 }} />
        <TextWidget text={label} maxLines={2} truncate="END" style={{ fontSize: 13, color: WHITE, textAlign: 'center' }} />
        <TextWidget text="♡ ♡ ♡" maxLines={1} style={{ fontSize: 11, color: '#FFFFFFB3', marginTop: 3 }} />
      </Shell>
    );
  if (days < 0) return <BigStat icon={calendarSvg(ROSE)} big={String(-days)} small={`days since ${label}`} />;
  return <BigStat icon={calendarSvg(ROSE)} big={String(days)} small={`${days === 1 ? 'day' : 'days'} until ${label}`} />;
}

export function TogetherWidget({ data }: { data: WidgetData | null }) {
  if (!data?.paired) return <NotPaired />;
  if (!data.togetherSince) return <BigStat icon={heartSvg(ROSE)} big="—" small="Set your date in the app" />;
  const days = daysTogether(data.togetherSince);
  return (
    <BigStat
      icon={heartSvg(ROSE)}
      big={days.toLocaleString()}
      small={days === 1 ? 'day together' : 'days together'}
      footnote={`since ${formatDate(data.togetherSince)}`}
    />
  );
}

/** Initial in a solid circle (distance widget). */
const Avatar = ({ name, color }: { name: string | null; color: `#${string}` }) => (
  <FlexWidget
    style={{
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: color,
      justifyContent: 'center',
      alignItems: 'center',
    }}
  >
    <TextWidget text={initial(name)} style={{ fontSize: 12, color: WHITE, fontWeight: 'bold' }} />
  </FlexWidget>
);
const Dots = () => (
  <FlexWidget
    style={{
      flex: 1,
      flexDirection: 'row',
      justifyContent: 'space-evenly',
      alignItems: 'center',
      marginHorizontal: 4,
    }}
  >
    {[0, 1, 2, 3].map((i) => (
      <FlexWidget key={i} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: DOT }} />
    ))}
  </FlexWidget>
);

/** Small and fully transparent: the two of you on the sides, a dotted path through a pin, the distance below. */
export function DistanceWidget({ data }: { data: WidgetData | null }) {
  const together = !!data?.paired && isTogether(data.distanceKm);
  const text = !data?.paired ? 'Not paired' : together ? 'Together' : formatDistance(data.distanceKm);
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
      }}
    >
      {together ? (
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Avatar name={data?.myName ?? null} color={ROSE} />
          <SvgWidget svg={heartSvg(ROSE)} style={{ width: 20, height: 20, marginHorizontal: 14 }} />
          <Avatar name={data?.partnerName ?? null} color={PLUM} />
        </FlexWidget>
      ) : (
        <FlexWidget
          style={{
            width: 'match_parent',
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Avatar name={data?.myName ?? null} color={ROSE} />
          <Dots />
          <SvgWidget svg={pinSvg} style={{ width: 18, height: 18 }} />
          <Dots />
          <Avatar name={data?.partnerName ?? null} color={PLUM} />
        </FlexWidget>
      )}
      <TextWidget
        text={text}
        maxLines={1}
        style={{
          fontSize: 15,
          color: together ? ROSE : WHITE,
          fontWeight: 'bold',
          marginTop: 3,
          ...TEXT_SHADOW,
        }}
      />
    </FlexWidget>
  );
}

export function DrawingWidget({
  drawing,
  image,
  width,
  height,
}: {
  drawing: WidgetDrawing | null;
  image: string | null;
  width: number;
  height: number;
}) {
  if (!drawing || !image) {
    return (
      <Shell uri="lockheart://history">
        <SvgWidget svg={heartSvg(ROSE)} style={{ width: 26, height: 26 }} />
        <TextWidget
          text="Their next drawing shows up here"
          maxLines={2}
          style={{
            fontSize: 13,
            color: MUTED,
            marginTop: 6,
            textAlign: 'center',
          }}
        />
      </Shell>
    );
  }
  return (
    <OverlapWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: `lockheart://drawing/${drawing.id}` }}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        borderRadius: 24,
      }}
    >
      <ImageWidget image={image as `data:image${string}`} imageWidth={width} imageHeight={height} radius={24} resizeMode="cover" />
    </OverlapWidget>
  );
}

const heartCircleSvg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.2" fill="none" stroke="${color}" stroke-width="1.6"/><path transform="translate(5.4 5.6) scale(0.55)" fill="${color}" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.7 0 5.7 3.9 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg>`;

/** One tap sends a heartbeat. Rose like the button in the app; shows "Sent" for a moment after. */
export function HeartWidget({ paired, state }: { paired: boolean; state: HeartWidgetState }) {
  const sent = state === 'sent';
  return (
    <FlexWidget
      clickAction={paired ? SEND_HEART : 'OPEN_APP'}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundGradient: BG_DAY,
        borderRadius: 24,
        padding: 8,
      }}
    >
      <SvgWidget svg={sent ? heartCircleSvg(WHITE) : heartSvg(WHITE)} style={{ width: sent ? 34 : 36, height: sent ? 34 : 36 }} />
      {sent || state === 'error' || !paired ? (
        <TextWidget
          text={!paired ? 'Pair first' : sent ? 'Sent ♡' : 'Try again'}
          maxLines={1}
          style={{ fontSize: 11, color: WHITE, fontWeight: 'bold', marginTop: 4 }}
        />
      ) : null}
    </FlexWidget>
  );
}
