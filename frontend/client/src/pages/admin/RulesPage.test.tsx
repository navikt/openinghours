import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RulesPage } from './RulesPage';

function rule(id: string, name: string, expr: string) {
  return {
    id,
    name,
    rule: expr,
    header: null,
    text: null,
    onlyShowForNavEmployees: false,
    unstableOpeningHours: false,
    redDay: false,
    createdAt: '2026-12-01T10:00:00',
    updatedAt: null,
  };
}

const RULES = [
  rule('r1', 'Hverdager', '??.??.???? ? 1-5 06:00-21:00'),
  rule('r2', 'Julaften', '24.12.2026 ? ? 00:00-00:00'),
  rule('r3', 'Gammel regel', '01.01.2020 ? ? 00:00-00:00'),
];
const GROUPS = [
  { id: 'g1', name: 'Infotrygd', ruleGroupIds: ['r2', 'r1'] },
  { id: 'g2', name: 'Arena', ruleGroupIds: ['r1'] },
  { id: 'g3', name: 'Pensjon', ruleGroupIds: ['r1'] },
];

function renderPage(rules: unknown[] = RULES, groups: unknown[] = GROUPS) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.endsWith('/rule') ? rules : url.endsWith('/group') ? groups : {};
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RulesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('RulesPage', () => {
  it('deler reglene inn i lukkede seksjoner per gruppe, med ubrukte til slutt', async () => {
    renderPage();
    const toggles = await screen.findAllByRole('button', { expanded: false });
    expect(toggles).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'Ikke i bruk' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('holder seksjonene lukket uten filter, også når det bare er én', async () => {
    renderPage([RULES[0]], [GROUPS[0]]);
    expect(await screen.findByRole('heading', { name: 'Infotrygd' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Åpne alle' })).toBeInTheDocument();
  });

  it('viser reglene i gruppens prioriterte rekkefølge når seksjonen åpnes', async () => {
    renderPage();
    const card = (await screen.findByText('Infotrygd')).closest('.navds-expansioncard')!;
    await userEvent.click(within(card as HTMLElement).getAllByRole('button')[0]);

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['1', '2']);
    expect(rows[0]).toHaveTextContent('Julaften');
    expect(rows[1]).toHaveTextContent('Hverdager');
    expect(rows[1]).toHaveTextContent('Også i Arena, Pensjon');
  });

  it('åpner seksjonene som treffer et søk', async () => {
    renderPage();
    await userEvent.type(await screen.findByLabelText('Søk i navn og uttrykk'), 'julaften');
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getByText('1 seksjon traff filteret')).toBeInTheDocument();
  });

  it('åpner treffene igjen når filteret endres etter «Lukk alle»', async () => {
    renderPage();
    const search = await screen.findByLabelText('Søk i navn og uttrykk');
    await userEvent.type(search, 'hverdag');
    expect(screen.getAllByRole('table')).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: 'Lukk alle' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    await userEvent.type(search, 'er');
    expect(screen.getAllByRole('table')).toHaveLength(3);
  });

  it('kan åpne og lukke alle seksjonene', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Åpne alle' }));
    expect(screen.getAllByRole('table')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Lukk alle' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
