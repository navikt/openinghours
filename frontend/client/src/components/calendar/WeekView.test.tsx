import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { QueryResponse } from '../../api/types';
import { WeekView } from './WeekView';

function day(date: string, overrides: Partial<QueryResponse> = {}): QueryResponse {
  return {
    resourceId: 's1',
    date,
    isOpen: true,
    openingTime: '06:00',
    closingTime: '21:00',
    displayHeader: null,
    displayText: null,
    onlyShowForNavEmployees: false,
    unstableOpeningHours: false,
    redDay: false,
    ...overrides,
  };
}

describe('WeekView', () => {
  it('markerer røde dager, men viser åpningstiden fra reglene', () => {
    const days = new Map([
      ['2026-12-24', day('2026-12-24')],
      ['2026-12-25', day('2026-12-25', { redDay: true })],
      ['2026-12-26', day('2026-12-26', { redDay: true, openingTime: '00:00', closingTime: '00:00' })],
    ]);

    const { container } = render(
      <WeekView
        monday="2026-12-21"
        days={days}
        today="2026-12-11"
        nowIsOpen={false}
        selected={null}
        loggedIn={false}
        onSelect={() => {}}
      />,
    );

    const row = (date: string) => container.querySelector(`[data-date="${date}"]`)!;

    expect(row('2026-12-24')).not.toHaveClass('oh-week__row--redDay');
    expect(row('2026-12-25')).toHaveClass('oh-week__row--redDay');
    expect(row('2026-12-26')).toHaveClass('oh-week__row--redDay');

    expect(row('2026-12-25')).toHaveTextContent('Åpen 06:00–21:00');
    expect(row('2026-12-26')).toHaveTextContent('Stengt');
    expect(screen.getByText('Rød dag · Første juledag')).toHaveClass('oh-week__holiday');
  });
});
