/**
 * Recent searches on the Home screen (prototype "Recent searches"), kept only in this browser.
 * Best effort: storage can be missing or blocked (private mode), then the list is simply empty.
 */
const KEY = 'tg.recent';
const MAX = 4;

export function recentSearches(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(text: string) {
  const v = text.trim();
  if (!v) return;
  try {
    const list = [v, ...recentSearches().filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: nothing to remember */
  }
}

export function clearRecent() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
