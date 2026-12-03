import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  BodyShort,
  Button,
  Chips,
  HStack,
  Heading,
  Modal,
  Tag,
  TextField,
  VStack,
} from '@navikt/ds-react';
import { ChevronRightIcon, ClockIcon, FolderIcon, LayersIcon } from '@navikt/aksel-icons';
import type { OhGroup } from '../../api/types';
import { useServices } from '../../hooks/queries';
import { useCreateGroup, useGroups, useRules, useServiceGroupLinks } from '../../hooks/admin';
import { DelayedLoader } from '../../components/common/DelayedLoader';
import { EmptyState, ErrorState } from '../../components/common/ErrorState';
import { buildRegistry, buildTree, type Registry } from '../../lib/tree';
import './GroupsPage.css';

export function GroupsPage() {
  const groups = useGroups();
  const rules = useRules();
  const links = useServiceGroupLinks(groups.data);
  const create = useCreateGroup();
  const [newOpen, setNewOpen] = useState(false);
  const [name, setName] = useState('');
  const [filter, setFilter] = useState<Filter>('alle');
  const services = useServices();

  if (groups.isPending || rules.isPending) return <DelayedLoader />;
  if (groups.isError) {
    return <ErrorState message="Vi klarte ikke å hente gruppene." onRetry={() => groups.refetch()} />;
  }

  const registry = buildRegistry(groups.data, rules.data ?? []);

  const serviceName = new Map((services.data ?? []).map((s) => [s.id, s.name]));
  const usage = collectUsage(groups.data, links.byService);

  const cards = groups.data.map((group) =>
    describeGroup(group, registry, usage.get(group.id) ?? EMPTY_USAGE, serviceName, links.isPending),
  );
  const counts: Record<Filter, number> = {
    alle: cards.length,
    brukt: cards.filter((c) => c.status === 'brukt').length,
    ubrukt: cards.filter((c) => c.status === 'ubrukt').length,
    tom: cards.filter((c) => c.status === 'tom').length,
  };
  const visible = filter === 'alle' ? cards : cards.filter((c) => c.status === filter);

  return (
    <VStack gap="5">
      <HStack justify="space-between" align="end" wrap gap="4">
        <div>
          <Heading level="1" size="large">
            Åpningstidsgrupper
          </Heading>
          <BodyShort textColor="subtle">
            {groups.data.length} {groups.data.length === 1 ? 'gruppe' : 'grupper'} · rekkefølgen i
            gruppen bestemmer hvilken regel som vinner
          </BodyShort>
        </div>
        <Button onClick={() => setNewOpen(true)}>Ny gruppe</Button>
      </HStack>

      {groups.data.length === 0 ? (
        <EmptyState
          title="Ingen grupper ennå"
          description="En gruppe samler reglene som gjelder for en tjeneste, i prioritert rekkefølge."
          actionLabel="Lag den første gruppen"
          onAction={() => setNewOpen(true)}
        />
      ) : (
        <>
          <Chips aria-label="Filtrer grupper">
            {FILTERS.map(({ value, label }) => (
              <Chips.Toggle
                key={value}
                selected={filter === value}
                checkmark={false}
                onClick={() => setFilter(value)}
              >
                {`${label} (${counts[value]})`}
              </Chips.Toggle>
            ))}
          </Chips>

          {visible.length === 0 ? (
            <BodyShort textColor="subtle">Ingen grupper passer filteret.</BodyShort>
          ) : (
            <ul className="oh-groupcards">
              {visible.map((card) => (
                <li key={card.id}>
                  <GroupCard card={card} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        header={{ heading: 'Ny åpningstidsgruppe' }}
        width="small"
      >
        <Modal.Body>
          <TextField
            label="Navn på gruppen"
            description="Beskriv hvem gruppen gjelder for, for eksempel «Selvbetjening ordinær»."
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <BodyShort size="small" textColor="subtle" spacing>
            Gruppen opprettes tom. Du legger til regler etterpå.
          </BodyShort>
        </Modal.Body>
        <Modal.Footer>
          <Button
            loading={create.isPending}
            disabled={name.trim() === ''}
            onClick={async () => {
              await create.mutateAsync({ name: name.trim() });
              setName('');
              setNewOpen(false);
            }}
          >
            Opprett gruppen
          </Button>
          <Button variant="tertiary" onClick={() => setNewOpen(false)}>
            Avbryt
          </Button>
        </Modal.Footer>
      </Modal>
    </VStack>
  );
}

type Status = 'brukt' | 'ubrukt' | 'tom' | 'ukjent';
type Filter = 'alle' | Exclude<Status, 'ukjent'>;

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'brukt', label: 'I bruk' },
  { value: 'ubrukt', label: 'Ikke i bruk' },
  { value: 'tom', label: 'Tomme' },
];

const PREVIEW = 3;

interface Usage {
  direct: Set<string>;
  inherited: Set<string>;
  via: Set<string>;
}

const EMPTY_USAGE: Usage = { direct: new Set(), inherited: new Set(), via: new Set() };

// En undergruppe er i bruk når en gruppe over den er koblet til en tjeneste,
// fordi reglene i undergruppen da gjelder for tjenesten.
function collectUsage(
  groups: OhGroup[],
  byService: Map<string, OhGroup>,
): Map<string, Usage> {
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const usage = new Map<string, Usage>();
  const entry = (id: string) => {
    let u = usage.get(id);
    if (!u) {
      u = { direct: new Set(), inherited: new Set(), via: new Set() };
      usage.set(id, u);
    }
    return u;
  };

  const directServices = new Map<string, string[]>();
  for (const [serviceId, group] of byService) {
    entry(group.id).direct.add(serviceId);
    directServices.set(group.id, [...(directServices.get(group.id) ?? []), serviceId]);
  }

  for (const [rootId, serviceIds] of directServices) {
    const root = groupById.get(rootId);
    if (!root) continue;
    const visited = new Set([rootId]);
    const stack = [...(root.ruleGroupIds ?? [])];
    while (stack.length > 0) {
      const id = stack.pop()!;
      const child = groupById.get(id);
      if (!child || visited.has(id)) continue;
      visited.add(id);
      const u = entry(id);
      serviceIds.forEach((serviceId) => u.inherited.add(serviceId));
      u.via.add(root.name);
      stack.push(...(child.ruleGroupIds ?? []));
    }
  }
  return usage;
}

interface GroupCardData {
  id: string;
  name: string;
  rules: number;
  subgroups: number;
  preview: string[];
  more: number;
  services: string[];
  via: string[];
  status: Status;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'nb');

function describeGroup(
  group: OhGroup,
  registry: Registry,
  usage: Usage,
  serviceName: Map<string, string>,
  linksPending: boolean,
): GroupCardData {
  const members = buildTree(group.id, registry, 1);
  const services = [...new Set([...usage.direct, ...usage.inherited])]
    .map((serviceId) => serviceName.get(serviceId) ?? 'Ukjent tjeneste')
    .sort(byName);
  const status: Status =
    members.length === 0 ? 'tom' : linksPending ? 'ukjent' : services.length > 0 ? 'brukt' : 'ubrukt';
  return {
    id: group.id,
    name: group.name,
    rules: members.filter((m) => m.kind === 'rule').length,
    subgroups: members.filter((m) => m.kind === 'group').length,
    preview: members.slice(0, PREVIEW).map((m) => m.name),
    more: Math.max(members.length - PREVIEW, 0),
    services,
    via: usage.direct.size === 0 ? [...usage.via].sort(byName) : [],
    status,
  };
}

function usageText(card: GroupCardData): string {
  if (card.status === 'ukjent') return 'Henter tjenester …';
  if (card.services.length === 0) return 'Ingen tjenester bruker gruppen';
  const shown = card.services.slice(0, 3).join(', ');
  const rest = card.services.length > 3 ? ` og ${card.services.length - 3} til` : '';
  const via = card.via.length > 0 ? ` via ${card.via.join(', ')}` : '';
  return `Brukt av ${shown}${rest}${via}`;
}

const STATUS_TAG: Record<Exclude<Status, 'ukjent'>, { label: string; variant: 'success' | 'neutral' | 'warning' }> = {
  brukt: { label: 'I bruk', variant: 'success' },
  ubrukt: { label: 'Ikke i bruk', variant: 'neutral' },
  tom: { label: 'Tom', variant: 'warning' },
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function GroupCard({ card }: { card: GroupCardData }) {
  const tag = card.status === 'ukjent' ? null : STATUS_TAG[card.status];
  return (
    <article className={`oh-groupcard oh-groupcard--${card.status}`}>
      <span className="oh-groupcard__icon" aria-hidden>
        <FolderIcon />
      </span>

      <div className="oh-groupcard__body">
        <div className="oh-groupcard__top">
          <Heading level="2" size="xsmall">
            <RouterLink className="oh-groupcard__link" to={`/admin/grupper/${card.id}`}>
              {card.name}
            </RouterLink>
          </Heading>
          {tag && (
            <Tag size="xsmall" variant={tag.variant}>
              {tag.label}
            </Tag>
          )}
        </div>

        {card.status === 'tom' ? (
          <BodyShort size="small" textColor="subtle">
            Ingen regler ennå — åpne gruppen for å legge til.
          </BodyShort>
        ) : (
          <>
            <div className="oh-groupcard__stats">
              {card.rules > 0 && (
                <span>
                  <ClockIcon aria-hidden /> {plural(card.rules, 'regel', 'regler')}
                </span>
              )}
              {card.subgroups > 0 && (
                <span>
                  <LayersIcon aria-hidden /> {plural(card.subgroups, 'undergruppe', 'undergrupper')}
                </span>
              )}
            </div>
            <ul className="oh-groupcard__members" aria-label="Første medlemmer i prioritert rekkefølge">
              {card.preview.map((member, index) => (
                <li key={`${member}-${index}`}>{member}</li>
              ))}
              {card.more > 0 && <li className="oh-groupcard__more">+{card.more} til</li>}
            </ul>
          </>
        )}

        <BodyShort size="small" className="oh-groupcard__usage">
          {usageText(card)}
        </BodyShort>
      </div>

      <ChevronRightIcon className="oh-groupcard__chevron" aria-hidden />
    </article>
  );
}
