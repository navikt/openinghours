import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * BrowserRouter beholder rulleposisjonen ved navigasjon. Et klikk nederst i
 * månedskalenderen ville da landet under innholdet på den kortere dagsiden.
 * Tilbake/fram (POP) overlates til nettleserens egen gjenoppretting, og
 * endringer i bare søkeparametre (f.eks. ?maned=) flytter ikke visningen.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}
