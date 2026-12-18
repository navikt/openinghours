import type { Interval } from '../../lib/status';
import './OpeningBar.css';

/** Tidsvinduet sporet tegner, i minutter etter midnatt. */
export interface TimeWindow {
  start: number;
  end: number;
}

/** Standardvindu 07:00–17:00 når det ikke finnes åpningstider å tilpasse etter. */
export const DEFAULT_WINDOW: TimeWindow = { start: 7 * 60, end: 17 * 60 };

const FULL_DAY: TimeWindow = { start: 0, end: 24 * 60 };

/**
 * Felles vindu for rader som skal sammenlignes: dekker alle åpningstidene,
 * rundet ut til hele timer. Er én av dem døgnåpen, gjelder hele døgnet.
 */
export function windowFor(
  statuses: readonly { intervals: Interval[]; allDay: boolean }[],
): TimeWindow {
  if (statuses.some((s) => s.allDay)) return FULL_DAY;
  const intervals = statuses.flatMap((s) => s.intervals);
  if (intervals.length === 0) return DEFAULT_WINDOW;
  const start = Math.min(DEFAULT_WINDOW.start, ...intervals.map((i) => i.from));
  const end = Math.max(DEFAULT_WINDOW.end, ...intervals.map((i) => i.to));
  return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

interface Props {
  intervals: Interval[];
  /** Døgnåpen fyller hele sporet. */
  allDay?: boolean;
  /** `cell` er den tynne streken i dagcellen, `track` er det høye sporet i ukevisningen. */
  variant?: 'cell' | 'track';
  /** Viser klokkeslett eller «Døgnåpen» inni segmentet. Brukes med `track`. */
  showTimes?: boolean;
  window?: TimeWindow;
}

function position(interval: Interval, window: TimeWindow) {
  const span = window.end - window.start;
  const from = Math.max(interval.from, window.start);
  const to = Math.min(interval.to, window.end);
  if (to <= from) return null;
  return {
    left: `${((from - window.start) / span) * 100}%`,
    width: `${((to - from) / span) * 100}%`,
  };
}

function label(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Åpningsstrek — grafisk fremstilling av når på døgnet det er åpent.
 *
 * Ingen motpart i Aksel. Samme geometri gjenbrukes i dagcelle og ukevisning,
 * slik at et segment betyr det samme uansett hvor det vises.
 */
export function OpeningBar({
  intervals,
  allDay,
  variant = 'cell',
  showTimes,
  window = DEFAULT_WINDOW,
}: Props) {
  const segments = allDay
    ? [{ left: '0%', width: '100%', key: 'all', text: 'Døgnåpen' }]
    : intervals
        .map((interval) => {
          const pos = position(interval, window);
          return pos
            ? { ...pos, key: `${interval.from}`, text: `${label(interval.from)}–${label(interval.to)}` }
            : null;
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);

  return (
    <div className={`oh-bar oh-bar--${variant}`} aria-hidden>
      {segments.map((segment) => (
        <div
          className="oh-bar__segment"
          key={segment.key}
          style={{ left: segment.left, width: segment.width }}
        >
          {showTimes && (
            <span className="oh-bar__time">
              {segment.text}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** Timeetikettene over sporet. Absolutt posisjonert — samme geometri som segmentene. */
export function TimeAxis({ window = DEFAULT_WINDOW }: { window?: TimeWindow }) {
  const firstHour = window.start / 60;
  const lastHour = window.end / 60;
  const spanHours = lastHour - firstHour;
  // Glisnere etiketter på lange vinduer, så de ikke overlapper.
  const step = spanHours <= 12 ? 1 : spanHours <= 18 ? 2 : 3;
  const hours = [];
  for (let h = Math.ceil(firstHour / step) * step; h <= lastHour; h += step) hours.push(h);
  return (
    <div className="oh-axis" aria-hidden>
      {hours.map((h) => (
        <span
          className="oh-axis__label"
          key={h}
          style={{ left: `${((h - firstHour) / spanHours) * 100}%` }}
        >
          {String(h).padStart(2, '0')}:00
        </span>
      ))}
    </div>
  );
}
