import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BodyShort,
  Button,
  Detail,
  ExpansionCard,
  HStack,
  Heading,
  Search,
  Select,
  Table,
  Tag,
  VStack,
} from '@navikt/ds-react';
import type { Rule } from '../../api/types';
import { useGroups, useRules } from '../../hooks/admin';
import { DelayedLoader } from '../../components/common/DelayedLoader';
import { ErrorState, EmptyState } from '../../components/common/ErrorState';
import { formatRule } from '../../lib/rule';
import { formatTimestamp } from '../../lib/date';
import { validateRule } from '../../lib/validate';
import { groupRules, type RuleEntry, type RuleSection } from '../../lib/ruleSections';
import './RulesPage.css';
import { AppLink } from '../../components/common/AppLink';

type Flag = 'alle' | 'ansatte' | 'ustabil' | 'ubrukt' | 'ugyldig';

export function RulesPage() {
  const rules = useRules();
  const groups = useGroups();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const flag = (params.get('flagg') as Flag) ?? 'alle';
  /*
   * «Åpne alle»/«Lukk alle» overstyrer standarden til neste filterendring.
   * Kortene styrer selv åpningen etterpå; `generation` i nøkkelen tvinger dem
   * til å lese `defaultOpen` på nytt når knappen trykkes eller filteret endres.
   */
  const [allOpen, setAllOpen] = useState<boolean | null>(null);
  const [generation, setGeneration] = useState(0);

  const sections = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matches = (entry: RuleEntry, inUse: boolean) => {
      const { rule } = entry;
      if (needle && !`${rule.name} ${rule.rule}`.toLowerCase().includes(needle)) return false;
      if (flag === 'ansatte') return rule.onlyShowForNavEmployees;
      if (flag === 'ustabil') return rule.unstableOpeningHours;
      if (flag === 'ubrukt') return !inUse;
      if (flag === 'ugyldig') return validateRule(rule.rule) !== null;
      return true;
    };
    return groupRules(rules.data ?? [], groups.data ?? [])
      .map((section) => ({
        ...section,
        entries: section.entries.filter((entry) => matches(entry, section.group !== null)),
      }))
      .filter((section) => section.entries.length > 0);
  }, [rules.data, groups.data, search, flag]);

  if (rules.isPending || groups.isPending) return <DelayedLoader />;
  if (rules.isError) {
    return <ErrorState message="Vi klarte ikke å hente reglene." onRetry={() => rules.refetch()} />;
  }

  const filtered = search.trim() !== '' || flag !== 'alle';
  const defaultOpen = allOpen ?? filtered;
  const resetOpen = () => {
    setAllOpen(null);
    setGeneration((g) => g + 1);
  };
  const toggleAll = () => {
    setAllOpen(!defaultOpen);
    setGeneration((g) => g + 1);
  };

  return (
    <VStack gap="5">
      <HStack justify="space-between" align="end" wrap gap="4">
        <div>
          <Heading level="1" size="large">
            Regler
          </Heading>
          <BodyShort textColor="subtle">
            {rules.data.length} {rules.data.length === 1 ? 'regel' : 'regler'}, sortert etter
            gruppene som bruker dem · en regel kan brukes i flere grupper
          </BodyShort>
        </div>
        <Button as={Link} to="/admin/regler/ny">
          Ny regel
        </Button>
      </HStack>

      <HStack gap="4" align="end" wrap>
        <Search
          label="Søk i navn og uttrykk"
          size="small"
          variant="simple"
          value={search}
          onChange={(value) => {
            setSearch(value);
            resetOpen();
          }}
          onClear={() => {
            setSearch('');
            resetOpen();
          }}
        />
        <Select
          label="Flagg"
          size="small"
          value={flag}
          onChange={(e) => {
            const next = new URLSearchParams(params);
            if (e.target.value === 'alle') next.delete('flagg');
            else next.set('flagg', e.target.value);
            setParams(next, { replace: true });
            resetOpen();
          }}
        >
          <option value="alle">Alle regler</option>
          <option value="ansatte">Kun for Nav-ansatte</option>
          <option value="ustabil">Ustabil periode</option>
          <option value="ubrukt">Ikke i bruk</option>
          <option value="ugyldig">Uttrykket kan ikke tolkes</option>
        </Select>
      </HStack>

      {sections.length === 0 ? (
        <EmptyState
          title="Ingen regler traff filteret"
          description="Prøv et annet søkeord, eller velg «Alle regler» i flaggfilteret."
        />
      ) : (
        <VStack gap="3">
          <HStack justify="space-between" align="center" wrap gap="2">
            <BodyShort size="small" textColor="subtle" aria-live="polite">
              {sections.length} {sections.length === 1 ? 'seksjon' : 'seksjoner'}
              {filtered ? ' traff filteret' : ''}
            </BodyShort>
            <Button variant="tertiary" size="small" onClick={toggleAll}>
              {defaultOpen ? 'Lukk alle' : 'Åpne alle'}
            </Button>
          </HStack>
          {sections.map((section) => (
            <RuleSectionCard
              key={`${section.group?.id ?? 'ubrukt'}-${filtered}-${generation}`}
              section={section}
              defaultOpen={defaultOpen}
            />
          ))}
        </VStack>
      )}
    </VStack>
  );
}

function sectionSummary(entries: RuleEntry[]): string {
  const invalid = entries.filter((e) => validateRule(e.rule.rule) !== null).length;
  const unstable = entries.filter((e) => e.rule.unstableOpeningHours).length;
  const parts = [`${entries.length} ${entries.length === 1 ? 'regel' : 'regler'}`];
  if (invalid > 0) parts.push(`${invalid} ugyldig${invalid === 1 ? '' : 'e'}`);
  if (unstable > 0) parts.push(`${unstable} ustabil${unstable === 1 ? '' : 'e'}`);
  return parts.join(' · ');
}

function RuleSectionCard({ section, defaultOpen }: { section: RuleSection; defaultOpen: boolean }) {
  const { group, entries } = section;
  const title = group?.name ?? 'Ikke i bruk';

  return (
    <ExpansionCard size="small" aria-label={title} defaultOpen={defaultOpen}>
      <ExpansionCard.Header>
        <ExpansionCard.Title size="small">{title}</ExpansionCard.Title>
        <ExpansionCard.Description>
          {group
            ? `${sectionSummary(entries)} · i prioritert rekkefølge`
            : `${sectionSummary(entries)} · ingen gruppe bruker disse reglene`}
        </ExpansionCard.Description>
      </ExpansionCard.Header>
      <ExpansionCard.Content>
        <VStack gap="3">
          {group && (
            <AppLink to={`/admin/grupper/${group.id}`}>Gå til gruppen {group.name}</AppLink>
          )}
          <Table size="small" className="oh-rules">
            <Table.Header>
              <Table.Row>
                {group && (
                  <Table.HeaderCell scope="col" className="oh-rules__pos">
                    Prioritet
                  </Table.HeaderCell>
                )}
                <Table.HeaderCell scope="col">Regel</Table.HeaderCell>
                <Table.HeaderCell scope="col">Gjelder</Table.HeaderCell>
                <Table.HeaderCell scope="col">Flagg</Table.HeaderCell>
                <Table.HeaderCell scope="col">Sist endret</Table.HeaderCell>
                <Table.HeaderCell scope="col">
                  <span className="oh-sr-only">Handlinger</span>
                </Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {entries.map((entry) => (
                <RuleRow key={entry.rule.id} entry={entry} showPosition={group !== null} />
              ))}
            </Table.Body>
          </Table>
        </VStack>
      </ExpansionCard.Content>
    </ExpansionCard>
  );
}

function RuleRow({ entry, showPosition }: { entry: RuleEntry; showPosition: boolean }) {
  const { rule, position, otherGroups } = entry;
  const error = validateRule(rule.rule);

  return (
    <Table.Row>
      {showPosition && <Table.DataCell className="oh-rules__pos">{position}</Table.DataCell>}
      <Table.DataCell>
        <AppLink to={`/admin/regler/${rule.id}`}>{rule.name}</AppLink>
        {otherGroups.length > 0 && (
          <Detail textColor="subtle">
            Også i {otherGroups.map((g) => g.name).join(', ')}
          </Detail>
        )}
      </Table.DataCell>
      <Table.DataCell>
        <span className="oh-rules__sentence">{error ? error.message : formatRule(rule.rule)}</span>
        <code className="oh-rules__expr">{rule.rule}</code>
      </Table.DataCell>
      <Table.DataCell>
        <RuleFlags rule={rule} invalid={error !== null} />
      </Table.DataCell>
      <Table.DataCell>
        <span className="oh-rules__changed">{formatTimestamp(rule.updatedAt ?? rule.createdAt)}</span>
      </Table.DataCell>
      <Table.DataCell>
        <HStack gap="3" wrap={false}>
          <AppLink to={`/admin/regler/${rule.id}`}>Rediger</AppLink>
          <AppLink to={`/admin/regler/${rule.id}?slett=1`}>Slett</AppLink>
        </HStack>
      </Table.DataCell>
    </Table.Row>
  );
}

function RuleFlags({ rule, invalid }: { rule: Rule; invalid: boolean }) {
  return (
    <HStack gap="1" wrap>
      {/* Rød dag settes aldri av skrive-endepunktene, men eldre rader kan ha
          flagget satt i databasen. Vi viser det når det finnes. */}
      {rule.redDay && (
        <Tag size="small" variant="alt1">
          Rød dag
        </Tag>
      )}
      {rule.onlyShowForNavEmployees && (
        <Tag size="small" variant="alt3">
          Kun for Nav-ansatte
        </Tag>
      )}
      {rule.unstableOpeningHours && (
        <Tag size="small" variant="warning">
          Ustabil
        </Tag>
      )}
      {invalid && (
        <Tag size="small" variant="error">
          Ugyldig uttrykk
        </Tag>
      )}
    </HStack>
  );
}
