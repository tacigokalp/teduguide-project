import { afterEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: false, platform: 'web', plugin: true }));
const scan = vi.hoisted(() => vi.fn());
const checkPermissions = vi.hoisted(() => vi.fn());
const requestPermissions = vi.hoisted(() => vi.fn());
const position = vi.hoisted(() => vi.fn());

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    getPlatform: () => cap.platform,
    isPluginAvailable: () => cap.plugin,
  },
  registerPlugin: () => ({ scan, checkPermissions, requestPermissions }),
}));
vi.mock('../../api/client', () => ({ api: { position } }));

import { cleanReadings, ensureWifiPermission, isAndroidApp, wifiScanner } from './WifiScannerBridge';
import { WifiProvider } from './index';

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
  it('scans, sends cleaned readings to /position and reports a fix', async () => {
    android();
    checkPermissions.mockResolvedValue({ location: 'granted' });
    scan.mockResolvedValue({ results: [{ bssid: 'AA:BB:CC:DD:EE:01', rssi: -55, ssid: 'x' }] });
    position.mockResolvedValue({ position: { buildingCode: 'D', floor: 2, x: 10, y: 5 }, errorEstimateM: 3.2, fallbackRequired: false });
    const onFix = vi.fn();
    const p = new WifiProvider(vi.fn(), 60_000);
    p.start(onFix);
    await vi.waitFor(() => expect(onFix).toHaveBeenCalled());
    p.stop();
    expect(position).toHaveBeenCalledWith({ method: 'wifi', rssi: [{ bssid: 'aa:bb:cc:dd:ee:01', rssi: -55 }], qrPayload: null, manual: null });
    expect(onFix).toHaveBeenCalledWith({ position: { buildingCode: 'D', floor: 2, x: 10, y: 5 }, accuracyM: 3.2, method: 'wifi' });
  });

  it('falls back to QR/manual when permission is refused', async () => {
    android();
    checkPermissions.mockResolvedValue({ location: 'denied' });
    requestPermissions.mockResolvedValue({ location: 'denied' });
    const fallback = vi.fn();
    const p = new WifiProvider(fallback, 60_000);
    p.start(vi.fn());
    await vi.waitFor(() => expect(fallback).toHaveBeenCalled());
    p.stop();
    expect(scan).not.toHaveBeenCalled();
  });

  it('falls back when the server says so', async () => {
    android();
    checkPermissions.mockResolvedValue({ location: 'granted' });
    scan.mockResolvedValue({ results: [{ bssid: 'aa:bb:cc:dd:ee:02', rssi: -70 }] });
    position.mockResolvedValue({ fallbackRequired: true });
    const fallback = vi.fn();
    const p = new WifiProvider(fallback, 60_000);
    p.start(vi.fn());
    await vi.waitFor(() => expect(fallback).toHaveBeenCalled());
    p.stop();
  });

  it('falls back on the website', () => {
    const fallback = vi.fn();
    new WifiProvider(fallback).start(vi.fn());
    expect(fallback).toHaveBeenCalled();
  });
});
