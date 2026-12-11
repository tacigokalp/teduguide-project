import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { AppProviders, AppRoutes } from '../App';
import '../i18n';
import type { Settings } from '../state/settings';

/** Render the whole app at a URL, with consent already given unless said otherwise. */
export function renderApp(url = '/', settings: Partial<Settings> = { consent: 'granted' }) {
  return render(
    <MemoryRouter initialEntries={[url]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppProviders settings={settings}>
        <AppRoutes />
      </AppProviders>
    </MemoryRouter>,
  );
}

export function renderWithProviders(ui: ReactElement, url = '/', settings: Partial<Settings> = { consent: 'granted' }) {
  return render(
    <MemoryRouter initialEntries={[url]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppProviders settings={settings}>{ui}</AppProviders>
    </MemoryRouter>,
  );
}
