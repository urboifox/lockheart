'use no memo';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { daysUntilLocal, formatDistance, type WidgetData } from '../lib/widget-data';

export const WIDGET_NAME = 'Together';

const ROSE = '#E8456B';
const INK = '#3A1F2A';
const MUTED = '#8C6B77';

function countdownText(d: WidgetData | null): { big: string; small: string } {
  if (!d?.countdownDate) return { big: '♡', small: 'Set a date in the app' };
  const days = daysUntilLocal(d.countdownDate);
  const label = d.countdownLabel || 'our date';
  if (days > 1) return { big: String(days), small: `days until ${label}` };
  if (days === 1) return { big: '1', small: `day until ${label}` };
  if (days === 0) return { big: 'Today', small: label };
  return { big: String(-days), small: `days since ${label}` };
}

export function TogetherWidget({ data }: { data: WidgetData | null }) {
  if (!data?.paired) {
    return (
      <FlexWidget
        clickAction="OPEN_APP"
        style={{
          height: 'match_parent',
          width: 'match_parent',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#FFF4F6',
          borderRadius: 24,
          padding: 12,
        }}
      >
        <TextWidget text="♡ Lockheart" style={{ fontSize: 18, color: ROSE, fontWeight: 'bold' }} />
        <TextWidget text="Open the app to pair" style={{ fontSize: 13, color: MUTED, marginTop: 4 }} />
      </FlexWidget>
    );
  }
  const cd = countdownText(data);
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        backgroundGradient: { from: '#FFF4F6', to: '#FFD9E2', orientation: 'TL_BR' },
        borderRadius: 24,
        padding: 12,
      }}
    >
      <FlexWidget style={{ alignItems: 'center', flex: 1 }}>
        <TextWidget text={cd.big} style={{ fontSize: 34, color: ROSE, fontWeight: 'bold' }} />
        <TextWidget text={cd.small} maxLines={2} style={{ fontSize: 12, color: MUTED, textAlign: 'center' }} />
      </FlexWidget>
      <FlexWidget style={{ width: 1, height: 56, backgroundColor: '#F2B8C6' }} />
      <FlexWidget style={{ alignItems: 'center', flex: 1 }}>
        <TextWidget text={formatDistance(data.distanceKm)} style={{ fontSize: 22, color: INK, fontWeight: 'bold' }} />
        <TextWidget
          text={data.partnerName ? `from ${data.partnerName}` : 'apart'}
          maxLines={1}
          truncate="END"
          style={{ fontSize: 12, color: MUTED }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}
