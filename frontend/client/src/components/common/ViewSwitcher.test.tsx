import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ViewSwitcher } from './ViewSwitcher';

describe('ViewSwitcher', () => {
  it('markerer gjeldende visning og lenker til den andre', () => {
    render(
      <MemoryRouter>
        <ViewSwitcher current="tjeneste" />
      </MemoryRouter>,
    );

    const perDag = screen.getByRole('link', { name: 'Per dag' });
    const perTjeneste = screen.getByRole('link', { name: 'Per tjeneste' });
    expect(perDag).toHaveAttribute('href', '/');
    expect(perDag).not.toHaveAttribute('aria-current');
    expect(perTjeneste).toHaveAttribute('href', '/tjenester');
    expect(perTjeneste).toHaveAttribute('aria-current', 'page');
  });
});
