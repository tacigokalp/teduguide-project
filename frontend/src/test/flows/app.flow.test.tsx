/**
 *   E2E-ADM-001  rename a room in the admin screen -> new name visible in Search at once
 *   E2E-OFF-001  offline: banner appears, the last route can still be shown
 *   Consent gate (KVKK) and "manual position only"
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { API_BASE, adminSession, api } from '../../api/client';
import { server } from '../../mocks/server';
import { loadLastRoute, saveLastRoute } from '../../services/offline';
import { renderApp } from '../render';

describe('E2E-ADM-001 admin rename', () => {
  it('renames D232 and Search shows the new name immediately', async () => {
    api.admin.logout();
    renderApp('/admin');
    // not logged in -> login screen
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'admin123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument();
    expect(adminSession.isLoggedIn).toBe(true);
    // the token must NOT be in browser storage (scripts could steal it)
    const stored = Object.keys(localStorage).map((k) => localStorage.getItem(k)).join(' ');
    expect(stored).not.toMatch(/mock-access|mock-refresh/);

    fireEvent.change(await screen.findByLabelText('Filter'), { target: { value: 'D232' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit D232' }));
    const name = screen.getByLabelText('Name (English)');
    fireEvent.change(name, { target: { value: 'Robotics Lab D232' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    await waitFor(() => expect(screen.queryByLabelText('Name (English)')).not.toBeInTheDocument());

    const res = await api.query({ text: 'D232', lang: 'auto', accessible: false, position: null, rssi: null });
    expect(res.results[0].name).toBe('Robotics Lab D232');
    const audit = await api.admin.audit();
    expect(audit[0]).toMatchObject({ action: 'update', table: 'locations', adminId: 'admin' });
  });

  it('wrong password is refused', async () => {
    api.admin.logout();
    renderApp('/admin/login');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.');
  });
});

describe('E2E-OFF-001 offline', () => {
  it('shows the offline banner when the network goes away', async () => {
    renderApp('/');
    expect(screen.queryByText(/Offline/)).not.toBeInTheDocument();
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent(/Offline/);
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    act(() => void window.dispatchEvent(new Event('online')));
  });

  it('when /route cannot be reached, the last saved route is shown', async () => {
    // 1. a route was saved earlier (this happens automatically after every route)
    const [d232] = await api.search('D232');
    const [d032] = await api.search('D032');
    const route = await api.route({ from: { locationId: d032.locationId }, to: { locationId: d232.locationId }, accessible: false });
    await saveLastRoute(route, d232);
    expect((await loadLastRoute())?.destination.code).toBe('D232');

    // 2. now the network is gone
    server.use(http.post(`${API_BASE}/route`, () => HttpResponse.error()));
    renderApp('/?at=D-0-D032');
    await screen.findByText('Your position: floor G');
    renderApp('/search?q=D232');
    const lists = await screen.findAllByRole('region', { name: /1 place/ });
    fireEvent.click(within(lists.at(-1)!).getByRole('button', { name: 'Navigate to D232' }));
    // no position in this second app instance -> pick one
    fireEvent.change(await screen.findByLabelText('Filter rooms'), { target: { value: 'D032' } });
    fireEvent.click(await screen.findByRole('button', { name: /D032/ }));
    expect(await screen.findByText('No connection to the server.', {}, { timeout: 4000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show my last route' }));
    expect(await screen.findByText('Route preview')).toBeInTheDocument();
  }, 15000);
});

describe('Consent (KVKK)', () => {
  it('is asked before anything else', async () => {
    renderApp('/search?q=D232', { consent: 'unknown' });
    expect(screen.getByRole('heading', { name: 'Before you start' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Manual position only' }));
    expect(await screen.findByRole('heading', { name: 'Where do you want to go?' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('tg.settings')!).consent).toBe('manual');
  });

  it('"manual position only" hides the camera / QR option', async () => {
    renderApp('/position', { consent: 'manual' });
    expect(await screen.findByRole('tab', { name: 'Room list' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'QR code' })).not.toBeInTheDocument();
  });
});
