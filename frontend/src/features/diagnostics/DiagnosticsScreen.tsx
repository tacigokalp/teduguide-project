/** Diagnostics (B-15): shows on the phone which data requests work, to debug the Android app. */
import { Capacitor } from '@capacitor/core';
import { useState } from 'react';
import { API_BASE } from '../../api/client';
import { Button, Card, Screen } from '../../components/ui';
import { diagLog } from '../../lib/diag';

const CHECKS = ['/health', '/buildings', '/buildings/D/floors', '/buildings/D/floors/0/features', '/locations/search?q=d232'];

async function check(path: string): Promise<string> {
  const started = performance.now();
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('NO ANSWER after 6 s'), 6000));
  const run = fetch(`${API_BASE}${path}`)
    .then(async (r) => `${r.status} ${(await r.text()).slice(0, 70)}`)
    .catch((e: unknown) => `FAILED ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  const out = await Promise.race([run, timeout]);
  return `${path} → ${out} (${Math.round(performance.now() - started)} ms)`;
}

export function DiagnosticsScreen() {
  const [results, setResults] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const info = [
    `platform: ${Capacitor.getPlatform()} native: ${Capacitor.isNativePlatform()}`,
    `page: ${globalThis.location?.href}`,
    `fetch patched: ${!String(globalThis.fetch).includes('[native code]')}`,
    `plugins: SpeechInput ${Capacitor.isPluginAvailable('SpeechInput')}, SpeechOutput ${Capacitor.isPluginAvailable('SpeechOutput')}`,
    `randomUUID: ${typeof globalThis.crypto?.randomUUID}`,
    `agent: ${navigator.userAgent}`,
  ];
  const run = async () => {
    setBusy(true);
    const out: string[] = [];
    for (const p of CHECKS) {
      out.push(await check(p));
      setResults([...out]);
    }
    setBusy(false);
  };
  return (
    <Screen title="Diagnostics">
      <Card>
        <Button onClick={() => void run()} disabled={busy}>
          {busy ? 'Checking…' : 'Run checks'}
        </Button>
      </Card>
      <Card>
        <pre className="whitespace-pre-wrap break-all font-mono text-xs text-text2">{[...info, '', ...results, '', 'Log:', ...diagLog].join('\n')}</pre>
      </Card>
    </Screen>
  );
}
