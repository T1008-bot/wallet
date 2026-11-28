import { useState } from "react";
import { analyzeSpending, friendlyError, type InsightsResult } from "../ai";
import { daysBetween, monthKey, shiftMonth, todayISO, cls } from "../format";
import { ALL, byCategory, inSpace, totals, useApp } from "../store";
import { Icon, Sheet } from "./ui";
import { aiReady } from "../providers";

export function AiPanel() {
  const { transactions, bills, settings, spaceId, spaceById, catById } = useApp();
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<InsightsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setErr(null);
    try {
      const cur = settings.currency;
      const txs = transactions.filter(inSpace(spaceId));
      const mk = monthKey(todayISO());
      const months = [0, 1, 2, 3].map((i) => shiftMonth(mk, -i));
      const space = spaceById.get(spaceId);
      const summary = {
        today: todayISO(),
        currency: cur,
        space: spaceId === ALL ? "Tous les espaces" : space?.name,
        budget: space?.budget ? { amount: space.budget, mode: space.budgetMode } : null,
        months: months.map((k) => {
          const m = txs.filter((t) => monthKey(t.date) === k);
          const t = totals(m, cur);
          return {
            month: k,
            expense: Math.round(t.expense),
            income: Math.round(t.income),
            byCategory: byCategory(m, cur).map(([id, v]) => ({ category: catById.get(id)?.name ?? id, amount: Math.round(v) })),
            topExpenses: m
              .filter((x) => x.kind === "expense")
              .sort((a, b) => b.amount - a.amount)
              .slice(0, 5)
              .map((x) => ({ label: x.label, amount: x.amount, date: x.date })),
          };
        }),
        upcomingBills: bills
          .filter((b) => !b.done)
          .filter(inSpace(spaceId))
          .map((b) => ({
            billId: b.id,
            label: b.label,
            amount: b.amount,
            dueInDays: daysBetween(todayISO(), b.dueDate),
            importance: b.importance,
            hasPenalty: !!b.hasPenalty,
            recurrence: b.recurrence,
          })),
      };
      setRes(await analyzeSpending(settings, summary));
    } catch (e) {
      setErr(friendlyError(e, settings));
    } finally {
      setLoading(false);
    }
  }

  const billById = new Map(bills.map((b) => [b.id, b]));

  // L'IA se configure dans Réglages : ici, rien n'apparaît tant qu'elle n'est pas active.
  if (!aiReady(settings)) return null;

  return (
    <>
      <button
        className="ai-chip"
        onClick={() => {
          setOpen(true);
          if (!res && !loading) run();
        }}
      >
        <Icon name="sparkles" size={16} /> Conseils de l'IA
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Conseils"
        footer={
          !loading && (
            <button className="btn soft block" onClick={run}>
              <Icon name="sparkles" size={18} /> Actualiser l'analyse
            </button>
          )
        }
      >
      {loading && (
        <div className="thinking small">
          <div className="thinking-orb" />
          <p>Analyse en cours…</p>
        </div>
      )}
      {err && <p className="hint warn">{err}</p>}
      {res && !loading && (
        <div className="insights">
          <p className="headline">{res.headline}</p>
          {res.insights.map((i, k) => (
            <div key={k} className={cls("insight", i.tone)}>
              <span className="insight-emoji">{i.emoji}</span>
              <div>
                <b>{i.title}</b>
                <p>{i.body}</p>
              </div>
            </div>
          ))}
          {res.priorities.length > 0 && (
            <div className="prio-list">
              <b>Ordre de paiement conseillé</b>
              <ol>
                {res.priorities
                  .filter((p) => billById.has(p.billId))
                  .map((p) => (
                    <li key={p.billId}>
                      <b>{billById.get(p.billId)!.label}</b> — {p.reason}
                    </li>
                  ))}
              </ol>
            </div>
          )}
        </div>
      )}
      </Sheet>
    </>
  );
}
