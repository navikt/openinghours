import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { Rule } from '../../api/types';
import { RuleFormPage } from './RuleFormPage';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function ruleFrom(url: URL, id: string): Rule {
  const p = url.searchParams;
  return {
    id,
    name: p.get('name') ?? '',
    rule: p.get('rule') ?? '',
    header: p.get('header'),
    text: p.get('text'),
    onlyShowForNavEmployees: p.get('onlyShowForNavEmployees') === 'true',
    unstableOpeningHours: p.get('unstableOpeningHours') === 'true',
    redDay: false,
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: null,
  } as Rule;
}

function mockApi() {
  const rules = new Map<string, Rule>();
  const created: Rule[] = [];
  const updatedIds: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/me') return jsonResponse({ loggedIn: true, isAdmin: true });
    if (url.pathname === '/api/openinghours/rule' && method === 'PUT') {
      const rule = ruleFrom(url, `rule-${rules.size + 1}`);
      rules.set(rule.id, rule);
      created.push(rule);
      return jsonResponse(rule);
    }
    if (url.pathname.endsWith('/groups')) return jsonResponse([]);
    const id = url.pathname.split('/').pop() ?? '';
    const existing = rules.get(id);
    if (existing && method === 'PATCH') {
      updatedIds.push(id);
      const rule = ruleFrom(url, id);
      rules.set(id, rule);
      return jsonResponse(rule);
    }
    if (existing && method === 'GET') return jsonResponse(existing);
    if (url.pathname === '/api/openinghours/rule' && method === 'GET') return jsonResponse([]);
    return jsonResponse({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { created, updatedIds };
}

function LocationDisplay() {
  return <div data-testid="location">{useLocation().pathname}</div>;
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/regler/ny']}>
        <Routes>
          <Route path="/admin/regler/ny" element={<RuleFormPage />} />
          <Route path="/admin/regler/:ruleId" element={<RuleFormPage />} />
        </Routes>
        <LocationDisplay />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RuleFormPage', () => {
  it('creates a second rule instead of overwriting the one just saved', async () => {
    const api = mockApi();
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/Navn på regelen/), 'Palmesøndag 2027');
    await user.type(screen.getByLabelText(/Overskrift til brukeren/), 'Palmesøndag');
    await user.click(screen.getByRole('button', { name: 'Lagre regelen' }));

    expect(await screen.findByText(/Regelen er lagret/)).toBeInTheDocument();
    expect(api.created).toHaveLength(1);
    const first = api.created[0];
    expect(screen.getByTestId('location')).toHaveTextContent(`/admin/regler/${first.id}`);

    await user.click(screen.getByRole('button', { name: 'Kopier til ny regel' }));

    expect(await screen.findByRole('heading', { name: 'Ny regel' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/admin/regler/ny');
    expect(screen.getByLabelText(/Navn på regelen/)).toHaveValue('');
    expect(screen.getByLabelText(/Overskrift til brukeren/)).toHaveValue('Palmesøndag');

    await user.type(screen.getByLabelText(/Navn på regelen/), 'Skjærtorsdag 2027');
    await user.click(screen.getByRole('button', { name: 'Lagre regelen' }));

    expect(await screen.findByText(/Regelen er lagret/)).toBeInTheDocument();
    expect(api.created).toHaveLength(2);
    const second = api.created[1];
    expect(second.id).not.toBe(first.id);
    expect(second.name).toBe('Skjærtorsdag 2027');
    expect(second.header).toBe('Palmesøndag');
    expect(screen.getByTestId('location')).toHaveTextContent(`/admin/regler/${second.id}`);
    expect(api.updatedIds).toEqual([]);
  });
});
