import { addDays, parseISO } from 'date-fns';
import { iso } from './period';
import type { Expense } from './types';

/**
 * Item report from free-text expense notes (Arabic or English).
 * A note can hold several items: "لبن بودرة 120، عيش 20" or "milk powder, bread".
 * A number inside an item is its price; items without one share what's left of the expense equally.
 */

const SPLIT = /[,،؛;+\n/&]|\s+(?:و|and)\s+/i;

const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** Spelling-insensitive form: drops tashkeel/tatweel, unifies alef/yaa/taa marbuta, "ال", plural "s", case. */
/** Lowercase, no tashkeel/tatweel, one form of alef/yaa/taa marbuta, punctuation → spaces. */
export function fold(name: string): string {
  return name
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const stripAl = (w: string) => (w.startsWith('ال') && w.length > 3 ? w.slice(2) : w);

/** Spelling-insensitive key: fold + drop "ال", plural "s", word order. */
export function normalize(name: string): string {
  return fold(name)
    .split(' ')
    .filter(Boolean)
    .map(stripAl)
    .map((w) => (/^[a-z]{4,}s$/.test(w) && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .sort() // word order doesn't matter: "powder milk" = "milk powder"
    .join(' ');
}

/** Search-as-you-type: every typed word (or its start) appears somewhere in the name. */
export function matches(name: string, query: string): boolean {
  const n = fold(name);
  return fold(query).split(' ').filter(Boolean).every((w) => n.includes(stripAl(w)));
}

export interface ParsedItem { name: string; price?: number }

/** Split one note into items; prices are minor units. */
export function parseNote(note: string): ParsedItem[] {
  return toLatinDigits(note)
    .split(SPLIT)
    .map((part) => {
      const nums = part.match(/\d+(?:\.\d{1,2})?/g);
      const name = part.replace(/\d+(?:\.\d{1,2})?/g, ' ').replace(/\b(?:egp|le)\b|(?:^|\s)(?:ج|جنيه)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
      return { name, price: nums ? Math.round(Number(nums[nums.length - 1]) * 100) : undefined };
    })
    .filter((i) => normalize(i.name).length > 0);
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Typo tolerance: 1 edit for short names, 2 for long ones. Short words (≤3 letters) must match exactly. */
const similar = (a: string, b: string) => {
  const len = Math.min(a.length, b.length);
  return a === b || (len >= 4 && distance(a, b) <= (len >= 8 ? 2 : 1));
};

export interface ItemRow {
  /** The spelling you used most often. */
  name: string;
  count: number;
  /** minor units */
  total: number;
  /** true when part of the total was an equal split of a multi-item expense */
  estimated: boolean;
  /** Exact price paid the most recent time it had one (minor units). */
  last?: number;
}

export function itemReport(expenses: (Pick<Expense, 'amount' | 'note'> & Partial<Pick<Expense, 'date' | 'createdAt'>>)[]): ItemRow[] {
  const groups: { key: string; spellings: Map<string, number>; count: number; total: number; estimated: boolean; last?: number; lastAt: string }[] = [];
  for (const e of expenses) {
    if (!e.note) continue;
    const items = parseNote(e.note);
    if (items.length === 0) continue;
    const priced = items.reduce((a, i) => a + (i.price ?? 0), 0);
    const unpriced = items.filter((i) => i.price === undefined).length;
    const share = unpriced ? Math.max(0, e.amount - priced) / unpriced : 0;
    for (const it of items) {
      const key = normalize(it.name);
      let g = groups.find((x) => similar(x.key, key));
      if (!g) groups.push((g = { key, spellings: new Map(), count: 0, total: 0, estimated: false, lastAt: '' }));
      g.spellings.set(it.name, (g.spellings.get(it.name) ?? 0) + 1);
      g.count++;
      // One unpriced item gets the exact remainder; several share it equally, which is a guess.
      g.total += it.price ?? share;
      if (it.price === undefined && unpriced > 1) g.estimated = true;
      const exact = it.price ?? (unpriced === 1 ? Math.round(share) : undefined);
      const at = `${e.date ?? ''}${e.createdAt ?? ''}`;
      if (exact !== undefined && exact > 0 && at >= g.lastAt) { g.last = exact; g.lastAt = at; }
    }
  }
  return groups
    .map((g) => ({
      name: [...g.spellings].sort((a, b) => b[1] - a[1])[0][0],
      count: g.count,
      total: Math.round(g.total),
      estimated: g.estimated,
      ...(g.last !== undefined && { last: g.last }),
    }))
    .sort((a, b) => b.count - a.count || b.total - a.total);
}

/** Period split into 7-day weeks from its start date (last one may be shorter). */
export function periodWeeks(startDate: string, endDate: string): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  for (let d = parseISO(startDate); iso(d) <= endDate; d = addDays(d, 7)) {
    const end = iso(addDays(d, 6));
    out.push({ start: iso(d), end: end < endDate ? end : endDate });
  }
  return out;
}

export interface Picked { name: string; price: number }

/**
 * Note text for tapped items. Their prices come from the last keypad terms (so a price you fixed with the keypad
 * is saved), when the sum is a plain "a+b+c". Otherwise names only: the report then splits the cost evenly.
 */
export function pickedNote(picked: Picked[], amount: string): string {
  const terms = amount.split('+');
  const usable = !amount.includes('−') && terms.length >= picked.length;
  return picked
    .map((p, i) => {
      const t = usable ? Number(terms[terms.length - picked.length + i]) : NaN;
      return usable && t > 0 ? `${p.name} ${t}` : p.name;
    })
    .join('، ');
}
