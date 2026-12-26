/** Map screen: the "On this floor" list (filter, links to the place page) and the 2D map in jsdom. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { renderApp } from '../../test/render';

describe('MapScreen', () => {
  beforeEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('lists the rooms of the floor and filters them by name', async () => {
    renderApp('/map/D/2');
    const list = await screen.findByRole('region', { name: /On floor 2/ });
    expect(within(list).getByRole('link', { name: /Class Number D232/ })).toHaveAttribute('href', expect.stringMatching(/^\/place\/\d+$/));
    fireEvent.change(within(list).getByPlaceholderText('Enter the name of the room'), { target: { value: 'restroom' } });
    const links = within(list).getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l.textContent).toMatch(/Restroom/);
  });

  it('hides technical rooms from the list', async () => {
    renderApp('/map/D/2');
    const list = await screen.findByRole('region', { name: /On floor 2/ });
    expect(within(list).queryByText(/Electrical Panel/)).not.toBeInTheDocument();
  });

  it('switches to the campus overview directory and returns to D Block', async () => {
    renderApp('/map');
    const campusBtn = await screen.findByRole('button', { name: 'Campus' });
    fireEvent.click(campusBtn);
    expect(await screen.findByRole('heading', { level: 1, name: 'TEDU Campus' })).toBeInTheDocument();
    expect(screen.getByText('Ayşe Ilıcak Library, Cafeteria, Arts & Sciences')).toBeInTheDocument();
    const directory = screen.getByRole('region', { name: /All buildings/ });
    fireEvent.click(within(directory).getByRole('button', { name: /B Block/i }));
    expect(screen.getByRole('button', { name: 'Open D Block indoor map' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open D Block indoor map' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'D Block map' })).toBeInTheDocument();
  });
});
