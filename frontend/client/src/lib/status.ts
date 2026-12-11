import type { QueryResponse } from '../api/types';
import { holidayName } from './holidays';
import { HOURS_ALWAYS_OPEN, HOURS_CLOSED, trimSeconds } from './rule';

/**
 * Statussystemet fra designet: fem tilstander, hver med bakgrunn + ikon + tekst.
 * Farge bærer aldri betydning alene.
 */
/**
 * `warning` settes ikke lenger av `deriveStatus` — se kommentaren i
 * `baseStatus`. Den er beholdt for tilstander der vi mangler *svar*, ikke
 * åpningstider, f.eks. en tjeneste som ennå ikke ligger i dagcachen.
 */
export type StatusKind = 'open' | 'closed' | 'redDay' | 'warning' | 'masked';

export interface DayStatus {
  kind: StatusKind;
  /** Kort status, f.eks. «Åpen 08:00–15:30». Alltid satt. */
  label: string;
  /** Utdypning under statuslinjen, f.eks. «Grunnlovsdagen» eller «Helg». */
  detail: string | null;
  /** Åpningsintervaller for tidsstreken. Tom liste = ingen strek. */
  intervals: Interval[];
  /** Døgnåpen — tidsstreken fylles helt. */
  allDay: boolean;
  /** Navnet på helligdagen, når datoen er en offisiell rød dag. */
  holiday: string | null;
  /**
   * Fagansvarlig har flagget perioden som ustabil.
   *
   * Dette er ikke en egen status, men et tillegg til den: en dag kan være både
   * åpen og ustabil. Åpningstiden gjelder fortsatt — den kan bare ikke garanteres.
   */
  unstable: boolean;
}

export interface Interval {
  /** Minutter etter midnatt. */
  from: number;
  to: number;
}

function toMinutes(time: string): number | null {
  const t = trimSeconds(time);
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Åpningsintervaller for en dag.
 *
 * Backend har kun ett intervall per regel, så dette gir alltid 0 eller 1 element.
 * Signaturen returnerer likevel en liste, slik at tidsstreken kan tegne flere
 * segmenter uendret den dagen backend får støtte for lunsjpauser.
 */
export function toIntervals(day: QueryResponse): Interval[] {
  const hours = `${trimSeconds(day.openingTime)}-${trimSeconds(day.closingTime)}`;
  if (hours === HOURS_CLOSED) return [];
  const from = toMinutes(day.openingTime);
  const to = toMinutes(day.closingTime);
  if (from === null || to === null || to <= from) return [];
  return [{ from, to }];
}

function weekendDetail(dateIso: string): string | null {
  const dow = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6 ? 'Helg' : null;
}

export function deriveStatus(day: QueryResponse): DayStatus {
  /*
   * Ustabilitet er ortogonalt til status: den sier ikke *om* tjenesten er åpen,
   * men hvor mye åpningstiden kan stoles på. Derfor settes flagget ett sted her,
   * framfor å gjentas i hver av grenene under.
   */
  return { ...baseStatus(day), unstable: day.unstableOpeningHours };
}

function baseStatus(day: QueryResponse): Omit<DayStatus, 'unstable'> {
  const holiday = day.redDay ? holidayName(day.date) : null;
  const intervals = toIntervals(day);
  const hours = `${trimSeconds(day.openingTime)}-${trimSeconds(day.closingTime)}`;
  const allDay = hours === HOURS_ALWAYS_OPEN;

  // Rekkefølgen er bevisst: maskering og manglende oppsett er viktigere å formidle
  // enn åpningstiden, fordi de betyr at tallet i cellen ikke kan stoles på.
  //
  // `masked` settes bare når kalenderen er åpen for uinnloggede. I dag ligger
  // hele appen bak ansatt.nav.no, så denne grenen er hvilende.
  if (day.masked) {
    return {
      kind: 'masked',
      label: 'Intern åpningstid',
      detail: 'Logg inn som ansatt for å se',
      intervals: [],
      allDay: false,
      holiday,
    };
  }

  /*
   * Ingen egen gren for `warningMessage`.
   *
   * Traff ingen regel — enten fordi tjenesten mangler gruppe eller fordi ingen
   * regel dekker datoen — svarer backend med `DEFAULT_DISPLAY_DATA`, som er
   * døgnåpent. Det er den avtalte betydningen, og alle som bruker API-et ser
   * det slik. Å tegne «ikke satt opp» her ville gjort kalenderen uenig med
   * tjenestene den beskriver. Manglende oppsett er en administrasjonssak, og
   * fanges opp av `lib/health.ts` under /admin.
   */

  /*
   * Rød dag er en markering, ikke en åpningstid. Tjenestens regler avgjør om
   * den er åpen, så detaljlinjen viser det samme som en vanlig dag ville gjort.
   */
  if (day.redDay) {
    const hoursText = allDay
      ? 'døgnåpen'
      : intervals.length === 0
        ? 'stengt'
        : `åpen ${fmt(intervals[0].from)}–${fmt(intervals[intervals.length - 1].to)}`;
    return {
      kind: 'redDay',
      label: 'Rød dag',
      detail: holiday ? `${holiday} · ${hoursText}` : capitalize(hoursText),
      intervals: allDay ? [] : intervals,
      allDay,
      holiday,
    };
  }

  if (allDay) {
    return { kind: 'open', label: 'Døgnåpen', detail: null, intervals: [], allDay: true, holiday };
  }

  if (intervals.length === 0) {
    return {
      kind: 'closed',
      label: 'Stengt',
      detail: weekendDetail(day.date) ?? 'Stengt hele dagen',
      intervals: [],
      allDay: false,
      holiday,
    };
  }

  const first = intervals[0];
  const last = intervals[intervals.length - 1];
  return {
    kind: 'open',
    label: `Åpen ${fmt(first.from)}–${fmt(last.to)}`,
    detail: null,
    intervals,
    allDay: false,
    holiday,
  };
}

function fmt(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export { fmt as formatMinutes };

/** Full status som én setning for `aria-label`. Skjermlesere får aldri bare farge. */
export function statusAriaLabel(day: QueryResponse, status: DayStatus): string {
  const date = new Date(`${day.date}T00:00:00Z`);
  const dateText = new Intl.DateTimeFormat('nb-NO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
    timeZone: 'UTC',
  }).format(date);

  const parts = [dateText];
  switch (status.kind) {
    case 'open':
      parts.push(status.allDay ? 'døgnåpen' : status.label.toLowerCase().replace('–', ' til '));
      break;
    case 'redDay': {
      const hours = status.allDay
        ? 'døgnåpen'
        : status.intervals.length === 0
          ? 'stengt'
          : `åpen ${fmt(status.intervals[0].from)} til ${fmt(status.intervals[status.intervals.length - 1].to)}`;
      parts.push(status.holiday ? `rød dag, ${status.holiday.toLowerCase()}, ${hours}` : `rød dag, ${hours}`);
      break;
    }
    case 'closed':
      parts.push('stengt hele dagen');
      break;
    case 'warning':
      parts.push('åpningstider ikke satt opp');
      break;
    case 'masked':
      parts.push('intern åpningstid, krever innlogging');
      break;
  }
  // Må med i teksten: ellers ville merket vært synlig, men usynlig for skjermleser.
  if (status.unstable) parts.push('merket som ustabil periode');
  return parts.join(', ');
}
