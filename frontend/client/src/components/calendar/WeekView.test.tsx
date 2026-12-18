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
        showMatchedRule={false}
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

  it('viser regelkolonnen bare når den er aktivert for administratorer', () => {
    const monday = '2026-12-21';
    const matchedRule = { name: 'Normal åpningstid', rule: '??.??.???? ? 1-5 06:00-21:00' };
    const props = {
      monday,
      days: new Map([[monday, day(monday, { matchedRule })]]),
      today: '2026-12-11',
      nowIsOpen: false,
      selected: null,
      onSelect: () => {},
    };
    const { rerender } = render(<WeekView {...props} showMatchedRule={false} />);

    expect(screen.queryByText('Regel som traff')).not.toBeInTheDocument();
    expect(screen.queryByText(matchedRule.name)).not.toBeInTheDocument();
    expect(screen.getByText('Åpen 06:00–21:00')).toBeInTheDocument();

    rerender(<WeekView {...props} showMatchedRule />);

    expect(screen.getByText('Regel som traff')).toBeInTheDocument();
    expect(screen.getByText(matchedRule.name)).toBeInTheDocument();
  });
});
