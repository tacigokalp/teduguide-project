/** UT-UI-003: Search screen reads its results from the mock API. */
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../../test/render';

describe('SearchScreen with the mock API', () => {
  it('shows the room for a room code (fast path)', async () => {
    renderApp('/search?q=where%20is%20d%20232');
    const list = await screen.findByRole('region', { name: /1 place/ });
    expect(within(list).getByText('D232')).toBeInTheDocument();
    expect(within(list).getByText('Class Number D232')).toBeInTheDocument();
    expect(screen.getByText(/Understood by room code/)).toBeInTheDocument();
  });

  it('finds a person without Turkish letters ("capin" -> Çapın) with office hours and navigate action', async () => {
    renderApp('/search?q=capin');
    const people = await screen.findByRole('region', { name: 'People' });
    expect(within(people).getByText(/Tolga Kurtuluş Çapın/)).toBeInTheDocument();
    expect(within(people).getByText('D207')).toBeInTheDocument();
    expect(within(people).getByText(/Mon 10:00/)).toBeInTheDocument();
    expect(within(people).getByRole('button', { name: 'Navigate to the office' })).toBeInTheDocument();
  });

  it('shows popular places when opened with no query yet', async () => {
    renderApp('/search');
    expect(await screen.findByRole('region', { name: 'Popular places' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Classroom D232' })).toBeInTheDocument();
  });

  it('does not match "ar" inside "library" (prototype bug 11)', async () => {
    renderApp('/search?q=library');
    await screen.findByRole('region', { name: /places?/ });
    expect(screen.queryByText(/Yağmur Ar/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Ayşe Ilıcak Library').length).toBeGreaterThan(0);
  });

  it('says so when nothing is found', async () => {
    renderApp('/search?q=swimming%20pool%20xyz');
    expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
  });
});
