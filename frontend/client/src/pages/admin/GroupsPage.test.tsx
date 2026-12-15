import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GroupsPage } from './GroupsPage';

const GROUPS = [
  { id: 'g1', name: 'Basic Mainframe group', ruleGroupIds: ['r1', 'r2', 'r3', 'g2'] },
  { id: 'g2', name: 'Fixed helligdager', ruleGroupIds: ['r1', 'g4'] },
  { id: 'g3', name: 'Tom gruppe', ruleGroupIds: [] },
  { id: 'g4', name: 'Bevegelige helligdager', ruleGroupIds: ['r2', 'g2'] },
  { id: 'g5', name: 'Ubrukt forelder', ruleGroupIds: ['r1', 'g6'] },
  { id: 'g6', name: 'Ubrukt undergruppe', ruleGroupIds: ['r3'] },
];
const RULES = ['r1', 'r2', 'r3'].map((id, i) => ({
  id,
  name: `Regel ${i + 1}`,
  rule: '??.??.???? ? 1-5 08:00-15:30',
  header: null,
  text: null,
  onlyShowForNavEmployees: false,
}));

function mockApi(serviceIds = ['s1'], services = [{ id: 's1', name: 'Dagpenger' }]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/g1/associations')) {
        return json({ services: serviceIds.map((id) => ({ id })) });
      }
      if (url.includes('/associations')) return json({ services: [] });
      if (url.includes('/group')) return json(GROUPS);
      if (url.includes('/rule')) return json(RULES);
      if (url.includes('/service')) return json(services);
      return json({});
    }),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GroupsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('GroupsPage', () => {
  it('viser hver gruppe som en rad med innhold, status og bruk', async () => {
    mockApi();
    renderPage();

    const link = await screen.findByRole('link', { name: 'Basic Mainframe group' });
    expect(link).toHaveAttribute('href', '/admin/grupper/g1');
    const card = within(link.closest('article')!);
    expect(await card.findByText('I bruk')).toBeInTheDocument();
    expect(card.getByText('3 regler')).toBeInTheDocument();
    expect(card.getByText('1 undergruppe')).toBeInTheDocument();
    expect(card.getByText('Brukt av Dagpenger')).toBeInTheDocument();

    const empty = within(screen.getByRole('link', { name: 'Tom gruppe' }).closest('article')!);
    expect(empty.getByText('Tom')).toBeInTheDocument();
  });

  it('regner undergrupper som i bruk når en gruppe over dem er koblet til en tjeneste', async () => {
    mockApi();
    renderPage();

    for (const name of ['Fixed helligdager', 'Bevegelige helligdager']) {
      const card = within((await screen.findByRole('link', { name })).closest('article')!);
      expect(await card.findByText('I bruk')).toBeInTheDocument();
      expect(card.getByText('Brukt av Dagpenger via Basic Mainframe group')).toBeInTheDocument();
    }
  });

  it('deler gruppene inn etter om de er koblet til en tjeneste eller ligger i en annen gruppe', async () => {
    mockApi();
    renderPage();

    const section = async (name: string) =>
      within(await screen.findByRole('region', { name }));
    const linked = await section('Koblet til tjenester (1)');
    expect(linked.getByRole('link', { name: 'Basic Mainframe group' })).toBeInTheDocument();

    const nested = await section('Delgrupper (3)');
    for (const name of ['Fixed helligdager', 'Bevegelige helligdager', 'Ubrukt undergruppe']) {
      expect(nested.getByRole('link', { name })).toBeInTheDocument();
    }
    const fixed = within(nested.getByRole('link', { name: 'Fixed helligdager' }).closest('article')!);
    expect(fixed.getByText('Inngår i Basic Mainframe group, Bevegelige helligdager')).toBeInTheDocument();

    const loose = await section('Ikke koblet (2)');
    expect(loose.getByRole('link', { name: 'Tom gruppe' })).toBeInTheDocument();
    expect(loose.getByRole('link', { name: 'Ubrukt forelder' })).toBeInTheDocument();
  });

  it('viser undergrupper og regler som et tre i prioritert rekkefølge', async () => {
    mockApi();
    renderPage();
    const user = userEvent.setup();

    const row = within(
      (await screen.findByRole('link', { name: 'Basic Mainframe group' })).closest('article')!,
    );
    const toggle = await row.findByRole('button', { name: 'Vis innhold' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(row.getByRole('button', { name: 'Skjul innhold' })).toHaveAttribute('aria-expanded', 'true');

    const tree = within(row.getByRole('list', { name: /Innholdet i Basic Mainframe group/ }));
    expect(tree.getByText('Regel 1')).toBeInTheDocument();
    expect(tree.getByText('4')).toBeInTheDocument();
    expect(tree.getByRole('link', { name: 'Fixed helligdager' })).toHaveAttribute(
      'href',
      '/admin/grupper/g2',
    );
    expect(tree.getByText(/også i 1 annen gruppe/)).toBeInTheDocument();
    expect(tree.queryByText('4.1')).not.toBeInTheDocument();

    await user.click(tree.getByRole('button', { name: 'Vis innholdet i Fixed helligdager' }));
    expect(tree.getByText('4.1')).toBeInTheDocument();
    expect(tree.getByRole('link', { name: 'Bevegelige helligdager' })).toBeInTheDocument();
  });

  it('filtrerer på status', async () => {
    mockApi();
    renderPage();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Ikke i bruk (2)' }));
    expect(screen.getByRole('link', { name: 'Ubrukt forelder' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ubrukt undergruppe' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Fixed helligdager' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Basic Mainframe group' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tom gruppe' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'I bruk (3)' }));
    expect(screen.getByRole('link', { name: 'Bevegelige helligdager' })).toBeInTheDocument();
  });

  it.each([
    { services: [], label: 'Ukjent tjeneste' },
    {
      services: ['s1', 's2', 's3', 's4'].map((id) => ({ id, name: 'Samme navn' })),
      label: 'Samme navn',
    },
  ])('preserves distinct service IDs displayed as $label', async ({ services, label }) => {
    mockApi(['s1', 's2', 's3', 's4', 's1'], services);
    renderPage();

    const usage = `Brukt av ${label}, ${label}, ${label} og 1 til`;
    const direct = within(
      (await screen.findByRole('link', { name: 'Basic Mainframe group' })).closest('article')!,
    );
    expect(await direct.findByText(usage)).toBeInTheDocument();

    for (const name of ['Fixed helligdager', 'Bevegelige helligdager']) {
      const inherited = within(screen.getByRole('link', { name }).closest('article')!);
      expect(await inherited.findByText(`${usage} via Basic Mainframe group`)).toBeInTheDocument();
    }
  });
});
