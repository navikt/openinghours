import { describe, expect, it } from 'vitest';
import type { OhGroup, Rule } from '../api/types';
import { groupRules } from './ruleSections';

function rule(id: string, name = id): Rule {
  return {
    id,
    name,
    rule: '??.??.???? ? 1-5 08:00-16:00',
    header: null,
    text: null,
    onlyShowForNavEmployees: false,
    unstableOpeningHours: false,
    redDay: false,
    createdAt: '2026-01-01T00:00:00',
    updatedAt: null,
  };
}

describe('groupRules', () => {
  const groups: OhGroup[] = [
    { id: 'g2', name: 'Østlandet', ruleGroupIds: ['r2', 'g1', 'r1'] },
    { id: 'g1', name: 'Arbeidsdager', ruleGroupIds: ['r1'] },
    { id: 'g3', name: 'Tom', ruleGroupIds: null },
  ];

  it('sorterer gruppene etter navn og holder gruppens rekkefølge på reglene', () => {
    const sections = groupRules([rule('r1'), rule('r2'), rule('r3')], groups);
    expect(sections.map((s) => s.group?.name ?? null)).toEqual(['Arbeidsdager', 'Østlandet', null]);
    expect(sections[1].entries.map((e) => [e.rule.id, e.position])).toEqual([
      ['r2', 1],
      ['r1', 3],
    ]);
  });

  it('nevner de andre gruppene som bruker samme regel', () => {
    const [arbeidsdager] = groupRules([rule('r1')], groups);
    expect(arbeidsdager.entries[0].otherGroups.map((g) => g.id)).toEqual(['g2']);
  });

  it('samler regler uten gruppe til slutt, og hopper over tomme grupper', () => {
    const sections = groupRules([rule('r3', 'B'), rule('r4', 'A')], groups);
    expect(sections).toHaveLength(1);
    expect(sections[0].group).toBeNull();
    expect(sections[0].entries.map((e) => e.rule.name)).toEqual(['A', 'B']);
  });
});
