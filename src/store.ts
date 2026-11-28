import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useContext, useMemo } from "react";
import { db, DEFAULT_SETTINGS, normalizeSettings } from "./db";
import type { Bill, Category, Loan, Settings, Space, Transaction } from "./types";

export const ALL = "__all__";

export function useData() {
  const spaces = useLiveQuery(() => db.spaces.orderBy("order").toArray(), [], [] as Space[]);
  const categories = useLiveQuery(() => db.categories.toArray(), [], [] as Category[]);
  const transactions = useLiveQuery(
    () => db.transactions.orderBy("date").reverse().toArray(),
    [],
    [] as Transaction[],
  );
  const bills = useLiveQuery(() => db.bills.orderBy("dueDate").toArray(), [], [] as Bill[]);
  const loans = useLiveQuery(() => db.loans.orderBy("createdAt").toArray(), [], [] as Loan[]);
  const raw = useLiveQuery(() => db.settings.get("settings"), [], DEFAULT_SETTINGS);
  const settings = useMemo(() => normalizeSettings(raw ?? DEFAULT_SETTINGS), [raw]);
  return { spaces, categories, transactions, bills, settings, loans };
}

export type Data = ReturnType<typeof useData>;

export interface AppCtx extends Data {
  spaceId: string; // id d'espace ou ALL
  setSpaceId: (id: string) => void;
  catById: Map<string, Category>;
  spaceById: Map<string, Space>;
  openQuickAdd: (prefill?: string) => void;
  editTx: (t: Transaction) => void;
  editBill: (b?: Bill) => void;
  openIncome: () => void;
  openSalary: (opts?: { indemnityOnly?: boolean }) => void;
  toast: (msg: string) => void;
  go: (tab: Tab) => void;
}

export type Tab = "home" | "list" | "plan" | "insights" | "settings";

export const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx);

export const inSpace = (spaceId: string) => (x: { spaceId: string }) => spaceId === ALL || x.spaceId === spaceId;

export function totals(txs: Transaction[], currency: Settings["currency"]) {
  let expense = 0,
    income = 0;
  const other: Record<string, number> = {};
  for (const t of txs) {
    if (t.currency !== currency) {
      if (t.kind === "expense") other[t.currency] = (other[t.currency] ?? 0) + t.amount;
      continue;
    }
    if (t.kind === "expense") expense += t.amount;
    else income += t.amount;
  }
  return { expense, income, net: income - expense, other };
}

export function byCategory(txs: Transaction[], currency: string) {
  const m = new Map<string, number>();
  for (const t of txs) if (t.kind === "expense" && t.currency === currency) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + t.amount);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
