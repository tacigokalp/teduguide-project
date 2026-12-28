/**
 * Flow tests against the mock API (component level; Playwright repeats the main flow in a real browser):
 *   E2E-NAV-002  search -> route preview -> start -> arrived
 *   E2E-NAV-003  simulated walk: steps advance and ARRIVED is reached without touching the screen
 *   E2E-POS-001  QR sticker link (?at=D-0-D032) moves the dot to the sticker
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import { useNavigation } from '../../state/NavigationProvider';
import { renderApp, renderWithProviders } from '../render';

describe('E2E-NAV-002 search -> route -> start -> arrived', () => {
  it('asks for the position first, then guides to D232 step by step', async () => {
    renderApp('/search?q=D232');
    const list = await screen.findByRole('region', { name: /1 place/ });
    fireEvent.click(within(list).getByRole('button', { name: 'Navigate to D232' }));

    // no position yet -> "Where are you?"
    expect(await screen.findByRole('heading', { name: 'Where are you?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter rooms'), { target: { value: 'D032' } });
    fireEvent.click(await screen.findByRole('button', { name: /D032/ }));

    // route preview with the route drawn on the map
    expect(await screen.findByText('Route preview', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(/floors G → 1 → 2/)).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelectorAll('path.tg-route').length > 0).toBe(true),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByText(/Step 1 of/)).toBeInTheDocument();
    for (let i = 0; i < 30 && !screen.queryByRole('heading', { name: 'You have arrived' }); i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    }
    expect(await screen.findByRole('heading', { name: 'You have arrived' })).toBeInTheDocument();
    expect(screen.getByText('D232')).toBeInTheDocument();
  });
});

function AutoWalk() {
  const nav = useNavigation();
  useEffect(() => {
    void (async () => {
      const pos = await api.position({ method: 'manual', manual: { locationId: 0 + (await api.search('D032'))[0].locationId }, qrPayload: null, rssi: null });
      nav.setManualPosition(pos.position);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (nav.position && !nav.destination) void api.search('D232').then(([d]) => nav.goTo(d));
    if (nav.state.status === 'ROUTE_READY') nav.start();
    if (nav.state.status === 'NAVIGATING' && nav.positionSource !== 'simulated') nav.simulateWalk({ intervalMs: 5 });
  }, [nav]);
  return (
    <p>
      status:{nav.state.status} step:{nav.state.stepIndex} floor:{nav.position?.floor ?? '-'}
    </p>
  );
}

describe('E2E-NAV-003 simulated walk along a route', () => {
  it('advances through the steps and reaches ARRIVED by itself', async () => {
    renderWithProviders(<AutoWalk />);
    const seenSteps = new Set<number>();
    await waitFor(
      () => {
        const m = screen.getByText(/status:/).textContent!.match(/status:(\w+) step:(\d+)/)!;
        seenSteps.add(Number(m[2]));
        expect(m[1]).toBe('ARRIVED');
      },
      { timeout: 15000, interval: 10 },
    );
    expect(seenSteps.size).toBeGreaterThan(3); // it really went step by step
    expect(screen.getByText(/floor:2/)).toBeInTheDocument();
  }, 20000);
});

describe('E2E-POS-001 QR sticker link', () => {
  it('?at=D-0-D032 sets the position on the ground floor', async () => {
    renderApp('/?at=D-0-D032');
    expect(await screen.findByText('Your position: floor G')).toBeInTheDocument();
  });

  it('a typed sticker code on the position screen works too', async () => {
    renderApp('/position');
    fireEvent.click(screen.getByRole('tab', { name: 'QR code' }));
    fireEvent.change(await screen.findByLabelText('Code printed on the sticker'), { target: { value: 'tg:v1:D:2:D232' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Use code' })));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Where are you?' })).not.toBeInTheDocument());
  });
});

describe('the start is the room the user picked (B-12)', () => {
  it('picking D026 from the room list shows D026 as the start, not the nearby cafeteria D0-13', async () => {
    renderApp('/search?q=D232');
    const list = await screen.findByRole('region', { name: /1 place/ });
    fireEvent.click(within(list).getByRole('button', { name: 'Navigate to D232' }));
    expect(await screen.findByRole('heading', { name: 'Where are you?' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter rooms'), { target: { value: 'D026' } });
    fireEvent.click(await screen.findByRole('button', { name: /D026/ }));

    expect(await screen.findByText('Route preview', {}, { timeout: 3000 })).toBeInTheDocument();
    const timeline = screen.getByRole('list', { name: 'Route overview' });
    expect(within(timeline).getByText('D026')).toBeInTheDocument();
    expect(within(timeline).queryByText('D0-13')).toBeNull();
    // the map names the start room in the preview, but not while walking (the dot moves away from it)
    expect(await screen.findByText('D026 → START')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(screen.queryByText('D026 → START')).toBeNull());
  });
});
