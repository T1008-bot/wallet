// Intelligence locale (hors-ligne) : analyse d'une saisie rapide et catégorisation par mots-clés + mémoire.
import { labelKey } from "./db";
import { parseISO, toISO, todayISO } from "./format";
import type { Category, Settings, Transaction, TxKind } from "./types";

const strip = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function guessCategory(
  text: string,
  kind: TxKind,
  categories: Category[],
  learned: Settings["learned"],
  history: Transaction[] = [],
): { categoryId: string; confidence: number } {
  const key = labelKey(text);
  if (key && learned[key]) return { categoryId: learned[key], confidence: 0.95 };

  // libellé déjà vu dans l'historique
  if (key) {
    const past = history.find((t) => labelKey(t.label) === key && t.kind === kind);
    if (past) return { categoryId: past.categoryId, confidence: 0.85 };
  }

  const t = ` ${strip(text)} `;
  let best: { id: string; score: number } | null = null;
  for (const c of categories) {
    if (c.kind !== kind) continue;
    for (const k of c.keywords) {
      const kw = strip(k);
      if (t.includes(kw)) {
        const score = kw.length;
        if (!best || score > best.score) best = { id: c.id, score };
      }
    }
  }
  if (best) return { categoryId: best.id, confidence: 0.7 };
  return { categoryId: kind === "income" ? "income_other" : "other", confidence: 0.2 };
}

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** Extrait une date relative en français ("hier", "lundi", "le 12", "12/03") */
function parseDate(t: string): string | undefined {
  const now = new Date();
  if (/\bavant[- ]hier\b/.test(t)) return toISO(new Date(now.getTime() - 2 * 864e5));
  if (/\bhier\b/.test(t)) return toISO(new Date(now.getTime() - 864e5));
  if (/\bdemain\b/.test(t)) return toISO(new Date(now.getTime() + 864e5));
  const dm = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/);
  if (dm) {
    const y = dm[3] ? (dm[3].length === 2 ? 2000 + +dm[3] : +dm[3]) : now.getFullYear();
    return toISO(new Date(y, +dm[2] - 1, +dm[1]));
  }
  const le = t.match(/\ble (\d{1,2})(?:er)?\b/);
  if (le) {
    const d = new Date(now.getFullYear(), now.getMonth(), +le[1]);
    return toISO(d);
  }
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}( dernier)?\\b`).test(t)) {
      const d = new Date(now);
      let diff = (now.getDay() - i + 7) % 7;
      if (diff === 0) diff = 7;
      d.setDate(now.getDate() - diff);
      return toISO(d);
    }
  }
  return undefined;
}

export interface QuickParse {
  amount?: number;
  upcoming: boolean;
  label: string;
  kind: TxKind;
  date: string;
  currency?: string;
}

/** "café 3,50" · "45€ essence hier" · "+1200 salaire" · "reçu 50 de Marc" */
export function parseQuick(input: string): QuickParse {
  const raw = input.trim();
  const t = strip(raw);
  let kind: TxKind = "expense";
  if (/^\+/.test(raw) || /\b(recu|salaire|rembourse|remboursement de|gagne|vente|paie recue)\b/.test(t)) kind = "income";

  let currency: string | undefined;
  if (/\$|usd|dollar/.test(t)) currency = "USD";
  else if (/£|gbp|livre/.test(t)) currency = "GBP";
  else if (/\bfcfa|xof|cfa\b/.test(t)) currency = "XOF";
  else if (/\b(mru|ouguiyas?|um)\b/.test(t)) currency = "MRU";
  else if (/\bmad|dirham/.test(t)) currency = "MAD";
  else if (/€|eur/.test(t)) currency = "EUR";

  // montant : 1 200,50 · 1200.5 · 3€50
  let amount: number | undefined;
  const euroCents = raw.match(/(\d+)\s*€\s*(\d{1,2})\b/);
  const m = euroCents ?? raw.match(/[+-]?\d{1,3}(?:[   ]\d{3})+(?:[.,]\d{1,2})?|[+-]?\d+(?:[.,]\d{1,2})?/);
  let cleaned = raw;
  if (m) {
    if (euroCents) amount = parseFloat(`${euroCents[1]}.${euroCents[2]}`);
    else amount = Math.abs(parseFloat(m[0].replace(/[   ]/g, "").replace(",", ".")));
    cleaned = raw.replace(m[0], " ");
  }

  const upcoming = /\b(a payer|doit payer|dois payer|a regler|echeance|avant le|prevu|prevoir|bientot)\b/.test(t);
  let date = parseDate(t) ?? todayISO();
  // "avant le 5" alors qu'on est le 20 → mois suivant
  if (upcoming && date < todayISO()) {
    const d = parseISO(date);
    d.setMonth(d.getMonth() + 1);
    date = toISO(d);
  }
  const label =
    cleaned
      .split(/[,;(]| - | – /)[0]
      .replace(/(?:^|\s)(?:avant |pour )?le \d{1,2}(?:er)?\b/gi, " ")
      .replace(/(?:^|\s)(?:à|a) (?:payer|régler|regler)\b|\bdoi[st] payer\b|(?:^|\s)échéance\b|\bavant\b/gi, " ")
      .replace(/[€$£+]/g, " ")
      .replace(/\b(eur|euros?|usd|dollars?|fcfa|xof|mad|gbp|mru|ouguiyas?|um)\b/gi, " ")
      .replace(/\b(avant[- ]hier|hier|demain|aujourd'hui|le \d{1,2}(er)?|\d{1,2}[/.]\d{1,2}([/.]\d{2,4})?)\b/gi, " ")
      .replace(new RegExp(`\\b(${WEEKDAYS.join("|")})( dernier)?\\b`, "gi"), " ")
      .replace(/\b(pour|de|du|chez|au|a|à)\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim() || "Dépense";

  return { amount, upcoming, label: label.charAt(0).toUpperCase() + label.slice(1), kind: upcoming ? "expense" : kind, date, currency };
}

/** Retrouve un espace cité dans la phrase (« pour le chantier », « travaux ») */
export function guessSpace(text: string, spaces: { id: string; name: string; archived?: boolean }[]) {
  const t = strip(text);
  for (const s of spaces) {
    if (s.archived) continue;
    const words = strip(s.name).split(/\s+/).filter((w) => w.length > 3);
    if (words.some((w) => t.includes(w))) return s.id;
  }
  return undefined;
}

/** Détection simple de dépenses récurrentes (mêmes libellé + montant proche, ~1 mois d'écart) */
export function detectRecurring(txs: Transaction[]) {
  const groups = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (t.kind !== "expense" || t.billId) continue;
    const k = labelKey(t.label);
    if (!k) continue;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const out: { label: string; amount: number; categoryId: string; spaceId: string; nextDate: string }[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const last = sorted[sorted.length - 1];
    const prev = sorted[sorted.length - 2];
    const gap = (parseISO(last.date).getTime() - parseISO(prev.date).getTime()) / 864e5;
    const similar = Math.abs(last.amount - prev.amount) / Math.max(last.amount, 1) < 0.15;
    if (gap >= 25 && gap <= 35 && similar) {
      const next = parseISO(last.date);
      next.setMonth(next.getMonth() + 1);
      if (next.getTime() > Date.now()) {
        out.push({ label: last.label, amount: last.amount, categoryId: last.categoryId, spaceId: last.spaceId, nextDate: toISO(next) });
      }
    }
  }
  return out;
}
