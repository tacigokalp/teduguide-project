/** C-08 wiring: WiFi fails -> QR takes over, and one scanned sticker is one fix. */
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ManualProvider, QrAnchorProvider, WifiProvider } from '../services/positioning';
import { PositionManager } from '../services/positioning/PositionManager';
import { NavigationProvider, useNavigation } from './NavigationProvider';
import { SettingsProvider } from './settings';

afterEach(() => vi.restoreAllMocks());

describe('NavigationProvider positioning', () => {
  it('delivers a QR scan once after the WiFi provider has failed', async () => {
    localStorage.setItem('tg.settings', JSON.stringify({ consent: 'granted' }));
    vi.spyOn(WifiProvider, 'available').mockReturnValue(true);
    const wifi = vi.spyOn(WifiProvider.prototype, 'start').mockImplementation(function (this: WifiProvider) {
      (this as unknown as { onFallback: () => void }).onFallback();
    });
    const accept = vi.spyOn(PositionManager.prototype, 'accept');
    let nav!: ReturnType<typeof useNavigation>;
    function Probe() {
      nav = useNavigation();
      return null;
    }
    render(
      <SettingsProvider>
        <NavigationProvider>
          <Probe />
        </NavigationProvider>
      </SettingsProvider>,
    );
    expect(wifi).toHaveBeenCalled();

    await act(() => nav.scanQr('tg:v1:D:0:D032'));

    expect(accept).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(nav.positionSource).toBe('qr'));
  });

  it('starts on manual where there is no WiFi scanning (the website)', () => {
    localStorage.setItem('tg.settings', JSON.stringify({ consent: 'granted' }));
    vi.spyOn(WifiProvider, 'available').mockReturnValue(false);
    const qr = vi.spyOn(QrAnchorProvider.prototype, 'start');
    const manual = vi.spyOn(ManualProvider.prototype, 'start');
    render(
      <SettingsProvider>
        <NavigationProvider>
          <div />
        </NavigationProvider>
      </SettingsProvider>,
    );
    expect(manual).toHaveBeenCalled();
    expect(qr).not.toHaveBeenCalled();
  });
});
