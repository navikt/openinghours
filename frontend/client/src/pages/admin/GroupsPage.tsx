import { useId, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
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
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  FolderIcon,
  LayersIcon,
} from '@navikt/aksel-icons';
import type { OhGroup } from '../../api/types';
import { useServices } from '../../hooks/queries';
import { useCreateGroup, useGroups, useRules, useServiceGroupLinks } from '../../hooks/admin';
import { DelayedLoader } from '../../components/common/DelayedLoader';
import { EmptyState, ErrorState } from '../../components/common/ErrorState';
import { formatRule } from '../../lib/rule';
import { buildLevel, buildRegistry, type Registry, type TreeNode } from '../../lib/tree';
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
  const parents = collectParents(groups.data);

  const rows = groups.data.map((group) =>
    describeGroup(
      group,
      registry,
      usage.get(group.id) ?? EMPTY_USAGE,
      parents.get(group.id) ?? [],
      serviceName,
    ),
  );
  const counts: Record<Filter, number> = {
    alle: rows.length,
    brukt: rows.filter((r) => r.status === 'brukt').length,
    ubrukt: rows.filter((r) => r.status === 'ubrukt').length,
    tom: rows.filter((r) => r.status === 'tom').length,
  };
  const visible = filter === 'alle' ? rows : rows.filter((r) => r.status === filter);
  const sections = SECTIONS.map((section) => ({
    ...section,
    rows: visible.filter((r) => r.section === section.value),
  })).filter((section) => section.rows.length > 0);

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
      ) : links.isPending ? (
        <DelayedLoader />
      ) : (
        <>
          {links.isError && (
            <Alert variant="warning" size="small">
              Vi klarte ikke å hente hvilke tjenester som bruker gruppene. Inndelingen kan være
              ufullstendig.
            </Alert>
          )}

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

          {sections.length === 0 ? (
            <BodyShort textColor="subtle">Ingen grupper passer filteret.</BodyShort>
          ) : (
            sections.map((section) => (
              <section
                key={section.value}
                className="oh-groupsection"
                aria-labelledby={`oh-groupsection-${section.value}`}
              >
                <Heading level="2" size="small" id={`oh-groupsection-${section.value}`}>
                  {section.title} ({section.rows.length})
                </Heading>
                <BodyShort size="small" textColor="subtle" spacing>
                  {section.description}
                </BodyShort>
                <ul className="oh-grouprows">
                  {section.rows.map((row) => (
                    <li key={row.id}>
                      <GroupRow row={row} registry={registry} parents={parents} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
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

type Status = 'brukt' | 'ubrukt' | 'tom';
type Filter = 'alle' | Status;
type Section = 'tjeneste' | 'delgruppe' | 'frittstaende';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'brukt', label: 'I bruk' },
  { value: 'ubrukt', label: 'Ikke i bruk' },
  { value: 'tom', label: 'Tomme' },
];

const SECTIONS: { value: Section; title: string; description: string }[] = [
  {
    value: 'tjeneste',
    title: 'Koblet til tjenester',
    description:
      'Tjenestene bruker disse gruppene direkte. Vis innholdet for å se delgrupper og regler i prioritert rekkefølge.',
  },
  {
    value: 'delgruppe',
    title: 'Delgrupper',
    description:
      'Byggeklosser som ligger inni andre grupper. De gjelder for tjenestene som bruker gruppene over.',
  },
  {
    value: 'frittstaende',
    title: 'Ikke koblet',
    description: 'Verken koblet til en tjeneste eller lagt inn i en annen gruppe.',
  },
];

const MEMBER_LIMIT = 8;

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

/** Navnene på gruppene som har gruppen som direkte medlem. */
function collectParents(groups: OhGroup[]): Map<string, string[]> {
  const ids = new Set(groups.map((g) => g.id));
  const parents = new Map<string, string[]>();
  for (const group of groups) {
    for (const id of new Set(group.ruleGroupIds ?? [])) {
      if (id === group.id || !ids.has(id)) continue;
      parents.set(id, [...(parents.get(id) ?? []), group.name]);
    }
  }
  for (const names of parents.values()) names.sort(byName);
  return parents;
}

interface GroupRowData {
  id: string;
  name: string;
  rules: number;
  subgroups: number;
  services: string[];
  via: string[];
  parents: string[];
  status: Status;
  section: Section;
}

const byName = (a: string, b: string) => a.localeCompare(b, 'nb');

function countMembers(group: OhGroup | undefined, registry: Registry) {
  const ids = group?.ruleGroupIds ?? [];
  const subgroups = ids.filter((id) => registry.groups.has(id)).length;
  return { rules: ids.length - subgroups, subgroups };
}

function describeGroup(
  group: OhGroup,
  registry: Registry,
  usage: Usage,
  parents: string[],
  serviceName: Map<string, string>,
): GroupRowData {
  const { rules, subgroups } = countMembers(group, registry);
  const services = [...new Set([...usage.direct, ...usage.inherited])]
    .map((serviceId) => serviceName.get(serviceId) ?? 'Ukjent tjeneste')
    .sort(byName);
  const status: Status = rules + subgroups === 0 ? 'tom' : services.length > 0 ? 'brukt' : 'ubrukt';
  const section: Section =
    usage.direct.size > 0 ? 'tjeneste' : parents.length > 0 ? 'delgruppe' : 'frittstaende';
  return {
    id: group.id,
    name: group.name,
    rules,
    subgroups,
    services,
    via: usage.direct.size === 0 ? [...usage.via].sort(byName) : [],
    parents,
    status,
    section,
  };
}

function listText(names: string[], max = 3): string {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} og ${names.length - max} til` : shown;
}

function usageText(row: GroupRowData): string {
  if (row.services.length === 0) return 'Ingen tjenester bruker gruppen';
  const via = row.via.length > 0 ? ` via ${row.via.join(', ')}` : '';
  return `Brukt av ${listText(row.services)}${via}`;
}

const STATUS_TAG: Record<Status, { label: string; variant: 'success' | 'neutral' | 'warning' }> = {
  brukt: { label: 'I bruk', variant: 'success' },
  ubrukt: { label: 'Ikke i bruk', variant: 'neutral' },
  tom: { label: 'Tom', variant: 'warning' },
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function memberSummary(rules: number, subgroups: number): string {
  if (rules + subgroups === 0) return 'Tom';
  return [
    rules > 0 && plural(rules, 'regel', 'regler'),
    subgroups > 0 && plural(subgroups, 'undergruppe', 'undergrupper'),
  ]
    .filter(Boolean)
    .join(' · ');
}

function GroupRow({
  row,
  registry,
  parents,
}: {
  row: GroupRowData;
  registry: Registry;
  parents: Map<string, string[]>;
}) {
  const [open, setOpen] = useState(false);
  const treeId = useId();
  const tag = STATUS_TAG[row.status];

  return (
    <article className={`oh-grouprow oh-grouprow--${row.status}`}>
      <div className="oh-grouprow__main">
        <span className="oh-grouprow__icon" aria-hidden>
          <FolderIcon />
        </span>

        <div className="oh-grouprow__body">
          <div className="oh-grouprow__top">
            <Heading level="3" size="xsmall">
              <RouterLink className="oh-grouprow__link" to={`/admin/grupper/${row.id}`}>
                {row.name}
              </RouterLink>
            </Heading>
            <Tag size="xsmall" variant={tag.variant}>
              {tag.label}
            </Tag>
          </div>

          {row.status === 'tom' ? (
            <BodyShort size="small" textColor="subtle">
              Ingen regler ennå — åpne gruppen for å legge til.
            </BodyShort>
          ) : (
            <div className="oh-grouprow__stats">
              {row.rules > 0 && (
                <span>
                  <ClockIcon aria-hidden /> {plural(row.rules, 'regel', 'regler')}
                </span>
              )}
              {row.subgroups > 0 && (
                <span>
                  <LayersIcon aria-hidden /> {plural(row.subgroups, 'undergruppe', 'undergrupper')}
                </span>
              )}
            </div>
          )}

          {row.section === 'delgruppe' && (
            <BodyShort size="small">Inngår i {listText(row.parents)}</BodyShort>
          )}
          <BodyShort size="small" textColor="subtle">
            {usageText(row)}
          </BodyShort>
        </div>

        {row.status !== 'tom' && (
          <Button
            size="small"
            variant="tertiary"
            className="oh-grouprow__toggle"
            icon={open ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
            aria-expanded={open}
            aria-controls={treeId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? 'Skjul innhold' : 'Vis innhold'}
          </Button>
        )}
      </div>

      {open && (
        <div id={treeId} className="oh-grouprow__tree">
          <MemberTree
            groupId={row.id}
            groupName={row.name}
            prefix=""
            depth={0}
            ancestors={new Set([row.id])}
            registry={registry}
            parents={parents}
          />
        </div>
      )}
    </article>
  );
}

interface TreeProps {
  registry: Registry;
  parents: Map<string, string[]>;
}

// Bygger bare de synlige radene på dette nivået. Undergrupper bygges først når
// de foldes ut, så store, delte hierarkier ikke blokkerer siden.
function MemberTree({
  groupId,
  groupName,
  prefix,
  depth,
  ancestors,
  registry,
  parents,
}: TreeProps & {
  groupId: string;
  groupName: string;
  prefix: string;
  depth: number;
  ancestors: ReadonlySet<string>;
}) {
  const { nodes: shown, total } = buildLevel(groupId, registry, {
    prefix,
    depth,
    ancestors,
    limit: MEMBER_LIMIT,
  });
  return (
    <ul className="oh-membertree" aria-label={`Innholdet i ${groupName}, i prioritert rekkefølge`}>
      {shown.map((node) => (
        <li key={node.priority} className="oh-membertree__item">
          {node.kind === 'group' ? (
            <SubgroupNode node={node} ancestors={ancestors} registry={registry} parents={parents} />
          ) : (
            <RuleNode node={node} />
          )}
        </li>
      ))}
      {total > shown.length && (
        <li className="oh-membertree__more">
          <RouterLink to={`/admin/grupper/${groupId}`}>
            Se alle {total} medlemmer i {groupName}
          </RouterLink>
        </li>
      )}
    </ul>
  );
}

function RuleNode({ node }: { node: TreeNode }) {
  return (
    <div className="oh-membertree__row">
      <span className="oh-membertree__priority">{node.priority}</span>
      <ClockIcon className="oh-membertree__icon" aria-hidden />
      <div className="oh-membertree__text">
        <BodyShort size="small">{node.name}</BodyShort>
        {node.rule && (
          <BodyShort size="small" textColor="subtle">
            {formatRule(node.rule)}
          </BodyShort>
        )}
      </div>
    </div>
  );
}

function SubgroupNode({
  node,
  ancestors,
  registry,
  parents,
}: TreeProps & {
  node: TreeNode;
  ancestors: ReadonlySet<string>;
}) {
  const [open, setOpen] = useState(false);
  const childrenId = useId();
  const { rules, subgroups } = countMembers(registry.groups.get(node.id), registry);
  const otherParents = (parents.get(node.id)?.length ?? 1) - 1;
  const expandable = !node.truncated && !node.cycle && (node.memberCount ?? 0) > 0;

  return (
    <>
      <div className="oh-membertree__row">
        <span className="oh-membertree__priority">{node.priority}</span>
        {expandable ? (
          <button
            type="button"
            className="oh-membertree__toggle"
            aria-expanded={open}
            aria-controls={childrenId}
            aria-label={`${open ? 'Skjul' : 'Vis'} innholdet i ${node.name}`}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}
          </button>
        ) : (
          <FolderIcon className="oh-membertree__icon" aria-hidden />
        )}
        <div className="oh-membertree__text">
          <BodyShort size="small" weight="semibold">
            <RouterLink to={`/admin/grupper/${node.id}`}>{node.name}</RouterLink>
          </BodyShort>
          <BodyShort size="small" textColor="subtle">
            {memberSummary(rules, subgroups)}
            {otherParents > 0 && ` · også i ${plural(otherParents, 'annen gruppe', 'andre grupper')}`}
            {node.truncated && rules + subgroups > 0 && ' · åpne gruppen for å se innholdet'}
          </BodyShort>
        </div>
      </div>
      {open && expandable && (
        <div id={childrenId} className="oh-membertree__children">
          <MemberTree
            groupId={node.id}
            groupName={node.name}
            prefix={node.priority}
            depth={node.depth + 1}
            ancestors={new Set([...ancestors, node.id])}
            registry={registry}
            parents={parents}
          />
        </div>
      )}
    </>
  );
}
