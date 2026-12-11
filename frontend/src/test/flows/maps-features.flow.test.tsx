/** Google-Maps-style features: suggestions while typing, "nearest …" chips, route options, shared links, arrival side. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { renderApp } from '../render';

beforeEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

async function setPositionD032() {
  fireEvent.change(await screen.findByLabelText('Filter rooms'), { target: { value: 'D032' } });
  fireEvent.click(await screen.findByRole('button', { name: /D032/ }));
}

describe('suggestions while typing', () => {
  it('typing "d23" lists D230 and D232; choosing one opens its page', async () => {
    renderApp('/');
    const box = screen.getByRole('searchbox', { name: 'Search for a room, person or place' });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'd23' } });
    const list = await screen.findByRole('listbox', { name: 'Suggestions' });
    const d232 = within(list).getByRole('option', { name: /D232/ });
    expect(within(list).getByRole('option', { name: /D230/ })).toBeInTheDocument();
    fireEvent.click(d232);
    expect(await screen.findByRole('heading', { level: 1, name: /D232/ })).toBeInTheDocument();
  });

  it('arrow keys move through the list and Enter opens the choice', async () => {
    renderApp('/');
    const box = screen.getByRole('searchbox', { name: 'Search for a room, person or place' });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'd 232' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByRole('heading', { level: 1, name: /D232/ })).toBeInTheDocument();
  });
});

describe('nearest … chips', () => {
  it('without a position, "Nearest Restroom" asks where you are, then routes to a restroom', async () => {
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'Nearest Restroom' }));
    expect(await screen.findByRole('heading', { name: 'Where are you?' })).toBeInTheDocument();
    await setPositionD032();
    expect(await screen.findByText('Route preview', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/D0-1[01]/); // a ground-floor restroom
  });
});

describe('route options and sharing', () => {
  it('shows "Fastest" and "Step-free" with minutes and metres, and a Share button', async () => {
    renderApp('/?to=D232');
    expect(await screen.findByRole('heading', { name: 'Where are you?' })).toBeInTheDocument();
    await setPositionD032();
    const options = await screen.findByRole('group', { name: 'Route options' }, { timeout: 3000 });
    expect(within(options).getByRole('button', { name: /Fastest/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await within(options).findByRole('button', { name: /Step-free.*\d+ min/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Share route/ })).toBeInTheDocument();
  });

  it('a shared link with ?to=&at= opens the route straight away', async () => {
    renderApp('/?to=D232&at=D-0-D032');
    expect(await screen.findByText('Route preview', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/D232/);
  });
});
