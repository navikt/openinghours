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

  const weekProps = {
    monday: '2026-12-14',
    today: '2026-12-11',
    nowIsOpen: false,
    selected: null,
    showMatchedRule: false,
    onSelect: () => {},
  };

  const axisLabels = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('.oh-axis__label')].map((el) => ({
      text: el.textContent,
      left: el.style.left,
    }));

  const segment = (container: HTMLElement, date: string) =>
    container.querySelector<HTMLElement>(`[data-date="${date}"] .oh-bar__segment`)!;

  it('utvider tidsaksen så en dag 06:00–21:00 ikke klippes ved 07:00–17:00', () => {
    const days = new Map([['2026-12-14', day('2026-12-14')]]);

    const { container } = render(<WeekView {...weekProps} days={days} />);

    const labels = axisLabels(container);
    expect(labels[0]).toEqual({ text: '06:00', left: '0%' });
    expect(labels.map((l) => l.text)).toEqual([
      '06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00',
    ]);

    const bar = segment(container, '2026-12-14');
    expect(bar).toHaveStyle({ left: '0%', width: '100%' });
    expect(bar).toHaveTextContent('06:00–21:00');
  });

  it('gir alle rader aksen 00:00–24:00 med tre timers mellomrom når én dag er døgnåpen', () => {
    const days = new Map([
      ['2026-12-14', day('2026-12-14')],
      ['2026-12-15', day('2026-12-15', { openingTime: '00:00', closingTime: '23:59' })],
    ]);

    const { container } = render(<WeekView {...weekProps} days={days} />);

    expect(axisLabels(container)).toEqual([
      { text: '00:00', left: '0%' },
      { text: '03:00', left: '12.5%' },
      { text: '06:00', left: '25%' },
      { text: '09:00', left: '37.5%' },
      { text: '12:00', left: '50%' },
      { text: '15:00', left: '62.5%' },
      { text: '18:00', left: '75%' },
      { text: '21:00', left: '87.5%' },
      { text: '24:00', left: '100%' },
    ]);

    expect(segment(container, '2026-12-15')).toHaveStyle({ left: '0%', width: '100%' });
    expect(segment(container, '2026-12-15')).toHaveTextContent('Døgnåpen');
    expect(segment(container, '2026-12-14')).toHaveStyle({ left: '25%', width: '62.5%' });
    expect(segment(container, '2026-12-14')).toHaveTextContent('06:00–21:00');
  });
});
