import type { OhGroup, Rule } from '../api/types';

export interface RuleEntry {
  rule: Rule;
  /** Plassen i gruppen, 1-basert. Undergrupper teller med, slik som på gruppesiden. */
  position: number;
  /** Andre grupper som også bruker regelen. */
  otherGroups: OhGroup[];
}

export interface RuleSection {
  /** `null` for seksjonen med regler som ingen gruppe bruker. */
  group: OhGroup | null;
  entries: RuleEntry[];
}

/**
 * Deler reglene opp etter gruppene som bruker dem.
 *
 * En regel kan ligge i flere grupper og vises da i hver av dem. Innenfor en
 * gruppe står reglene i gruppens rekkefølge, fordi rekkefølgen er prioriteten.
 * Regler som ingen gruppe bruker havner til slutt i en egen seksjon.
 */
export function groupRules(rules: Rule[], groups: OhGroup[]): RuleSection[] {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const usedBy = new Map<string, OhGroup[]>();
  for (const group of groups) {
    for (const id of group.ruleGroupIds ?? []) {
      if (byId.has(id)) usedBy.set(id, [...(usedBy.get(id) ?? []), group]);
    }
  }

  const sections: RuleSection[] = [...groups]
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'))
    .map((group) => ({
      group,
      entries: (group.ruleGroupIds ?? []).flatMap((id, index) => {
        const rule = byId.get(id);
        if (!rule) return [];
        const otherGroups = (usedBy.get(id) ?? []).filter((g) => g.id !== group.id);
        return [{ rule, position: index + 1, otherGroups }];
      }),
    }))
    .filter((section) => section.entries.length > 0);

  const unused = rules
    .filter((rule) => !usedBy.has(rule.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'))
    .map((rule) => ({ rule, position: 0, otherGroups: [] }));
  if (unused.length > 0) sections.push({ group: null, entries: unused });

  return sections;
}
