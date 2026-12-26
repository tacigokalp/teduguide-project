/** Small in-app log for the Diagnostics screen (B-15): lets a tester see on the phone what failed. */
export const diagLog: string[] = [];

export function note(msg: string) {
  diagLog.push(`${new Date().toISOString().slice(11, 19)} ${msg}`);
  if (diagLog.length > 60) diagLog.shift();
}

export function watchErrors() {
  globalThis.addEventListener?.('error', (e) => note(`error: ${(e as ErrorEvent).message}`));
  globalThis.addEventListener?.('unhandledrejection', (e) => note(`promise: ${String((e as PromiseRejectionEvent).reason)}`));
}
