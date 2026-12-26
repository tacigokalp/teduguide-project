/**
 * The same flows as the mock tests, but against Area A's REAL backend (S-07, S-10, S-12).
 * Skipped unless the live endpoints are switched on, so CI (mock only) is not affected.
 *
 * Run (backend on port 8000 with the D-block seed):
 *   VITE_API_URL=http://127.0.0.1:8000/api/v1 VITE_LIVE_ENDPOINTS=health,search,query,route \
 *     npx vitest run src/test/live
 *
 *   E2E-NAV-001  search -> choose a result -> its page           (live /query + /locations)
 *   E2E-NAV-002  search -> route preview -> start -> arrived    (live /route)
 *   E2E-NLP-001  typed Turkish and English questions            (live /query)
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LIVE } from '../../api/live';
import { renderApp } from '../render';

const live = LIVE.has('query') && LIVE.has('route');

describe.skipIf(!live)('against the real backend', () => {
  it('E2E-NAV-001 search -> choose a result -> its page', async () => {
    renderApp('/search?q=D207');
    const list = await screen.findByRole('region', { name: /place/ }, { timeout: 8000 });
    fireEvent.click(within(list).getAllByRole('link').find((a) => /D207/.test(a.textContent ?? ''))!);
    expect((await screen.findAllByRole('heading', { name: /D207/ }, { timeout: 8000 })).length).toBeGreaterThan(0);
  }, 20_000);

  it('E2E-NAV-002 search -> route preview -> start -> arrived, with the route from POST /route', async () => {
    renderApp('/search?q=D232');
    const list = await screen.findByRole('region', { name: /place/ }, { timeout: 8000 });
    fireEvent.click(within(list).getByRole('button', { name: 'Navigate to D232' }));
    expect(await screen.findByRole('heading', { name: 'Where are you?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter rooms'), { target: { value: 'D032' } });
    fireEvent.click(await screen.findByRole('button', { name: /D032/ }));

    expect(await screen.findByText('Route preview', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText(/floors G → 1 → 2/)).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('path.tg-route').length > 0).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    for (let i = 0; i < 40 && !screen.queryByRole('heading', { name: 'You have arrived' }); i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    }
    expect(await screen.findByRole('heading', { name: 'You have arrived' })).toBeInTheDocument();
  }, 20_000);

  it.each([
    ['d232 nerede', 'D232'],
    ['bro gimme d232', 'D232'],
    ['where is D207', 'D207'],
    ['kafeterya nerede', null],
  ])('E2E-NLP-001 "%s" is understood and answered', async (question, code) => {
    renderApp(`/search?q=${encodeURIComponent(question)}`);
    const list = await screen.findByRole('region', { name: /place/ }, { timeout: 8000 });
    if (code) expect(within(list).getAllByText(new RegExp(code)).length).toBeGreaterThan(0);
    // the backend's own answer sentence is shown (S-11)
    expect(document.body.textContent).toMatch(/floor|kat/i);
  });
});
