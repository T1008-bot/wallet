import { useState } from "react";
import { db, learnCategory, uid, updateSettings } from "../db";
import { cls, money, monthKey, monthLabel, parseISO, shiftMonth, todayISO } from "../format";
import {
  advancedFor,
  fullyAdvanced,
  nextMonth,
  plannedLeaveWith,
  remainingFor,
  salaryLoans,
  salaryRecorded,
} from "../salary";
import { ALL, useApp } from "../store";
import { AmountInput, CategoryPicker, Icon, Segmented, Sheet } from "./ui";

const mName = (m: string) => monthLabel(m).split(" ")[0];

/* ---------- Fenêtre « Salaire reçu » ---------- */

type Extra = { on: boolean; amount: number };

/**
 * `indemnityOnly` : enregistre seulement une indemnité de congé (quand le salaire du mois est déjà saisi).
 */
export function SalarySheet({ onClose, indemnityOnly = false }: { onClose: () => void; indemnityOnly?: boolean }) {
  const { settings, spaces, spaceId, transactions, loans, toast } = useApp();
  const cfg = settings.salary;
  const month = monthKey(todayISO());
  const currency = cfg?.currency ?? settings.currency;
  const official = cfg?.amount ?? 0;
  const advanced = advancedFor(transactions, month);
  const plan = plannedLeaveWith(settings, transactions, month) ?? (indemnityOnly ? settings.leavePlan : undefined);
  const sLoans = salaryLoans(loans);

  const [base, setBase] = useState(indemnityOnly ? 0 : remainingFor(settings, transactions, month));
  const [retenue, setRetenue] = useState<Extra>({ on: false, amount: sLoans[0]?.installment ?? 0 });
  const [loanId, setLoanId] = useState(sLoans[0]?.id ?? "");
  const [retenueNote, setRetenueNote] = useState(sLoans[0]?.name ?? "Prêt EPS");
  const [conge, setConge] = useState<Extra>({ on: !!plan, amount: plan?.advance ?? official });
  const [congeMonth, setCongeMonth] = useState(plan?.month ?? nextMonth(month));
  const [bonus, setBonus] = useState<Extra>({ on: false, amount: 0 });
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayISO());
  const [space, setSpace] = useState(cfg?.spaceId ?? (spaceId === ALL ? spaces[0]?.id : spaceId) ?? "perso");

  const net = base - (retenue.on ? retenue.amount : 0) + (conge.on ? conge.amount : 0) + (bonus.on ? bonus.amount : 0);
  const missing = [retenue, conge, bonus].some((x) => x.on && !(x.amount > 0));

  async function save() {
    if (!indemnityOnly && !(base >= 0)) return toast("Indique le salaire");
    if (indemnityOnly && !conge.on) return toast("Indique l'indemnité de congé");
    if (missing) return toast("Indique le montant de chaque case cochée");
    if (net <= 0) return toast("Le montant reçu doit être positif");
    const parts: string[] = [];
    if (!indemnityOnly) parts.push(`Salaire ${mName(month)} ${money(base, currency)}`);
    if (retenue.on) parts.push(`${retenueNote || "Retenue"} −${money(retenue.amount, currency)}`);
    if (conge.on) parts.push(`Indemnité de congé (salaire de ${mName(congeMonth)}) +${money(conge.amount, currency)}`);
    if (bonus.on) parts.push(`Bonus +${money(bonus.amount, currency)}`);
    if (note.trim()) parts.push(note.trim());
    const txId = uid();
    const label = indemnityOnly
      ? `Indemnité de congé ${mName(congeMonth)}`
      : `Salaire ${mName(month)}${conge.on ? ` + congé ${mName(congeMonth)}` : ""}`;
    await db.transaction("rw", db.transactions, db.loans, async () => {
      await db.transactions.add({
        id: txId,
        spaceId: space,
        kind: "income",
        amount: net,
        currency,
        date,
        label,
        categoryId: "salary",
        note: parts.join(" · "),
        method: "virement",
        source: "manual",
        salary: {
          ...(indemnityOnly ? {} : { month }),
          base: indemnityOnly ? 0 : base,
          ...(retenue.on ? { retenue: retenue.amount, retenueNote: retenueNote || undefined, loanId: loanId || undefined } : {}),
          ...(conge.on ? { conge: conge.amount, congeMonth } : {}),
          ...(bonus.on ? { bonus: bonus.amount } : {}),
        },
        createdAt: Date.now(),
      });
      // la retenue rembourse le prêt choisi
      if (retenue.on && loanId) {
        const loan = await db.loans.get(loanId);
        if (loan)
          await db.loans.update(loanId, {
            payments: [...loan.payments, { id: uid(), date, amount: retenue.amount, txId, note: `Retenue sur salaire de ${mName(month)}` }],
          });
      }
    });
    toast(`✓ ${label} · ${money(net, currency)}`);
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
            <AmountInput value={x.amount} onChange={(amount) => set({ ...x, amount })} />
            <span className="cur">{currency}</span>
          </div>
          {extra}
        </>
      )}
    </div>
  );

  const monthOptions = [1, 2, 3].map((i) => shiftMonth(month, i));

  return (
    <Sheet
      open
      onClose={onClose}
      title={indemnityOnly ? "Indemnité de congé" : `Salaire de ${mName(month)}`}
      footer={
        <button className="btn primary block" onClick={save} disabled={missing}>
          <Icon name="check" size={20} /> {indemnityOnly ? "Indemnité reçue" : "Salaire reçu"} · {money(Math.max(0, net), currency)}
        </button>
      }
    >
      <div className="draft flat">
        {!indemnityOnly && (
          <div className="field">
            <span>Salaire de {mName(month)} à recevoir</span>
            <div className="amount-input small">
              <AmountInput value={base} onChange={setBase} />
              <span className="cur">{currency}</span>
            </div>
            {advanced > 0 && (
              <p className="hint ok">
                {money(advanced, currency)} déjà reçus en indemnité de congé → reste {money(Math.max(0, official - advanced), currency)} sur{" "}
                {money(official, currency)}.
              </p>
            )}
          </div>
        )}

        <p className="hint">Coche seulement ce qui s'applique, puis indique le montant.</p>

        {!indemnityOnly &&
          line(
            "Retenue (prêt)",
            retenue,
            setRetenue,
            "−",
            sLoans.length > 0 ? (
              <select
                value={loanId}
                onChange={(e) => {
                  const l = sLoans.find((x) => x.id === e.target.value);
                  setLoanId(e.target.value);
                  if (l) {
                    setRetenueNote(l.name);
                    setRetenue((r) => ({ ...r, amount: l.installment }));
                  }
                }}
              >
                {sLoans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
                <option value="">Autre retenue (sans prêt suivi)</option>
              </select>
            ) : (
              <input value={retenueNote} onChange={(e) => setRetenueNote(e.target.value)} placeholder="Motif de la retenue" />
            ),
          )}

        {line(
          "Congé — indemnité (avance de salaire)",
          conge,
          setConge,
          "+",
          <>
            <div className="chip-row">
              <button type="button" className={cls("chip", conge.amount === official && "on")} onClick={() => setConge({ ...conge, amount: official })}>
                Salaire entier
              </button>
              <button
                type="button"
                className={cls("chip", conge.amount === official / 2 && "on")}
                onClick={() => setConge({ ...conge, amount: official / 2 })}
              >
                ½ salaire (15 jours)
              </button>
            </div>
            <label className="field">
              <span>Avance le salaire de</span>
              <select value={congeMonth} onChange={(e) => setCongeMonth(e.target.value)}>
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              {conge.amount >= official
                ? `Pas de salaire à recevoir en ${mName(congeMonth)} : il est versé maintenant.`
                : `En ${mName(congeMonth)}, il restera ${money(Math.max(0, official - conge.amount), currency)} à recevoir (jours travaillés).`}
            </p>
          </>,
        )}

        {!indemnityOnly && line("Bonus / prime", bonus, setBonus, "+")}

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


/* ---------- Réglages : salaire officiel + congé prévu ---------- */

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
        retenue (prêt), une indemnité de congé ou un bonus.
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

      {cfg?.amount ? <LeavePlanEditor /> : null}
    </section>
  );
}

function LeavePlanEditor() {
    const { settings, transactions, toast, openSalary } = useApp();
    const cfg = settings.salary;
    const plan = settings.leavePlan;
    const official = cfg!.amount;
    const cur = cfg!.currency;
    const [open, setOpen] = useState(!!plan);
    const [start, setStart] = useState(plan?.start ?? "");
    const [part, setPart] = useState<"full" | "half" | "other">(
      !plan || plan.advance === official ? "full" : plan.advance === official / 2 ? "half" : "other",
    );
    const [other, setOther] = useState(plan?.advance ?? official);
    const leaveMonth = start ? monthKey(start) : "";
    const [paidWith, setPaidWith] = useState(plan?.paidWith ?? "");
    const pw = paidWith || (leaveMonth ? shiftMonth(leaveMonth, -1) : "");
    const advance = part === "full" ? official : part === "half" ? official / 2 : other;
    const received = plan ? advancedFor(transactions, plan.month) : 0;
    const salaryOfPaidWithDone = plan ? salaryRecorded(transactions, plan.paidWith) : false;

    async function savePlan() {
      if (!start) return toast("Indique la date de départ en congé");
      await updateSettings({ leavePlan: { start, month: leaveMonth, advance, paidWith: pw } });
      toast(`✓ Congé prévu : salaire de ${mName(leaveMonth)} versé avec celui de ${mName(pw)}`);
    }

    if (!open)
      return (
        <button className="link left" onClick={() => setOpen(true)}>
          + Prévoir un congé
        </button>
      );

    return (
      <div className="subcard">
        <div className="row between">
          <b>🌴 Congé prévu</b>
          {plan && (
            <button
              className="link"
              onClick={async () => {
                await updateSettings({ leavePlan: undefined });
                setOpen(false);
              }}
            >
              Retirer
            </button>
          )}
        </div>
        <label className="field">
          <span>Départ en congé le</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <div className="field">
          <span>Indemnité (avance du salaire de {leaveMonth ? mName(leaveMonth) : "…"})</span>
          <Segmented
            value={part}
            options={[
              { value: "full", label: "Salaire entier" },
              { value: "half", label: "½ (15 j)" },
              { value: "other", label: "Autre" },
            ]}
            onChange={setPart}
          />
          {part === "other" && (
            <div className="amount-input small">
              <AmountInput value={other} onChange={setOther} />
              <span className="cur">{cur}</span>
            </div>
          )}
        </div>
        {leaveMonth && (
          <label className="field">
            <span>Versée avec le salaire de</span>
            <select value={pw} onChange={(e) => setPaidWith(e.target.value)}>
              {[shiftMonth(leaveMonth, -1), leaveMonth].map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
        )}
        {leaveMonth && (
          <p className="hint">
            {mName(pw)} : {money(official + advance, cur)} attendus ({money(official, cur)} + {money(advance, cur)} d'indemnité).{" "}
            {advance >= official
              ? `${mName(leaveMonth)} : rien à recevoir.`
              : `${mName(leaveMonth)} : reste ${money(official - advance, cur)} en fin de mois.`}
          </p>
        )}
        {plan && received > 0 && <p className="hint ok">✓ Indemnité reçue : {money(received, cur)}</p>}
        <div className="row gap wrap">
          <button className="btn soft small" onClick={savePlan}>
            Enregistrer le congé
          </button>
          {plan && received === 0 && salaryOfPaidWithDone && (
            <button className="btn soft small" onClick={() => openSalary({ indemnityOnly: true })}>
              Indemnité reçue séparément
            </button>
          )}
        </div>
        {plan && fullyAdvanced(settings, transactions, plan.month) && (
          <p className="small muted">Le bouton « Salaire reçu » n'apparaîtra pas en {mName(plan.month)} : ce salaire est déjà versé.</p>
        )}
        {plan && parseISO(plan.start) < new Date() && received === 0 && (
          <p className="hint warn">La date de congé est passée et l'indemnité n'a pas été enregistrée.</p>
        )}
      </div>
    );
  }
