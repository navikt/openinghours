import { Alert, BodyLong, BodyShort, Box, CopyButton, Heading, Label } from '@navikt/ds-react';
import { XMarkIcon } from '@navikt/aksel-icons';
import { Button } from '@navikt/ds-react';
import type { QueryResponse } from '../../api/types';
import type { TimedActivity } from '../../lib/activity';
import { formatDateLong, weekdayName } from '../../lib/date';
import { formatRule } from '../../lib/rule';
import { deriveStatus } from '../../lib/status';
import { ActivityList } from '../activities/ActivityList';
import { AppLink } from '../common/AppLink';
import { StatusBadge } from './StatusBadge';
import './DayDetailPanel.css';

interface Props {
  day: QueryResponse;
  loggedIn: boolean;
  onClose: () => void;
  headingRef?: React.Ref<HTMLHeadingElement>;
  /** Vedlikehold og nedetid som berører tjenesten denne dagen. */
  activities?: readonly TimedActivity[];
  /** Lenke til dagsvisningen for alle tjenester samme dato. */
  allServicesTo?: string;
}

const NO_SERVICES = new Map<string, { name: string }>();

/**
 * Detaljer for valgt dag.
 *
 * Regelnavn og regeluttrykk vises kun til innloggede — de er intern informasjon
 * om hvordan åpningstiden er satt opp.
 */
export function DayDetailPanel({
  day,
  loggedIn,
  onClose,
  headingRef,
  activities = [],
  allServicesTo,
}: Props) {
  const status = deriveStatus(day);

  return (
    <Box.New
      className="oh-panel"
      padding="6"
      borderRadius="large"
      borderWidth="1"
      borderColor="neutral-subtle"
      background="default"
    >
      <div className="oh-panel__head">
        <Label size="small" textColor="subtle">
          Detaljer for dagen
        </Label>
        <Button
          variant="tertiary-neutral"
          size="small"
          icon={<XMarkIcon aria-hidden />}
          onClick={onClose}
          title="Lukk detaljer"
        />
      </div>

      <Heading level="2" size="small" ref={headingRef} tabIndex={-1}>
        {formatDateLong(day.date)} · {weekdayName(day.date)}
      </Heading>

      <StatusBadge kind={status.kind} label={status.label} />
      {status.detail && (
        <BodyShort size="small" textColor="subtle">
          {status.detail}
        </BodyShort>
      )}

      {/* Ingen advarsel: uten regel er tjenesten døgnåpen, ikke ukjent. Linjen
          forklarer bare hvorfor det står døgnåpent uten at noen har satt det. */}
      {day.warningMessage && (
        <BodyShort size="small" textColor="subtle">
          Ingen åpningstidsregel treffer datoen, så tjenesten regnes som døgnåpen.
        </BodyShort>
      )}

      {status.unstable && (
        <Alert variant="warning" size="small" inline={false}>
          Denne perioden er markert som ustabil. Åpningstiden over gjelder, men tjenesten kan
          være ustabil eller utilgjengelig i deler av tiden.
        </Alert>
      )}

      {day.masked && (
        <Alert variant="info" size="small">
          Åpningstiden denne dagen gjelder kun Nav-ansatte. Logg inn for å se den.
        </Alert>
      )}

      {(day.displayHeader || day.displayText) && (
        <div className="oh-panel__message">
          {day.displayHeader && (
            <BodyShort weight="semibold">{day.displayHeader}</BodyShort>
          )}
          {day.displayText && <BodyLong size="small">{day.displayText}</BodyLong>}
        </div>
      )}

      {activities.length > 0 && (
        <div className="oh-panel__activities">
          <Label size="small" textColor="subtle">
            Vedlikehold og nedetid
          </Label>
          <ActivityList
            activities={activities}
            servicesById={NO_SERVICES}
            showServices={false}
            loggedIn={loggedIn}
          />
        </div>
      )}

      {loggedIn && day.matchedRule && (
        <div className="oh-panel__rule">
          <Label size="small" textColor="subtle">
            Regel som traff
          </Label>
          <BodyShort weight="semibold">{day.matchedRule.name}</BodyShort>
          <BodyShort size="small">{formatRule(day.matchedRule.rule)}</BodyShort>
          <div className="oh-panel__expression">
            <code>{day.matchedRule.rule}</code>
            <CopyButton copyText={day.matchedRule.rule} size="small" title="Kopier regeluttrykket" />
          </div>
          <BodyShort size="small" textColor="subtle">
            Rød dag: {day.redDay ? 'ja' : 'nei'}
            {status.holiday ? ` (${status.holiday})` : ''}
          </BodyShort>
        </div>
      )}

      {allServicesTo && (
        <AppLink to={allServicesTo}>Se alle tjenester denne dagen</AppLink>
      )}
    </Box.New>
  );
}
