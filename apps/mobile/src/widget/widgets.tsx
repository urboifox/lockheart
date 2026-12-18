'use no memo';
import { FlexWidget, ImageWidget, OverlapWidget, SvgWidget, TextWidget } from 'react-native-android-widget';
import { formatWhen } from '../lib/format';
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
export const WIDGETS = { distance: 'Distance', countdown: 'Countdown', together: 'Together', drawing: 'Drawing' } as const;
export type WidgetName = (typeof WIDGETS)[keyof typeof WIDGETS];

const ROSE = '#E8456B';
const INK = '#3A1F2A';
const MUTED = '#8C6B77';
const WHITE = '#FFFFFF';
const BG = { from: '#FFF4F6', to: '#FFD9E2', orientation: 'TL_BR' } as const;

const heartSvg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.2 5.4 3.1 1.8-1.9 3.3-3.1 5.4-3.1 3.7 0 5.7 3.9 4.2 7.2C19.5 16.4 12 21 12 21z"/></svg>`;
const calendarSvg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>`;
const pinSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${ROSE}" stroke="${WHITE}" stroke-width="1.6" d="M12 1.8c-4 0-7.2 3.1-7.2 7.1 0 5.4 7.2 13.3 7.2 13.3s7.2-7.9 7.2-13.3c0-4-3.2-7.1-7.2-7.1z"/><circle cx="12" cy="9" r="2.7" fill="${WHITE}"/></svg>`;

function Shell({ children, uri }: { children: React.ReactNode; uri?: string }) {
  return (
    <FlexWidget
      clickAction={uri ? 'OPEN_URI' : 'OPEN_APP'}
      clickActionData={uri ? { uri } : undefined}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundGradient: BG,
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
      <TextWidget text="Open Lockheart to pair" maxLines={2} style={{ fontSize: 13, color: MUTED, marginTop: 6, textAlign: 'center' }} />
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
  if (days === 0) return <BigStat icon={calendarSvg(ROSE)} big="Today" small={label} />;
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

/** Small and transparent: you and your partner on the sides, a pin in the middle, the distance below. */
export function DistanceWidget({ data }: { data: WidgetData | null }) {
  const shadowText = { textShadowColor: '#00000099' as const, textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } };
  const Avatar = ({ name }: { name: string | null }) => (
    <FlexWidget
      style={{
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: ROSE,
        borderWidth: 2,
        borderColor: WHITE,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <TextWidget text={initial(name)} style={{ fontSize: 13, color: WHITE, fontWeight: 'bold' }} />
    </FlexWidget>
  );
  const together = !!data?.paired && isTogether(data.distanceKm);
  const Line = () => <FlexWidget style={{ flex: 1, height: 2, backgroundColor: WHITE, borderRadius: 1, marginHorizontal: 4 }} />;
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{ height: 'match_parent', width: 'match_parent', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 }}
    >
      {together ? (
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Avatar name={data?.myName ?? null} />
          <SvgWidget svg={heartSvg(ROSE)} style={{ width: 26, height: 26, marginHorizontal: 6 }} />
          <Avatar name={data?.partnerName ?? null} />
        </FlexWidget>
      ) : (
        <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center' }}>
          <Avatar name={data?.myName ?? null} />
          <Line />
          <SvgWidget svg={pinSvg} style={{ width: 24, height: 24 }} />
          <Line />
          <Avatar name={data?.partnerName ?? null} />
        </FlexWidget>
      )}
      <TextWidget
        text={!data?.paired ? 'Not paired' : together ? 'Together' : formatDistance(data.distanceKm)}
        maxLines={1}
        style={{ fontSize: 15, color: WHITE, fontWeight: 'bold', marginTop: 4, ...shadowText }}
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
        <TextWidget text="Their next drawing shows up here" maxLines={2} style={{ fontSize: 13, color: MUTED, marginTop: 6, textAlign: 'center' }} />
      </Shell>
    );
  }
  const caption = `${drawing.senderName ?? 'From them'} · ${formatWhen(drawing.createdAt)}`;
  return (
    <OverlapWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: `lockheart://drawing/${drawing.id}` }}
      style={{ height: 'match_parent', width: 'match_parent', borderRadius: 24, backgroundColor: WHITE }}
    >
      <ImageWidget image={image as `data:image${string}`} imageWidth={width} imageHeight={height} radius={24} resizeMode="cover" />
      <FlexWidget style={{ height: 'match_parent', width: 'match_parent', justifyContent: 'flex-end', padding: 10 }}>
        <FlexWidget style={{ backgroundColor: '#FFFFFFD9', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
          <TextWidget text={caption} maxLines={1} truncate="END" style={{ fontSize: 12, color: INK, fontWeight: '600' }} />
        </FlexWidget>
      </FlexWidget>
    </OverlapWidget>
  );
}
