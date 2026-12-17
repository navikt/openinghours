import { Link } from 'react-router-dom';
import { CalendarIcon, TasklistIcon } from '@navikt/aksel-icons';
import './ViewSwitcher.css';

export type OpeningHoursView = 'dag' | 'tjeneste';

/**
 * Bytter mellom de to inngangene til åpningstidene: alle tjenester for én dag,
 * eller kalenderen til én tjeneste. Det er navigasjon mellom sider, ikke en
 * veksling av innhold på siden, og derfor lenker og ikke knapper.
 */
export function ViewSwitcher({ current }: { current: OpeningHoursView }) {
  return (
    <nav aria-label="Vis åpningstider" className="oh-viewswitch">
      <ul className="oh-viewswitch__list">
        <li>
          <Link
            to="/"
            className="oh-viewswitch__link"
            aria-current={current === 'dag' ? 'page' : undefined}
          >
            <CalendarIcon aria-hidden fontSize="1.25rem" />
            Per dag
          </Link>
        </li>
        <li>
          <Link
            to="/tjenester"
            className="oh-viewswitch__link"
            aria-current={current === 'tjeneste' ? 'page' : undefined}
          >
            <TasklistIcon aria-hidden fontSize="1.25rem" />
            Per tjeneste
          </Link>
        </li>
      </ul>
    </nav>
  );
}
