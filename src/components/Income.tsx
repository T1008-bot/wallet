import { useState } from "react";
import { db, learnCategory, uid, updateSettings } from "../db";
import { cls, money, monthKey, monthLabel, todayISO } from "../format";
import { ALL, useApp } from "../store";
import type { Settings, Transaction } from "../types";
import { AmountInput, CategoryPicker, Icon, Sheet } from "./ui";

/* ---------- Salaire : logique ---------- */

/** Le salaire du mois a-t-il déjà été enregistré ? */
export const salaryRecorded = (txs: Transaction[], month: string) => txs.some((t) => t.salary?.month === month);

/**
 * Le bouton « Salaire reçu » apparaît à partir de 2 jours avant le jour de paie
 * et reste jusqu'à l'enregistrement (ou la fin du mois).
 */
export function salaryDue(settings: Settings, txs: Transaction[], today = todayISO()) {
  const cfg = settings.salary;
  if (!cfg?.amount) return null;
  const month = monthKey(today);
  if (salaryRecorded(txs, month)) return null;
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const payDay = Math.min(cfg.payDay, lastDay);
  const day = +today.slice(8, 10);
  if (day < payDay - 2) return null;
  return { month, payDay };
}

/* ---------- Fenêtre « Salaire reçu » ---------- */

type Extra = { on: boolean; amount: number };

export function SalarySheet({ onClose, month: monthProp }: { onClose: () => void; month?: string }) {
  const { settings, spaces, spaceId, toast } = useApp();
  const cfg = settings.salary;
  const month = monthProp ?? monthKey(todayISO());
  const currency = cfg?.currency ?? settings.currency;

  const [base, setBase] = useState(cfg?.amount ?? 0);
  const [retenue, setRetenue] = useState<Extra>({ on: false, amount: 0 });
  const [retenueNote, setRetenueNote] = useState("Échéance de prêt");
  const [conge, setConge] = useState<Extra>({ on: false, amount: 0 });
  const [bonus, setBonus] = useState<Extra>({ on: false, amount: 0 });
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayISO());
  const [space, setSpace] = useState(cfg?.spaceId ?? (spaceId === ALL ? spaces[0]?.id : spaceId) ?? "perso");

  const net = base - (retenue.on ? retenue.amount : 0) + (conge.on ? conge.amount : 0) + (bonus.on ? bonus.amount : 0);
  const missing = [retenue, conge, bonus].some((x) => x.on && !(x.amount > 0));

  async function save() {
    if (!(base > 0)) return toast("Indique le salaire officiel");
    if (missing) return toast("Indique le montant de chaque case cochée");
    if (net <= 0) return toast("Le montant reçu doit être positif");
    const parts = [`Salaire officiel ${money(base, currency)}`];
    if (retenue.on) parts.push(`${retenueNote || "Retenue"} −${money(retenue.amount, currency)}`);
    if (conge.on) parts.push(`Congé +${money(conge.amount, currency)}`);
    if (bonus.on) parts.push(`Bonus +${money(bonus.amount, currency)}`);
    if (note.trim()) parts.push(note.trim());
    await db.transactions.add({
      id: uid(),
      spaceId: space,
      kind: "income",
      amount: net,
      currency,
      date,
      label: `Salaire ${monthLabel(month).split(" ")[0]}`,
      categoryId: "salary",
      note: parts.join(" · "),
      method: "virement",
      source: "manual",
      salary: {
        month,
        base,
        ...(retenue.on ? { retenue: retenue.amount, retenueNote: retenueNote || undefined } : {}),
        ...(conge.on ? { conge: conge.amount } : {}),
        ...(bonus.on ? { bonus: bonus.amount } : {}),
      },
      createdAt: Date.now(),
    });
    toast(`✓ Salaire reçu · ${money(net, currency)}`);
    onClose();
  }

  const line = (label: string, x: Extra, set: (x: Extra) => void, sign: "−" | "+", extra?: React.ReactNode) => (
    <div className={cls("salary-opt", x.on && "on")}>
      <label className="toggle">
        <input type="checkbox" checked={x.on} onChange={(e) => set({ ...x, on: e.target.checked })} />
        <span>{label}</span>
      </label>
      {x.on && (
        <>
          <div className="amount-input small">
            <span className="sign">{sign}</span>
            <AmountInput value={x.amount} onChange={(amount) => set({ ...x, amount })} autoFocus />
            <span className="cur">{currency}</span>
          </div>
          {extra}
        </>
      )}
    </div>
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Salaire de ${monthLabel(month).split(" ")[0]}`}
      footer={
        <button className="btn primary block" onClick={save} disabled={missing}>
          <Icon name="check" size={20} /> Salaire reçu · {money(Math.max(0, net), currency)}
        </button>
      }
    >
      <div className="draft flat">
        <div className="field">
          <span>Salaire officiel</span>
          <div className="amount-input small">
            <AmountInput value={base} onChange={setBase} />
            <span className="cur">{currency}</span>
          </div>
        </div>

        <p className="hint">Coche seulement ce qui s'applique ce mois-ci, puis indique le montant.</p>
        {line("Retenue (prêt, avance…)", retenue, setRetenue, "−", (
          <input value={retenueNote} onChange={(e) => setRetenueNote(e.target.value)} placeholder="Motif de la retenue" />
        ))}
        {line("Congé", conge, setConge, "+")}
        {line("Bonus / prime", bonus, setBonus, "+")}

        <div className="salary-net">
          <span>Montant reçu</span>
          <b>{money(Math.max(0, net), currency)}</b>
        </div>

        <label className="field">
          <span>Remarque</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optionnel" />
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>Date du virement</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field grow">
            <span>Espace</span>
            <select value={space} onChange={(e) => setSpace(e.target.value)}>
              {spaces
                .filter((s) => !s.archived)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.emoji} {s.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
      </div>
    </Sheet>
  );
}

/* ---------- Fenêtre « Recette » (revenu ponctuel) ---------- */

export function IncomeSheet({ onClose, onSalary }: { onClose: () => void; onSalary: () => void }) {
  const { settings, categories, spaces, spaceId, transactions, toast } = useApp();
  const [amount, setAmount] = useState(0);
  const [currency, setCurrency] = useState(settings.currency);
  const [label, setLabel] = useState("");
  const [date, setDate] = useState(todayISO());
  const [categoryId, setCategoryId] = useState("income_other");
  const [note, setNote] = useState("");
  const [space, setSpace] = useState(spaceId === ALL ? spaces[0]?.id ?? "perso" : spaceId);
  const salaryThisMonth = salaryRecorded(transactions, monthKey(todayISO()));

  async function save() {
    if (!(amount > 0)) return toast("Indique un montant");
    const l = label.trim() || "Recette";
    await db.transactions.add({
      id: uid(),
      spaceId: space,
      kind: "income",
      amount,
      currency,
      date,
      label: l,
      categoryId,
      note: note.trim() || undefined,
      source: "manual",
      createdAt: Date.now(),
    });
    learnCategory(l, categoryId);
    toast(`✓ Recette · ${money(amount, currency)}`);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Nouvelle recette"
      footer={
        <button className="btn primary block" onClick={save}>
          <Icon name="check" size={20} /> Enregistrer la recette
        </button>
      }
    >
      <div className="draft flat">
        {settings.salary?.amount && !salaryThisMonth ? (
          <button className="salary-link" onClick={onSalary}>
            💼 C'est mon salaire du mois <Icon name="chevR" size={16} />
          </button>
        ) : null}
        <div className="amount-input">
          <span className="sign pos">+</span>
          <AmountInput value={amount} onChange={setAmount} autoFocus />
          <input className="cur" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
        </div>
        <label className="field">
          <span>Provenance</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Remboursement, vente, location, cadeau…" />
        </label>
        <div className="field">
          <span>Catégorie</span>
          <CategoryPicker categories={categories} kind="income" value={categoryId} onChange={setCategoryId} />
        </div>
        <div className="row gap">
          <label className="field grow">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field grow">
            <span>Espace</span>
            <select value={space} onChange={(e) => setSpace(e.target.value)}>
              {spaces
                .filter((s) => !s.archived)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.emoji} {s.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <label className="field">
          <span>Remarque</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optionnel" />
        </label>
      </div>
    </Sheet>
  );
}

/* ---------- Réglages : salaire officiel ---------- */

export function SalarySettings() {
  const { settings, spaces, toast } = useApp();
  const cfg = settings.salary;
  const [amount, setAmount] = useState(cfg?.amount ?? 0);
  const [currency, setCurrency] = useState(cfg?.currency ?? settings.currency);
  const [payDay, setPayDay] = useState(cfg?.payDay ?? 28);
  const [space, setSpace] = useState(cfg?.spaceId ?? spaces[0]?.id ?? "perso");

  async function save() {
    await updateSettings({ salary: amount > 0 ? { amount, currency, payDay, spaceId: space } : undefined });
    toast(amount > 0 ? `✓ Salaire officiel : ${money(amount, currency)}, le ${payDay} du mois` : "Salaire retiré");
  }

  return (
    <section className="card">
      <h3>💼 Salaire</h3>
      <p className="muted small">
        Autour du jour de paie, un bouton « Salaire reçu » apparaît sur l'accueil : tu confirmes en un geste, en indiquant si besoin une
        retenue (prêt), un congé ou un bonus.
      </p>
      <div className="field">
        <span>Salaire officiel</span>
        <div className="amount-input small">
          <AmountInput value={amount} onChange={setAmount} />
          <select className="cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([currency, "MRU", "EUR", "USD", "XOF", "MAD"])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="row gap">
        <label className="field grow">
          <span>Jour du virement</span>
          <select value={payDay} onChange={(e) => setPayDay(+e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Le {d}
                {d === 31 ? " (fin de mois)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="field grow">
          <span>Espace</span>
          <select value={space} onChange={(e) => setSpace(e.target.value)}>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.emoji} {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="row gap">
        <button className="btn primary small" onClick={save}>
          Enregistrer
        </button>
        {cfg?.amount ? <span className="pill good">{money(cfg.amount, cfg.currency)} · le {cfg.payDay}</span> : null}
      </div>
    </section>
  );
}
