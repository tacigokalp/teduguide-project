import { describe, expect, it } from 'vitest';
import { findRoomCode, foldTr, normalizeRoomCode } from './text';

describe('foldTr (same rules as Area A fold_tr)', () => {
  it.each([
    ['Çapın', 'capin'],
    ['CAPIN', 'capin'],
    ['İBADETHANE', 'ibadethane'],
    ['Kütüphane', 'kutuphane'],
    ['  D-232?  ', 'd 232'],
  ])('%s -> %s', (a, b) => expect(foldTr(a)).toBe(b));
});

describe('normalizeRoomCode', () => {
  it.each([
    ['d 232', 'D232'],
    ['D-232', 'D232'],
    ['d232.', 'D232'],
    ['db014', 'DB014'],
    ['library', null],
  ])('%s -> %s', (a, b) => expect(normalizeRoomCode(a)).toBe(b));
});

describe('findRoomCode', () => {
  it.each([
    ['where is d 232?', 'D232'],
    ['D232 nerede', 'D232'],
    ['take me to DB014 please', 'DB014'],
    ['capin hocanin odasi', null],
    ['room 12345', null],
  ])('%s -> %s', (a, b) => expect(findRoomCode(a)).toBe(b));
});
