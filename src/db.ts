import Dexie, { type Table } from "dexie";
import type { Bill, Category, Loan, Settings, Space, Transaction } from "./types";
import { DEFAULT_CATEGORIES } from "./categories";

class WalletDB extends Dexie {
  spaces!: Table<Space, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  bills!: Table<Bill, string>;
  settings!: Table<Settings, string>;
  loans!: Table<Loan, string>;

  constructor() {
    super("wallet");
    this.version(1).stores({
      spaces: "id, order",
      categories: "id, kind",
      transactions: "id, spaceId, date, categoryId, kind, billId",
      bills: "id, spaceId, dueDate, done",
      settings: "id",
    });
    this.version(2).stores({ loans: "id, createdAt" });
  }
}

export const db = new WalletDB();

export const uid = () =>
  (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

export const DEFAULT_SETTINGS: Settings = {
  id: "settings",
  provider: "openai",
  keys: {},
  models: {},
  currency: "EUR",
  notifications: false,
  learned: {},
};

export async function ensureSeed() {
  await db.transaction("rw", db.spaces, db.categories, db.settings, async () => {
    if ((await db.spaces.count()) === 0) {
      await db.spaces.add({
        id: "perso",
        name: "Personnel",
        emoji: "🏠",
        color: "#3f7d5c",
        budget: undefined,
        budgetMode: "monthly",
        createdAt: Date.now(),
        order: 0,
      });
    }
    if ((await db.categories.count()) === 0) {
      await db.categories.bulkAdd(DEFAULT_CATEGORIES);
    }
    if (!(await db.settings.get("settings"))) {
      await db.settings.put(DEFAULT_SETTINGS);
    }
  });
}

/** Complète les réglages enregistrés par une version précédente de l'app. */
function migrate(s: Settings): Settings {
  const keys = { ...(s.keys ?? {}) };
  const models = { ...(s.models ?? {}) };
  if (s.apiKey && !keys.anthropic) keys.anthropic = s.apiKey;
  if (s.model && !models.anthropic) models.anthropic = s.model;
  const provider = s.provider ?? (s.apiKey ? "anthropic" : "openai");
  return { ...DEFAULT_SETTINGS, ...s, provider, keys, models, apiKey: undefined, model: undefined };
}

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get("settings");
  return s ? migrate(s) : DEFAULT_SETTINGS;
}

export const normalizeSettings = migrate;

export async function updateSettings(patch: Partial<Settings>) {
  // lecture + écriture dans une même transaction : deux réglages modifiés coup sur coup ne s'écrasent pas
  await db.transaction("rw", db.settings, async () => {
    const s = await getSettings();
    await db.settings.put({ ...s, ...patch, id: "settings" });
  });
}

/** Normalise un libellé pour la mémoire de catégorisation */
export const labelKey = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b\d+\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 3)
    .join(" ");

export async function learnCategory(label: string, categoryId: string) {
  const key = labelKey(label);
  if (!key) return;
  await db.transaction("rw", db.settings, async () => {
    const s = await getSettings();
    await db.settings.put({ ...s, learned: { ...s.learned, [key]: categoryId }, id: "settings" });
  });
}

export async function exportAll() {
  return {
    app: "wallet",
    version: 1,
    exportedAt: new Date().toISOString(),
    spaces: await db.spaces.toArray(),
    categories: await db.categories.toArray(),
    transactions: await db.transactions.toArray(),
    bills: await db.bills.toArray(),
    loans: await db.loans.toArray(),
    settings: { ...(await getSettings()), keys: {}, apiKey: undefined },
  };
}

export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  if (data?.app !== "wallet") throw new Error("Fichier non reconnu");
  const current = await getSettings();
  await db.transaction("rw", [db.spaces, db.categories, db.transactions, db.bills, db.settings, db.loans], async () => {
    await Promise.all([db.spaces.clear(), db.categories.clear(), db.transactions.clear(), db.bills.clear(), db.loans.clear()]);
    await db.loans.bulkPut(data.loans ?? []);
    await db.spaces.bulkPut(data.spaces);
    await db.categories.bulkPut(data.categories);
    await db.transactions.bulkPut(data.transactions);
    await db.bills.bulkPut(data.bills);
    await db.settings.put({ ...migrate({ ...current, ...data.settings }), keys: current.keys, azureEndpoint: current.azureEndpoint, id: "settings" });
  });
}
