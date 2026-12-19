import { STATUSES, type StatusId } from '@lockheart/shared';

/** The heart characters, drawn by design/status-icons.mjs. */
export const STATUS_ICONS: Record<StatusId, number> = {
  happy: require('../../assets/status/happy.png'),
  overjoyed: require('../../assets/status/overjoyed.png'),
  missing: require('../../assets/status/missing.png'),
  sad: require('../../assets/status/sad.png'),
  upset: require('../../assets/status/upset.png'),
  hungry: require('../../assets/status/hungry.png'),
  tired: require('../../assets/status/tired.png'),
  sick: require('../../assets/status/sick.png'),
  eating: require('../../assets/status/eating.png'),
  out: require('../../assets/status/out.png'),
  sleeping: require('../../assets/status/sleeping.png'),
  family: require('../../assets/status/family.png'),
  working: require('../../assets/status/working.png'),
  studying: require('../../assets/status/studying.png'),
  watching: require('../../assets/status/watching.png'),
  driving: require('../../assets/status/driving.png'),
};

export const statusLabel = (id: StatusId) => STATUSES.find((s) => s.id === id)?.label ?? '';
