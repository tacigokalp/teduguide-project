import { afterEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: false, platform: 'web', plugin: true }));
const scan = vi.hoisted(() => vi.fn());
const checkPermissions = vi.hoisted(() => vi.fn());
const requestPermissions = vi.hoisted(() => vi.fn());
const position = vi.hoisted(() => vi.fn());
const radioMap = vi.hoisted(() => vi.fn());

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    getPlatform: () => cap.platform,
    isPluginAvailable: () => cap.plugin,
  },
  registerPlugin: () => ({ scan, checkPermissions, requestPermissions, radioMap }),
}));
vi.mock('../../api/client', () => ({ api: { position } }));

import parity from './__fixtures__/gp-parity.json';
import { cleanReadings, ensureWifiPermission, isAndroidApp, wifiScanner } from './WifiScannerBridge';
import { MAX_MISSES, WifiProvider } from './index';

const android = () => Object.assign(cap, { native: true, platform: 'android', plugin: true });

afterEach(() => {
  Object.assign(cap, { native: false, platform: 'web', plugin: true });
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('WifiScannerBridge (B-15)', () => {
  it('is off on the website', () => {
    expect(isAndroidApp()).toBe(false);
    expect(wifiScanner()).toBeNull();
    expect(WifiProvider.available()).toBe(false);
  });

  it('is off on iOS (no WiFi scanning there)', () => {
    Object.assign(cap, { native: true, platform: 'ios' });
    expect(wifiScanner()).toBeNull();
  });

  it('is off in the APK until Area C adds the plugin', () => {
    android();
    cap.plugin = false;
    expect(isAndroidApp()).toBe(true);
    expect(wifiScanner()).toBeNull();
  });

  it('is on in the APK with the plugin', () => {
    android();
    expect(wifiScanner()).not.toBeNull();
    expect(WifiProvider.available()).toBe(true);
  });

  it('keeps only valid readings, drops SSIDs, lower-cases BSSIDs', () => {
    expect(
      cleanReadings([
        { bssid: 'AA:BB:CC:DD:EE:FF', rssi: -61.4, ssid: 'TEDU' },
        { bssid: 'not-a-mac', rssi: -50 },
        { bssid: '11:22:33:44:55:66', rssi: Number.NaN },
      ]),
    ).toEqual([{ bssid: 'aa:bb:cc:dd:ee:ff', rssi: -61 }]);
  });

  it('asks for location permission only when needed', async () => {
    checkPermissions.mockResolvedValueOnce({ location: 'granted' });
    expect(await ensureWifiPermission({ scan, checkPermissions, requestPermissions })).toBe(true);
    expect(requestPermissions).not.toHaveBeenCalled();

    checkPermissions.mockResolvedValueOnce({ location: 'prompt' });
    requestPermissions.mockResolvedValueOnce({ location: 'denied' });
    expect(await ensureWifiPermission({ scan, checkPermissions, requestPermissions })).toBe(false);
  });
});

describe('WifiProvider in the APK', () => {
  // a made-up map and scan of the parity test (PAR-POS-001): no real access points
  const known = parity.cases.find((c) => c.expected && !c.expected.fallbackRequired)!;
  const heard = { results: known.scan.map(([bssid, rssi]) => ({ bssid, rssi }) as { bssid: string; rssi: number }) };
  const strange = { results: [{ bssid: 'aa:bb:cc:dd:ee:02', rssi: -70 }] };
  const ready = () => {
    android();
    checkPermissions.mockResolvedValue({ location: 'granted' });
    radioMap.mockResolvedValue({ json: JSON.stringify(parity.map) });
  };

  it('computes the position on the phone and sends nothing to the server', async () => {
    ready();
    scan.mockResolvedValue(heard);
    const onFix = vi.fn();
    const p = new WifiProvider(vi.fn());
    p.start(onFix);
    await vi.waitFor(() => expect(onFix).toHaveBeenCalled());
    p.stop();
    const [fix] = onFix.mock.calls[0];
    expect(fix.method).toBe('wifi');
    expect(fix.position.floor).toBe(known.expected!.floor);
    expect(fix.position.x).toBeCloseTo(known.expected!.x, 2);
    expect(position).not.toHaveBeenCalled();
  });

  it('keeps scanning after the first position only while navigating', async () => {
    ready();
    scan.mockResolvedValue(heard);
    let navigating = false;
    const onFix = vi.fn();
    const p = new WifiProvider(vi.fn(), () => navigating, 10);
    p.start(onFix);
    await vi.waitFor(() => expect(onFix).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 60));
    expect(scan).toHaveBeenCalledTimes(1);
    navigating = true;
    await vi.waitFor(() => expect(scan.mock.calls.length).toBeGreaterThan(2));
    p.stop();
  });

  it('waits when Android gives no new scan', async () => {
    ready();
    scan.mockResolvedValue({ results: [] });
    const fallback = vi.fn();
    const p = new WifiProvider(fallback, () => true, 5);
    p.start(vi.fn());
    await vi.waitFor(() => expect(scan.mock.calls.length).toBeGreaterThan(MAX_MISSES + 1));
    p.stop();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('falls back after several scans it cannot place', async () => {
    ready();
    scan.mockResolvedValue(strange);
    const fallback = vi.fn();
    new WifiProvider(fallback, () => true, 5).start(vi.fn());
    await vi.waitFor(() => expect(fallback).toHaveBeenCalledTimes(1));
    expect(scan).toHaveBeenCalledTimes(MAX_MISSES);
  });

  it('falls back when the APK has no radio map', async () => {
    ready();
    radioMap.mockResolvedValue({});
    const fallback = vi.fn();
    new WifiProvider(fallback).start(vi.fn());
    await vi.waitFor(() => expect(fallback).toHaveBeenCalled());
    expect(scan).not.toHaveBeenCalled();
  });

  it('falls back to QR/manual when permission is refused', async () => {
    ready();
    checkPermissions.mockResolvedValue({ location: 'denied' });
    requestPermissions.mockResolvedValue({ location: 'denied' });
    const fallback = vi.fn();
    new WifiProvider(fallback).start(vi.fn());
    await vi.waitFor(() => expect(fallback).toHaveBeenCalled());
    expect(scan).not.toHaveBeenCalled();
  });

  it('falls back on the website', () => {
    const fallback = vi.fn();
    new WifiProvider(fallback).start(vi.fn());
    expect(fallback).toHaveBeenCalled();
  });
});
