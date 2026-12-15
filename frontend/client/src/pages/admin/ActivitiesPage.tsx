import { useEffect, useState } from 'react';
import {
  Alert,
  BodyLong,
  BodyShort,
  Button,
  DatePicker,
  HStack,
  Heading,
  Tag,
  VStack,
  useDatepicker,
} from '@navikt/ds-react';
import { useSearchParams } from 'react-router-dom';
import type { Activity } from '../../api/types';
import { ApiError } from '../../api/client';
import { DeleteDialog } from '../../components/admin/DeleteDialog';
import { ActivityFormModal } from '../../components/admin/ActivityFormModal';
import { EmptyState, ErrorState } from '../../components/common/ErrorState';
import { useActivitiesRange, useDeleteActivity } from '../../hooks/activities';
import { useServices, useSession } from '../../hooks/queries';
import { formatActivityDateTime } from '../../lib/activity';
import { dateToIso, isoToDate, shiftMonthKeepingDay, todayIso, validIsoDate } from '../../lib/date';
import './ActivitiesPage.css';

export function ActivitiesPage() {
  const session = useSession();

  if (session.isPending) {
    return (
      <p className="oh-activities__status" role="status">
        Henter tilgang …
      </p>
    );
  }
  if (session.isError) {
    return <ErrorState message="Vi klarte ikke å kontrollere tilgangen." onRetry={() => session.refetch()} />;
  }
  if (!session.data?.isAdmin) {
    return <Alert variant="warning">Du har ikke tilgang til aktiviteter.</Alert>;
  }

  return <ActivitiesContent />;
}

function ActivitiesContent() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [editing, setEditing] = useState<Activity | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [success, setSuccess] = useState('');
  const today = todayIso();
  const from = validIsoDate(searchParams.get('fra')) ?? today;
  const to = validIsoDate(searchParams.get('til')) ?? shiftMonthKeepingDay(today, 1);
  const activities = useActivitiesRange(from, to);
  const services = useServices();
  const remove = useDeleteActivity();
  const serviceNames = new Map((services.data ?? []).map((service) => [service.id, service.name]));

  function updateDate(key: 'fra' | 'til', value: string) {
    const next = new URLSearchParams(searchParams);
    next.set(key, value);
    setSearchParams(next, { replace: true });
  }

  function startEditing(activity: Activity | 'new') {
    setSuccess('');
    setEditing(activity);
  }

  function startDeleting(activity: Activity) {
    setSuccess('');
    remove.reset();
    setDeleting(activity);
  }

  function finishEditing() {
    setEditing(null);
    setSuccess(editing === 'new' ? 'Aktiviteten er opprettet.' : 'Aktiviteten er lagret.');
  }

  function confirmDelete() {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => {
        setDeleting(null);
        setSuccess('Aktiviteten er slettet.');
      },
    });
  }

  const deleteError = remove.error
    ? remove.error instanceof ApiError
      ? remove.error.message
      : 'Aktiviteten kunne ikke slettes. Prøv igjen.'
    : '';

  return (
    <VStack className="oh-activities" gap="5">
      <HStack align="end" justify="space-between" wrap gap="4">
        <Heading level="1" size="large">
          Aktiviteter
        </Heading>
        <Button onClick={() => startEditing('new')}>Ny aktivitet</Button>
      </HStack>

      {success && (
        <Alert variant="success" closeButton onClose={() => setSuccess('')}>
          {success}
        </Alert>
      )}

      {deleteError && !deleting && (
        <Alert variant="error" aria-live="assertive">
          {deleteError}
        </Alert>
      )}

      <section className="oh-activities__filters" aria-label="Filtrer aktiviteter">
        <DateFilter id="oh-activities-from" label="Fra" value={from} onChange={(value) => updateDate('fra', value)} />
        <DateFilter id="oh-activities-to" label="Til" value={to} onChange={(value) => updateDate('til', value)} />
      </section>

      {services.isPending && (
        <BodyShort className="oh-activities__status" role="status">
          Henter tjenestelisten …
        </BodyShort>
      )}
      {services.isError && (
        <ErrorState message="Vi klarte ikke å hente tjenestene." onRetry={() => services.refetch()} />
      )}

      <section aria-label="Aktiviteter i valgt periode" aria-busy={activities.isPending}>
        {activities.isPending && (
          <BodyShort className="oh-activities__status" role="status">
            Henter aktiviteter …
          </BodyShort>
        )}
        {activities.isError && (
          <ErrorState
            message="Vi klarte ikke å hente aktivitetene."
            onRetry={() => activities.refetch()}
          />
        )}
        {activities.isSuccess && activities.data.length === 0 && (
          <EmptyState
            title="Ingen aktiviteter i perioden"
            description="Prøv en annen periode, eller opprett en ny aktivitet."
            actionLabel="Ny aktivitet"
            onAction={() => startEditing('new')}
          />
        )}
        {activities.isSuccess && activities.data.length > 0 && (
          <ul className="oh-activities__list">
            {activities.data.map((activity) => (
              <li key={activity.id}>
                <article className="oh-activity-card">
                  <div className="oh-activity-card__heading">
                    <Heading level="2" size="small">
                      {activity.header}
                    </Heading>
                    {activity.ongoing && <Tag size="small" variant="success">Pågår</Tag>}
                    {activity.source === 'SLACK' && (
                      <Tag size="small" variant="info">Fra Slack</Tag>
                    )}
                  </div>
                  <BodyLong>{activity.message}</BodyLong>
                  <dl className="oh-activity-card__details">
                    <div>
                      <dt>Tjenester</dt>
                      <dd>{describeServices(activity, serviceNames, services.isPending, services.isError)}</dd>
                    </div>
                    {(activity.start || activity.end) && (
                      <div>
                        <dt>Periode</dt>
                        <dd>
                          {activity.start && <span>Fra {formatActivityDateTime(activity.start)}</span>}
                          {activity.end && <span>Til {formatActivityDateTime(activity.end)}</span>}
                        </dd>
                      </div>
                    )}
                    {activity.onlyShowForNavEmployees && (
                      <div>
                        <dt>Synlighet</dt>
                        <dd>Kun for Nav-ansatte</dd>
                      </div>
                    )}
                  </dl>
                  <HStack className="oh-activity-card__actions" gap="2">
                    <Button
                      size="small"
                      variant="secondary"
                      aria-label={`Rediger aktiviteten «${activity.header}»`}
                      onClick={() => startEditing(activity)}
                    >
                      Rediger
                    </Button>
                    <Button
                      size="small"
                      variant="tertiary"
                      aria-label={`Slett aktiviteten «${activity.header}»`}
                      onClick={() => startDeleting(activity)}
                    >
                      Slett
                    </Button>
                  </HStack>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing !== null && (
        <ActivityFormModal
          key={editing === 'new' ? 'new' : editing.id}
          activity={editing === 'new' ? null : editing}
          services={services.data}
          servicesPending={services.isPending}
          servicesError={services.isError}
          onRetryServices={() => services.refetch()}
          onClose={() => setEditing(null)}
          onSaved={finishEditing}
        />
      )}

      {deleting && (
        <DeleteDialog
          open
          noun="Aktiviteten"
          name={deleting.header}
          conflicts={[]}
          note="Aktiviteten fjernes fra forsiden. Åpningstidene endres ikke."
          error={deleteError || undefined}
          deleting={remove.isPending}
          onClose={() => {
            if (!remove.isPending) {
              setDeleting(null);
              remove.reset();
            }
          }}
          onConfirm={confirmDelete}
        />
      )}
    </VStack>
  );
}

function DateFilter({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  const { datepickerProps, inputProps, selectedDay, setSelected } = useDatepicker({
    defaultSelected: isoToDate(value),
    onDateChange: (picked) => {
      if (!picked) return;
      setDraft(null);
      setShowError(false);
      const iso = dateToIso(picked);
      if (iso !== value) onChange(iso);
    },
  });

  useEffect(() => {
    if (selectedDay && dateToIso(selectedDay) === value) return;
    setSelected(isoToDate(value));
  }, [value]);

  return (
    <DatePicker
      {...datepickerProps}
      onDayClick={(day) => {
        setSelected(day);
        datepickerProps.onClose?.();
      }}
    >
      <DatePicker.Input
        id={id}
        label={label}
        description="Format: dd.mm.åååå"
        spellCheck={false}
        inputMode="numeric"
        maxLength={10}
        setAnchorRef={inputProps.setAnchorRef}
        value={draft ?? inputProps.value}
        onChange={(event) => {
          const text = maskDate(event.currentTarget.value, String(draft ?? inputProps.value ?? ''));
          const parts = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);
          const iso = parts && validIsoDate(`${parts[3]}-${parts[2]}-${parts[1]}`);
          if (iso) setSelected(isoToDate(iso));
          else setDraft(text);
        }}
        onBlur={() => setShowError(draft !== null)}
        error={showError && draft !== null ? 'Skriv inn en gyldig dato, for eksempel 10.02.2026.' : undefined}
      />
    </DatePicker>
  );
}

/**
 * Legger inn punktumene i `dd.mm.åååå` når brukeren skriver eller limer inn.
 * Ren sletting står urørt, ellers ville et slettet punktum midt i datoen kommet tilbake.
 */
function maskDate(next: string, previous: string): string {
  if (isDeletion(next, previous)) return next;
  const digits = next.replace(/\D/g, '').slice(0, 8);
  let masked = digits.slice(0, 2);
  if (digits.length >= 2) masked += `.${digits.slice(2, 4)}`;
  if (digits.length >= 4) masked += `.${digits.slice(4)}`;
  return masked;
}

function isDeletion(next: string, previous: string): boolean {
  if (next.length >= previous.length) return false;
  let prefix = 0;
  while (prefix < next.length && next[prefix] === previous[prefix]) prefix++;
  return previous.endsWith(next.slice(prefix));
}

function describeServices(
  activity: Activity,
  names: Map<string, string>,
  pending: boolean,
  failed: boolean,
): string {
  const extra = activity.serviceNames ?? [];
  if (activity.serviceIds.length === 0 && extra.length === 0) return 'Generell aktivitet';
  if (activity.serviceIds.length > 0 && pending) return 'Henter tjenestene …';
  if (activity.serviceIds.length > 0 && failed) return 'Tjenestelisten er utilgjengelig';
  const catalog = activity.serviceIds.map((id) => names.get(id) ?? id);
  const seen = new Set(catalog.map((name) => name.toLocaleLowerCase('nb')));
  return [...catalog, ...extra.filter((name) => !seen.has(name.toLocaleLowerCase('nb')))].join(', ');
}
