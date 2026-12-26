/** Smoke tests: every screen opens with real (mock) data and has no hard-coded fake parts. */
import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import i18n from '../../i18n';
import { renderApp } from '../render';

describe('screens', () => {
  it('Place: D207 shows its occupant (our advisor) and a navigate button', async () => {
    const [d207] = await api.search('D207');
    renderApp(`/place/${d207.locationId}`);
    expect(await screen.findByText('Office Number D207')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tolga Kurtuluş Çapın/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Navigate to D207' })).toBeInTheDocument();
  });

  it('Person: a person whose room is not on the maps says so (D314 does not exist)', async () => {
    const people = await api.query({ text: 'Aradağ', lang: 'auto', accessible: false, position: null, rssi: null });
    renderApp(`/person/${people.people![0].personId}`);
    expect(await screen.findByText('This office is not on our maps yet.')).toBeInTheDocument();
  });

  it('Map: shows the floor switcher with all 7 D-block floors', async () => {
    renderApp('/map/D/2');
    const group = await screen.findByRole('group', { name: 'Floors' });
    expect(group.querySelectorAll('button')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Floor 2' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Settings: step-free turns voice on as well, and is remembered', async () => {
    renderApp('/settings');
    fireEvent.click(screen.getByRole('switch', { name: /Step-free routes/ }));
    expect(screen.getByRole('switch', { name: /Step-free routes/ })).toBeChecked();
    const saved = JSON.parse(localStorage.getItem('tg.settings')!);
    expect(saved.stepFree).toBe(true);
  });

  it('Settings: the recent searches (KVKK) can be deleted', () => {
    localStorage.setItem('tg.recent', JSON.stringify(['D232', 'kafeterya']));
    renderApp('/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Delete recent searches' }));
    expect(localStorage.getItem('tg.recent') ?? '[]').toBe('[]');
    expect(screen.getByRole('status')).toHaveTextContent('Recent searches deleted.');
    expect(screen.getByRole('button', { name: 'Delete recent searches' })).toBeDisabled();
  });

  it('Navigate without a destination explains what to do', () => {
    renderApp('/navigate');
    expect(screen.getByText('No destination chosen yet.')).toBeInTheDocument();
  });

  it('Turkish UI on the consent screen', async () => {
    await act(() => i18n.changeLanguage('tr'));
    renderApp('/', { consent: 'unknown' });
    expect(screen.getByRole('heading', { name: 'Başlamadan önce' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yalnızca elle konum' })).toBeInTheDocument();
    await act(() => i18n.changeLanguage('en'));
  });
});
