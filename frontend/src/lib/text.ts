/**
 * Turkish-aware text folding, same rules as Area A's fold_tr (Project.md §11 A4):
 * "Çapın", "CAPIN" and "capin" all become "capin".
 */
const MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

export function foldTr(s: string): string {
  const lowered = s.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase(); // before lower-casing!
  return lowered
    .replace(/[çğıöşü]/g, (c) => MAP[c])
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/** "d 232", "D-232", "d232." -> "D232"; also two-letter blocks like "DB014". Null if not a room code. */
export function normalizeRoomCode(s: string): string | null {
  const m = s.trim().match(/^([a-zA-Z]{1,2})\s*[-.]?\s*(\d{3})\.?$/);
  return m ? `${m[1].toUpperCase()}${m[2]}` : null;
}

/** Find a room code anywhere in a sentence: "where is d 232?" -> "D232". */
export function findRoomCode(s: string): string | null {
  const m = s.match(/(?:^|[^\p{L}])([a-zA-Z]{1,2})\s*[-.]?\s*(\d{3})(?!\d)/u);
  return m ? `${m[1].toUpperCase()}${m[2]}` : null;
}
