import { useEffect, useMemo, useState } from "react";
import { daysBetween, dayHeader, money, monthKey, monthLabel, relativeDay, shiftMonth, todayISO, cls } from "../format";
import { detectRecurring } from "../smart";
import { billsToICS, download, payBill, priorityLevel, RECURRENCE_LABEL, requestNotifications, sortByPriority } from "../planning";
import { ALL, byCategory, inSpace, totals, useApp } from "../store";
import type { Transaction } from "../types";
import { Bars, Donut, Progress } from "./charts";
import { CatBadge, Empty, Icon, Segmented } from "./ui";
import { db, uid } from "../db";
import { salaryDue } from "../salary";
import { LoansView } from "./Loans";

export function TxRow({ t }: { t: Transaction }) {
  const { catById, spaceById, editTx, spaceId } = useApp();
  const cat = catById.get(t.categoryId);
  const space = spaceById.get(t.spaceId);
  return (
    <button className="tx-row" onClick={() => editTx(t)}>
      <CatBadge cat={cat} />
      <div className="tx-main">
        <div className="tx-label">{t.label}</div>
        <div className="tx-sub">
          {cat?.name}
          {spaceId === ALL && space && ` · ${space.emoji} ${space.name}`}
          {t.source === "ai" && <span className="ai-dot" title="Saisie intelligente"> ✦</span>}
          {t.receipt && " · 📎"}
        </div>
      </div>
      <div className={cls("tx-amount", t.kind === "income" && "pos")}>
        {t.kind === "income" ? "+" : "−"}
        {money(t.amount, t.currency).replace("-", "")}
      </div>
    </button>
  );
}

function useScoped() {
  const app = useApp();
  const txs = useMemo(() => app.transactions.filter(inSpace(app.spaceId)), [app.transactions, app.spaceId]);
  const bills = useMemo(() => app.bills.filter((b) => !b.done).filter(inSpace(app.spaceId)), [app.bills, app.spaceId]);
  return { ...app, txs, scopedBills: bills };
}

/* ---------------- ACCUEIL ---------------- */
export function Home() {
  const { txs, scopedBills, settings, spaceId, spaceById, catById, openQuickAdd, go, editBill, transactions, openSalary } = useScoped();
  const salary = salaryDue(settings, transactions);
  const cur = settings.currency;
  const today = todayISO();
  const mk = monthKey(today);
  const prevMk = shiftMonth(mk, -1);
  const dayOfMonth = +today.slice(8, 10);
  const space = spaceById.get(spaceId);

  const month = txs.filter((t) => monthKey(t.date) === mk);
  const prevSameDay = txs.filter((t) => monthKey(t.date) === prevMk && +t.date.slice(8, 10) <= dayOfMonth);
  const m = totals(month, cur);
  const p = totals(prevSameDay, cur);
  const delta = p.expense > 0 ? ((m.expense - p.expense) / p.expense) * 100 : null;
  const daysInMonth = new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate();
  const projection = dayOfMonth > 3 ? (m.expense / dayOfMonth) * daysInMonth : null;

  const isProject = space?.budgetMode === "total";
  const budget = space?.budget;
  const spentForBudget = isProject ? totals(txs, cur).expense : m.expense;
  const upcoming = sortByPriority(scopedBills).slice(0, 3);
  const upcoming30 = scopedBills.filter((b) => daysBetween(today, b.dueDate) <= 30 && b.currency === cur).reduce((s, b) => s + b.amount, 0);
  const cats = byCategory(month, cur).slice(0, 4);

  const recent = txs.slice(0, 6);
  const name = settings.userName ? `, ${settings.userName}` : "";
  const hour = new Date().getHours();

  if (!txs.length && !scopedBills.length) {
    return (
      <div className="screen">
        <p className="greet">{hour < 18 ? "Bonjour" : "Bonsoir"}{name} 👋</p>
        {salary && <SalaryCard due={salary} onOpen={() => openSalary({ indemnityOnly: salary.indemnityOnly })} />}
        <Empty
          emoji="📸"
          title="Ta première dépense en 3 secondes"
          text="Envoie une capture de virement ou une photo de reçu, ajoute un mot à la voix — l'app remplit tout et range la dépense au bon endroit."
          action={
            <button className="btn primary" onClick={() => openQuickAdd()}>
              <Icon name="plus" size={20} /> Ajouter une dépense
            </button>
          }
        />
        <div className="tips">
          <div className="tip">⚡ <b>Saisie express</b> : tape « café 3,50 » et Entrée.</div>
          <div className="tip">🗂️ <b>Espaces</b> : sépare le quotidien et tes projets (travaux, voyage…).</div>
          <div className="tip">🔔 <b>Planning</b> : tes échéances classées par priorité, avec rappels.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <p className="greet">{hour < 18 ? "Bonjour" : "Bonsoir"}{name} 👋</p>

      {salary && <SalaryCard due={salary} onOpen={() => openSalary({ indemnityOnly: salary.indemnityOnly })} />}

      <section className="hero">
        <div className="hero-top">
          <span>{isProject ? "Dépensé sur le projet" : `Dépensé en ${monthLabel(mk).split(" ")[0]}`}</span>
          {delta !== null && !isProject && (
            <span className={cls("pill", delta > 5 ? "bad" : delta < -5 ? "good" : "")}>
              {delta > 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(0)}% vs mois dernier à date
            </span>
          )}
        </div>
        <div className="hero-amount">{money(isProject ? spentForBudget : m.expense, cur)}</div>
        {Object.entries(m.other).length > 0 && (
          <div className="hero-other">+ {Object.entries(m.other).map(([c, v]) => money(v, c)).join(" · ")}</div>
        )}
        {budget ? (
          <div className="hero-budget">
            <Progress value={spentForBudget} max={budget} color={space?.color} />
            <div className="row between small">
              <span>
                {spentForBudget <= budget
                  ? `Reste ${money(budget - spentForBudget, cur)}`
                  : `Dépassement de ${money(spentForBudget - budget, cur)}`}
              </span>
              <span>Budget {money(budget, cur, { compact: true })}</span>
            </div>
          </div>
        ) : null}
        <div className="hero-stats">
          <div>
            <small>Revenus</small>
            <b className="pos">{money(m.income, cur, { compact: true })}</b>
          </div>
          <div>
            <small>{projection && !isProject ? "Projection fin de mois" : "Solde du mois"}</small>
            <b>{money(projection && !isProject ? projection : m.net, cur, { compact: true })}</b>
          </div>
          <div>
            <small>À payer (30 j)</small>
            <b>{money(upcoming30, cur, { compact: true })}</b>
          </div>
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>À payer en priorité</h3>
            <button className="link" onClick={() => go("plan")}>
              Tout voir
            </button>
          </div>
          {upcoming.map(({ bill, score }) => (
            <BillRow key={bill.id} bill={bill} score={score} onOpen={() => editBill(bill)} />
          ))}
        </section>
      )}

      {cats.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>Où part l'argent</h3>
            <button className="link" onClick={() => go("insights")}>
              Analyse
            </button>
          </div>
          {cats.map(([id, v]) => {
            const c = catById.get(id);
            return (
              <div key={id} className="cat-line">
                <CatBadge cat={c} size={32} />
                <div className="grow">
                  <div className="row between">
                    <span>{c?.name}</span>
                    <b>{money(v, cur)}</b>
                  </div>
                  <Progress value={v} max={m.expense} color={c?.color} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h3>Récemment</h3>
          <button className="link" onClick={() => go("list")}>
            Historique
          </button>
        </div>
        {recent.map((t) => (
          <TxRow key={t.id} t={t} />
        ))}
      </section>
    </div>
  );
}

function SalaryCard({ due, onOpen }: { due: NonNullable<ReturnType<typeof salaryDue>>; onOpen: () => void }) {
  const { settings } = useApp();
  const cfg = settings.salary!;
  const expected = due.remaining + (due.leave?.advance ?? 0);
  const leaveMonth = due.leave ? monthLabel(due.leave.month).split(" ")[0] : "";
  return (
    <button className="salary-card" onClick={() => onOpen()}>
      <span className="salary-emoji">{due.leave ? "🌴" : "💼"}</span>
      <span className="grow">
        <b>{due.indemnityOnly ? "Indemnité de congé reçue ?" : "Salaire reçu ?"}</b>
        <small>
          {money(expected, cfg.currency)} attendus le {due.payDay}
          {due.leave
            ? ` · dont indemnité de congé (salaire de ${leaveMonth})`
            : due.advanced > 0
              ? ` · reste du salaire après avance de congé`
              : " · retenue, congé ou bonus à préciser"}
        </small>
      </span>
      <span className="btn primary small">Confirmer</span>
    </button>
  );
}

function BillRow({ bill, score, onOpen }: { bill: import("../types").Bill; score: number; onOpen: () => void }) {
  const { catById, toast } = useApp();
  const lvl = priorityLevel(score);
  const d = daysBetween(todayISO(), bill.dueDate);
  return (
    <div className="bill-row">
      <button className="bill-main" onClick={onOpen}>
        <CatBadge cat={catById.get(bill.categoryId)} />
        <div className="tx-main">
          <div className="tx-label">{bill.label}</div>
          <div className={cls("tx-sub", d < 0 && "late")}>
            {d < 0 ? `En retard de ${-d} j` : relativeDay(bill.dueDate)}
            {bill.recurrence !== "none" && ` · ${RECURRENCE_LABEL[bill.recurrence].toLowerCase()}`}
            {bill.hasPenalty && " · ⚠︎ pénalités"}
          </div>
        </div>
        <div className="bill-right">
          <div className="tx-amount">{money(bill.amount, bill.currency)}</div>
          <span className={cls("prio", lvl.tone)}>{lvl.label}</span>
        </div>
      </button>
      <button
        className="pay-btn"
        title="Marquer comme payé"
        onClick={async () => {
          await payBill(bill);
          toast(`✓ ${bill.label} payé${bill.recurrence !== "none" ? " · prochaine échéance planifiée" : ""}`);
        }}
      >
        <Icon name="check" size={18} />
      </button>
    </div>
  );
}

/* ---------------- OPÉRATIONS ---------------- */
export function TransactionsScreen() {
  const { txs, settings, catById, openIncome } = useScoped();
  const [mk, setMk] = useState(monthKey(todayISO()));
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "expense" | "income">("all");

  const list = txs.filter((t) => {
    if (!q && monthKey(t.date) !== mk) return false;
    if (kind !== "all" && t.kind !== kind) return false;
    if (q) {
      const s = `${t.label} ${t.note ?? ""} ${catById.get(t.categoryId)?.name ?? ""} ${t.amount}`.toLowerCase();
      return s.includes(q.toLowerCase());
    }
    return true;
  });
  const groups = new Map<string, Transaction[]>();
  for (const t of list) (groups.get(t.date) ?? groups.set(t.date, []).get(t.date)!).push(t);
  const tot = totals(list, settings.currency);

  return (
    <div className="screen">
      <div className="month-nav">
        <button className="icon-btn" onClick={() => setMk(shiftMonth(mk, -1))} aria-label="Mois précédent">
          <Icon name="chevL" />
        </button>
        <h2>{q ? "Recherche" : monthLabel(mk)}</h2>
        <button className="icon-btn" onClick={() => setMk(shiftMonth(mk, 1))} aria-label="Mois suivant">
          <Icon name="chevR" />
        </button>
      </div>
      <div className="row gap">
        <div className="search grow">
        <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher" />
        </div>
        <button className="btn soft small income-btn" onClick={openIncome}>
          <Icon name="plus" size={16} /> Recette
        </button>
      </div>
      <Segmented
        value={kind}
        options={[
          { value: "all", label: "Tout" },
          { value: "expense", label: "Dépenses" },
          { value: "income", label: "Revenus" },
        ]}
        onChange={setKind}
      />
      <div className="sum-strip">
        <span>
          Dépenses <b>{money(tot.expense, settings.currency)}</b>
        </span>
        <span>
          Revenus <b className="pos">{money(tot.income, settings.currency)}</b>
        </span>
      </div>
      {list.length === 0 && <Empty emoji="🗒️" title="Rien ici" text="Aucune opération pour cette période." />}
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} className="day-group">
          <div className="day-head">
            <span>{dayHeader(date)}</span>
            <span>{money(items.filter((t) => t.kind === "expense").reduce((s, t) => s + (t.currency === settings.currency ? t.amount : 0), 0), settings.currency)}</span>
          </div>
          <div className="card tight">
            {items.map((t) => (
              <TxRow key={t.id} t={t} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ---------------- PLANNING ---------------- */
const PLAN_TABS: { value: "bills" | "loans"; label: string }[] = [
  { value: "bills", label: "Échéances" },
  { value: "loans", label: "Prêts" },
];

export function PlanningScreen() {
  const [view, setView] = useState<"bills" | "loans">(() => {
    try {
      return (localStorage.getItem("wallet.planView") as "bills" | "loans") || "bills";
    } catch {
      return "bills";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("wallet.planView", view);
    } catch {
      /* indisponible */
    }
  }, [view]);
  const { scopedBills, txs, settings, editBill, toast, bills } = useScoped();
  const cur = settings.currency;
  const today = todayISO();
  const sorted = sortByPriority(scopedBills);
  const late = sorted.filter((x) => daysBetween(today, x.bill.dueDate) < 0);
  const week = sorted.filter((x) => {
    const d = daysBetween(today, x.bill.dueDate);
    return d >= 0 && d <= 7;
  });
  const later = sorted.filter((x) => daysBetween(today, x.bill.dueDate) > 7);

  const sum = (xs: typeof sorted) => xs.filter((x) => x.bill.currency === cur).reduce((s, x) => s + x.bill.amount, 0);
  const due30 = sum(sorted.filter((x) => daysBetween(today, x.bill.dueDate) <= 30));

  // revenu moyen des 3 derniers mois pour situer la charge à venir
  const mk = monthKey(today);
  const lastMonths = [1, 2, 3].map((i) => shiftMonth(mk, -i));
  const avgIncome = lastMonths.reduce((s, k) => s + totals(txs.filter((t) => monthKey(t.date) === k), cur).income, 0) / 3;

  const suggestions = detectRecurring(txs).filter(
    (s) => !bills.some((b) => !b.done && b.label.toLowerCase() === s.label.toLowerCase()),
  );

  const section = (title: string, xs: typeof sorted, tone?: string) =>
    xs.length > 0 && (
      <section className="card">
        <div className="card-head">
          <h3 className={tone}>{title}</h3>
          <span className="muted">{money(sum(xs), cur)}</span>
        </div>
        {xs.map(({ bill, score }) => (
          <BillRow key={bill.id} bill={bill} score={score} onOpen={() => editBill(bill)} />
        ))}
      </section>
    );

  if (view === "loans")
    return (
      <div className="screen">
        <div className="screen-head">
          <h1>Planning</h1>
        </div>
        <Segmented value={view} options={PLAN_TABS} onChange={setView} />
        <LoansView />
      </div>
    );

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Planning</h1>
        <button className="btn primary small" onClick={() => editBill()}>
          <Icon name="plus" size={18} /> Échéance
        </button>
      </div>
      <Segmented value={view} options={PLAN_TABS} onChange={setView} />

      <section className="hero slim">
        <div className="hero-top">
          <span>À régler sous 30 jours</span>
        </div>
        <div className="hero-amount">{money(due30, cur)}</div>
        {avgIncome > 0 && (
          <>
            <Progress value={due30} max={avgIncome} />
            <p className="small">
              {((due30 / avgIncome) * 100).toFixed(0)}% de ton revenu mensuel moyen ({money(avgIncome, cur, { compact: true })})
            </p>
          </>
        )}
        <div className="row gap wrap mt">
          {!settings.notifications && "Notification" in window && (
            <button
              className="btn soft small"
              onClick={async () => toast((await requestNotifications()) ? "🔔 Rappels activés" : "Notifications refusées")}
            >
              <Icon name="bell" size={16} /> Activer les rappels
            </button>
          )}
          {scopedBills.length > 0 && (
            <button className="btn soft small" onClick={() => download("echeances.ics", billsToICS(scopedBills), "text/calendar")}>
              <Icon name="calendar" size={16} /> Ajouter à mon agenda
            </button>
          )}
        </div>
      </section>

      {suggestions.length > 0 && (
        <section className="card suggest">
          <h3>💡 Dépenses qui reviennent</h3>
          {suggestions.slice(0, 3).map((s) => (
            <div key={s.label} className="row between suggest-row">
              <span>
                <b>{s.label}</b> · {money(s.amount, cur)} · prochaine vers le {relativeDay(s.nextDate)}
              </span>
              <button
                className="btn soft small"
                onClick={async () => {
                  await db.bills.add({
                    id: uid(),
                    spaceId: s.spaceId,
                    label: s.label,
                    amount: s.amount,
                    currency: cur,
                    dueDate: s.nextDate,
                    categoryId: s.categoryId,
                    recurrence: "monthly",
                    importance: 2,
                    remindDaysBefore: 3,
                    createdAt: Date.now(),
                  });
                  toast(`✓ ${s.label} planifié chaque mois`);
                }}
              >
                Planifier
              </button>
            </div>
          ))}
        </section>
      )}

      {sorted.length === 0 && (
        <Empty
          emoji="🗓️"
          title="Aucune échéance"
          text="Ajoute tes factures, loyers, abonnements ou acomptes de projet : l'app les classe par priorité et te les rappelle."
        />
      )}
      {section("⚠︎ En retard", late, "bad")}
      {section("Cette semaine", week)}
      {section("Plus tard", later)}
      {sorted.length > 0 && (
        <p className="hint center">
          Priorité = délai + importance + pénalités + poids du montant. Touche ✓ quand c'est payé : la dépense est enregistrée et la
          prochaine échéance planifiée.
        </p>
      )}
    </div>
  );
}

/* ---------------- ANALYSE ---------------- */
export function InsightsScreen({ aiPanel }: { aiPanel: React.ReactNode }) {
  const { txs, settings, catById, spaces, spaceId, transactions } = useScoped();
  const cur = settings.currency;
  const [mk, setMk] = useState(monthKey(todayISO()));
  const [view, setView] = useState<"cats" | "compare">("cats");

  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(mk, i - 5));
  const series = months.map((k) => ({
    label: monthLabel(k, true).replace(".", ""),
    value: totals(txs.filter((t) => monthKey(t.date) === k), cur).expense,
    highlight: k === mk,
  }));
  const month = txs.filter((t) => monthKey(t.date) === mk);
  const prev = txs.filter((t) => monthKey(t.date) === shiftMonth(mk, -1));
  const cats = byCategory(month, cur);
  const prevCats = new Map(byCategory(prev, cur));
  const total = cats.reduce((s, [, v]) => s + v, 0);
  const avg6 = series.slice(0, 5).reduce((s, x) => s + x.value, 0) / Math.max(1, series.slice(0, 5).filter((x) => x.value > 0).length);

  const spaceTotals = spaces
    .filter((s) => !s.archived)
    .map((s) => ({ s, v: totals(transactions.filter((t) => t.spaceId === s.id && monthKey(t.date) === mk), cur).expense }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v);

  return (
    <div className="screen">
      <div className="month-nav">
        <button className="icon-btn" onClick={() => setMk(shiftMonth(mk, -1))} aria-label="Mois précédent">
          <Icon name="chevL" />
        </button>
        <h2>{monthLabel(mk)}</h2>
        <button className="icon-btn" onClick={() => setMk(shiftMonth(mk, 1))} aria-label="Mois suivant">
          <Icon name="chevR" />
        </button>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>6 derniers mois</h3>
          {avg6 > 0 && <span className="muted">moy. {money(avg6, cur, { compact: true })}</span>}
        </div>
        <Bars data={series} currency={cur} />
      </section>

      <section className="card">
        <Segmented
          value={view}
          options={[
            { value: "cats", label: "Répartition" },
            { value: "compare", label: "vs mois précédent" },
          ]}
          onChange={setView}
        />
        {cats.length === 0 && <p className="muted center pad">Pas de dépense ce mois-ci.</p>}
        {view === "cats" && cats.length > 0 && (
          <div className="donut-wrap">
            <Donut
              data={cats.map(([id, v]) => ({ key: catById.get(id)?.name ?? id, value: v, color: catById.get(id)?.color ?? "#999" }))}
              center={
                <>
                  <small>Total</small>
                  <b>{money(total, cur, { compact: true })}</b>
                </>
              }
            />
            <div className="legend">
              {cats.map(([id, v]) => {
                const c = catById.get(id);
                return (
                  <div key={id} className="legend-row">
                    <i style={{ background: c?.color }} />
                    <span className="grow">
                      {c?.emoji} {c?.name}
                    </span>
                    <span className="muted">{((v / total) * 100).toFixed(0)}%</span>
                    <b>{money(v, cur, { compact: true })}</b>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {view === "compare" &&
          cats.length > 0 &&
          [...new Set([...cats.map(([id]) => id), ...prevCats.keys()])].map((id) => {
            const now = cats.find(([c]) => c === id)?.[1] ?? 0;
            const before = prevCats.get(id) ?? 0;
            const diff = now - before;
            const c = catById.get(id);
            return (
              <div key={id} className="cmp-row">
                <CatBadge cat={c} size={32} />
                <span className="grow">{c?.name}</span>
                <span className="muted">{money(before, cur, { compact: true })}</span>
                <span className="arrow">→</span>
                <b>{money(now, cur, { compact: true })}</b>
                <span className={cls("pill small", diff > 0 ? "bad" : diff < 0 ? "good" : "")}>
                  {diff === 0 ? "=" : `${diff > 0 ? "+" : "−"}${money(Math.abs(diff), cur, { compact: true })}`}
                </span>
              </div>
            );
          })}
      </section>

      {spaceId === ALL && spaceTotals.length > 1 && (
        <section className="card">
          <div className="card-head">
            <h3>Par espace</h3>
          </div>
          {spaceTotals.map(({ s, v }) => (
            <div key={s.id} className="cat-line">
              <span className="cat-badge" style={{ ["--c" as string]: s.color, width: 32, height: 32, fontSize: 15 }}>
                {s.emoji}
              </span>
              <div className="grow">
                <div className="row between">
                  <span>{s.name}</span>
                  <b>{money(v, cur)}</b>
                </div>
                <Progress value={v} max={spaceTotals[0].v} color={s.color} />
              </div>
            </div>
          ))}
        </section>
      )}

      {aiPanel}
    </div>
  );
}
