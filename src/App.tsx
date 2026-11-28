import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AiPanel } from "./components/AiPanel";
import { BillEditor, SpaceEditor, TxEditor } from "./components/Editors";
import { ConfigLink } from "./components/ConfigLink";
import { IncomeSheet, SalarySheet } from "./components/Income";
import { PullToRefresh } from "./components/PullToRefresh";
import { QuickAdd } from "./components/QuickAdd";
import { Home, InsightsScreen, PlanningScreen, TransactionsScreen } from "./components/Screens";
import { SettingsScreen } from "./components/Settings";
import { Icon } from "./components/ui";
import { cls } from "./format";
import { checkReminders, dueSoon } from "./planning";
import { ALL, Ctx, type Tab, useData } from "./store";
import type { Bill, Transaction } from "./types";

export default function App() {
  const data = useData();
  const [tab, setTab] = useState<Tab>("home");
  const [spaceId, setSpaceIdState] = useState<string>(() => {
    try {
      return localStorage.getItem("wallet.space") || "perso";
    } catch {
      return "perso";
    }
  });
  const [qa, setQa] = useState<{ open: boolean; prefill?: string }>({ open: false });
  const [tx, setTx] = useState<Transaction | null>(null);
  const [bill, setBill] = useState<{ open: boolean; bill?: Bill }>({ open: false });
  const [newSpace, setNewSpace] = useState(false);
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [salaryOpen, setSalaryOpen] = useState<false | { indemnityOnly?: boolean }>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number>(0);

  const setSpaceId = useCallback((id: string) => {
    setSpaceIdState(id);
    try {
      localStorage.setItem("wallet.space", id);
    } catch {
      /* stockage indisponible */
    }
  }, []);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // chaque onglet s'ouvre en haut de page
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  // espace supprimé → retour au perso
  useEffect(() => {
    if (spaceId !== ALL && data.spaces.length && !data.spaces.some((s) => s.id === spaceId)) setSpaceId(data.spaces[0].id);
  }, [data.spaces, spaceId, setSpaceId]);

  // rappels : à l'ouverture, au retour sur l'app, et toutes les heures
  useEffect(() => {
    checkReminders();
    const onVis = () => document.visibilityState === "visible" && checkReminders();
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(checkReminders, 3600_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(t);
    };
  }, []);

  // partage vers l'app (Android : « Partager → Wallet ») ou raccourci ?add
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    if (p.has("share") || p.has("add")) {
      const text = [p.get("title"), p.get("text")].filter(Boolean).join(" ");
      setQa({ open: true, prefill: text });
      history.replaceState(null, "", location.pathname);
    }
  }, []);

  const ctx = useMemo(
    () => ({
      ...data,
      spaceId,
      setSpaceId,
      catById: new Map(data.categories.map((c) => [c.id, c])),
      spaceById: new Map(data.spaces.map((s) => [s.id, s])),
      openQuickAdd: (prefill?: string) => setQa({ open: true, prefill }),
      editTx: setTx,
      editBill: (b?: Bill) => setBill({ open: true, bill: b }),
      openIncome: () => setIncomeOpen(true),
      openSalary: (opts?: { indemnityOnly?: boolean }) => setSalaryOpen(opts ?? {}),
      toast,
      go: setTab,
    }),
    [data, spaceId, setSpaceId, toast],
  );

  const alerts = dueSoon(data.bills).length;
  const visibleSpaces = data.spaces.filter((s) => !s.archived);
  const current = data.spaces.find((s) => s.id === spaceId);

  return (
    <Ctx.Provider value={ctx}>
      <div className="app" style={{ ["--space" as string]: current?.color ?? "var(--accent)" }}>
        <header className="topbar">
          <div className="spaces" role="tablist">
            {visibleSpaces.length > 1 && (
              <button className={cls("space-chip", spaceId === ALL && "on")} onClick={() => setSpaceId(ALL)}>
                Tout
              </button>
            )}
            {visibleSpaces.map((s) => (
              <button
                key={s.id}
                className={cls("space-chip", spaceId === s.id && "on")}
                style={{ ["--c" as string]: s.color }}
                onClick={() => setSpaceId(s.id)}
              >
                <span>{s.emoji}</span> {s.name}
              </button>
            ))}
            <button className="space-chip add" onClick={() => setNewSpace(true)} aria-label="Nouvel espace">
              <Icon name="plus" size={16} /> Espace
            </button>
          </div>
          <button className={cls("icon-btn", tab === "settings" && "on")} onClick={() => setTab("settings")} aria-label="Réglages">
            <Icon name="settings" />
          </button>
        </header>

        <PullToRefresh />
        <main>
          {tab === "home" && <Home />}
          {tab === "list" && <TransactionsScreen />}
          {tab === "plan" && <PlanningScreen />}
          {tab === "insights" && <InsightsScreen aiPanel={<AiPanel />} />}
          {tab === "settings" && <SettingsScreen />}
        </main>

        <nav className="tabbar">
          <TabBtn tab="home" cur={tab} set={setTab} icon="home" label="Accueil" />
          <TabBtn tab="list" cur={tab} set={setTab} icon="list" label="Opérations" />
          <button className="fab" onClick={() => setQa({ open: true })} aria-label="Ajouter">
            <Icon name="plus" size={28} />
          </button>
          <TabBtn tab="plan" cur={tab} set={setTab} icon="calendar" label="Planning" badge={alerts} />
          <TabBtn tab="insights" cur={tab} set={setTab} icon="chart" label="Analyse" />
        </nav>

        <QuickAdd open={qa.open} prefill={qa.prefill} onClose={() => setQa({ open: false })} />
        {tx && <TxEditor key={tx.id} tx={tx} onClose={() => setTx(null)} />}
        {bill.open && <BillEditor open bill={bill.bill} onClose={() => setBill({ open: false })} />}
        {newSpace && <SpaceEditor open onClose={() => setNewSpace(false)} />}
        {incomeOpen && (
          <IncomeSheet
            onClose={() => setIncomeOpen(false)}
            onSalary={() => {
              setIncomeOpen(false);
              setSalaryOpen({});
            }}
          />
        )}
        {salaryOpen && <SalarySheet indemnityOnly={salaryOpen.indemnityOnly} onClose={() => setSalaryOpen(false)} />}
        <ConfigLink />
        {toastMsg && <div className="toast">{toastMsg}</div>}
      </div>
    </Ctx.Provider>
  );
}

function TabBtn({ tab, cur, set, icon, label, badge }: { tab: Tab; cur: Tab; set: (t: Tab) => void; icon: string; label: string; badge?: number }) {
  return (
    <button className={cls("tab", cur === tab && "on")} onClick={() => set(tab)}>
      <span className="tab-icon">
        <Icon name={icon} />
        {!!badge && <i className="badge">{badge}</i>}
      </span>
      <span>{label}</span>
    </button>
  );
}
