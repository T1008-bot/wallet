import { useState } from "react";
import { db, uid } from "../db";
import { cls, money, monthLabel, relativeDay, todayISO } from "../format";
import { loanForecast, loanPaid } from "../salary";
import { useApp } from "../store";
import type { Loan } from "../types";
import { Progress } from "./charts";
import { AmountInput, Empty, Icon, Sheet } from "./ui";

/* ---------- Liste des prêts ---------- */

export function LoansView() {
  const { loans, settings, transactions } = useApp();
  const [edit, setEdit] = useState<{ loan?: Loan } | null>(null);
  const [pay, setPay] = useState<Loan | null>(null);
  const active = loans.filter((l) => !l.closed);
  const closed = loans.filter((l) => l.closed);
  const cur = settings.salary?.currency ?? settings.currency;
  const totalRemaining = active.filter((l) => l.currency === cur).reduce((s, l) => s + loanForecast(l).remaining, 0);
  const monthly = active.filter((l) => l.currency === cur).reduce((s, l) => s + (loanForecast(l).remaining > 0 ? l.installment : 0), 0);
  const salary = settings.salary?.amount ?? 0;

  // historique des retenues sur salaire (suivi du salaire)
  const salaryTx = transactions.filter((t) => t.salary).slice(0, 6);

  return (
    <>
      {active.length > 0 && (
        <section className="hero slim">
          <div className="hero-top">
            <span>Reste à rembourser</span>
          </div>
          <div className="hero-amount">{money(totalRemaining, cur)}</div>
          <p className="small">
            {money(monthly, cur)} / mois
            {salary > 0 && ` · ${((monthly / salary) * 100).toFixed(0)} % du salaire officiel`}
          </p>
        </section>
      )}

      {loans.length === 0 && (
        <Empty
          emoji="🏦"
          title="Aucun prêt suivi"
          text="Ajoute tes prêts (ex. prêt EPS interne) : l'app suit les mensualités, le montant restant dû et la date de fin. Les retenues saisies avec « Salaire reçu » sont décomptées automatiquement."
          action={
            <button className="btn primary" onClick={() => setEdit({})}>
              <Icon name="plus" size={20} /> Ajouter un prêt
            </button>
          }
        />
      )}

      {active.map((l) => (
        <LoanCard key={l.id} loan={l} onEdit={() => setEdit({ loan: l })} onPay={() => setPay(l)} />
      ))}

      {loans.length > 0 && (
        <button className="btn soft" onClick={() => setEdit({})}>
          <Icon name="plus" size={18} /> Ajouter un prêt
        </button>
      )}

      {salaryTx.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h3>Suivi du salaire</h3>
          </div>
          {salaryTx.map((t) => (
            <div key={t.id} className="salary-row">
              <div className="row between">
                <b>{t.label}</b>
                <b className="pos">+{money(t.amount, t.currency)}</b>
              </div>
              <div className="small muted">
                {t.salary!.month ? `Salaire ${money(t.salary!.base, t.currency)}` : ""}
                {t.salary!.retenue ? ` · ${t.salary!.retenueNote ?? "Retenue"} −${money(t.salary!.retenue, t.currency)}` : ""}
                {t.salary!.conge ? ` · Congé +${money(t.salary!.conge, t.currency)}` : ""}
                {t.salary!.bonus ? ` · Bonus +${money(t.salary!.bonus, t.currency)}` : ""}
              </div>
            </div>
          ))}
        </section>
      )}

      {closed.length > 0 && (
        <section className="card">
          <h3>Prêts soldés</h3>
          {closed.map((l) => (
            <button key={l.id} className="tx-row" onClick={() => setEdit({ loan: l })}>
              <span className="cat-badge" style={{ ["--c" as string]: "#3f7d5c", width: 36, height: 36, fontSize: 17 }}>
                ✓
              </span>
              <div className="tx-main">
                <div className="tx-label">{l.name}</div>
                <div className="tx-sub">{money(l.principal, l.currency)} remboursés</div>
              </div>
            </button>
          ))}
        </section>
      )}

      {edit && <LoanEditor loan={edit.loan} onClose={() => setEdit(null)} />}
      {pay && <PaymentSheet loan={pay} onClose={() => setPay(null)} />}
    </>
  );
}

function LoanCard({ loan, onEdit, onPay }: { loan: Loan; onEdit: () => void; onPay: () => void }) {
  const f = loanForecast(loan);
  const last = [...loan.payments].sort((a, b) => b.date.localeCompare(a.date))[0];
  return (
    <section className="card loan-card">
      <button className="loan-head" onClick={onEdit}>
        <span className="cat-badge" style={{ ["--c" as string]: "#8d7b68", width: 42, height: 42, fontSize: 20 }}>
          🏦
        </span>
        <div className="tx-main">
          <div className="tx-label">{loan.name}</div>
          <div className="tx-sub">
            {loan.lender ? `${loan.lender} · ` : ""}
            {loan.fromSalary ? "retenu sur salaire" : "remboursement manuel"}
          </div>
        </div>
        <Icon name="chevR" size={18} />
      </button>
      <div className="row between">
        <span className="muted small">Reste dû</span>
        <b className="loan-remaining">{money(f.remaining, loan.currency)}</b>
      </div>
      <Progress value={loanPaid(loan)} max={loan.principal} />
      <div className="row between small muted">
        <span>
          {money(loanPaid(loan), loan.currency, { compact: true })} / {money(loan.principal, loan.currency, { compact: true })} remboursés
        </span>
        <span>{(f.progress * 100).toFixed(0)} %</span>
      </div>
      <div className="loan-stats">
        <div>
          <small>Mensualité</small>
          <b>{money(loan.installment, loan.currency)}</b>
        </div>
        <div>
          <small>Échéances restantes</small>
          <b>{f.installmentsLeft}</b>
        </div>
        <div>
          <small>Fin estimée</small>
          <b>{f.endMonth ? monthLabel(f.endMonth) : "—"}</b>
        </div>
      </div>
      <div className="row between">
        <span className="small muted">{last ? `Dernier remboursement ${relativeDay(last.date)}` : "Aucun remboursement saisi"}</span>
        <button className="btn soft small" onClick={onPay}>
          <Icon name="plus" size={16} /> Remboursement
        </button>
      </div>
    </section>
  );
}

/* ---------- Ajouter / modifier un prêt ---------- */

function LoanEditor({ loan, onClose }: { loan?: Loan; onClose: () => void }) {
  const { settings, toast } = useApp();
  const cur = settings.salary?.currency ?? settings.currency;
  const [name, setName] = useState(loan?.name ?? "Prêt EPS");
  const [lender, setLender] = useState(loan?.lender ?? "Interne (EPS)");
  const [principal, setPrincipal] = useState(loan?.principal ?? 0);
  const [remaining, setRemaining] = useState(loan ? loanForecast(loan).remaining : 0);
  const [installment, setInstallment] = useState(loan?.installment ?? 0);
  const [currency, setCurrency] = useState(loan?.currency ?? cur);
  const [fromSalary, setFromSalary] = useState(loan?.fromSalary ?? true);
  const [startDate, setStartDate] = useState(loan?.startDate ?? todayISO());
  const [note, setNote] = useState(loan?.note ?? "");
  const [closedFlag, setClosedFlag] = useState(!!loan?.closed);

  async function save() {
    if (!name.trim() || !(principal > 0) || !(installment > 0)) return toast("Indique le nom, le montant total et la mensualité");
    const rem = Math.min(principal, remaining > 0 || loan ? remaining : principal);
    if (loan) {
      // ajuste le « déjà remboursé avant l'app » si le restant dû a été corrigé
      const tracked = loan.payments.filter((p) => p.note !== "Déjà remboursé (avant suivi)");
      const trackedSum = tracked.reduce((s, p) => s + p.amount, 0);
      const before = Math.max(0, principal - rem - trackedSum);
      const payments = before > 0 ? [{ id: uid(), date: loan.startDate, amount: before, note: "Déjà remboursé (avant suivi)" }, ...tracked] : tracked;
      await db.loans.update(loan.id, { name: name.trim(), lender: lender || undefined, principal, installment, currency, fromSalary, startDate, note: note || undefined, payments, closed: closedFlag });
      toast("✓ Prêt mis à jour");
    } else {
      const before = principal - (remaining > 0 ? Math.min(remaining, principal) : principal);
      await db.loans.add({
        id: uid(),
        name: name.trim(),
        lender: lender || undefined,
        principal,
        currency,
        installment,
        startDate,
        fromSalary,
        note: note || undefined,
        payments: before > 0 ? [{ id: uid(), date: startDate, amount: before, note: "Déjà remboursé (avant suivi)" }] : [],
        createdAt: Date.now(),
      });
      toast(`✓ ${name.trim()} ajouté`);
    }
    onClose();
  }

  async function remove() {
    if (!loan || !confirm(`Supprimer « ${loan.name} » et son historique ?`)) return;
    await db.loans.delete(loan.id);
    onClose();
  }

  async function removePayment(id: string) {
    if (!loan) return;
    await db.loans.update(loan.id, { payments: loan.payments.filter((p) => p.id !== id) });
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={loan ? loan.name : "Nouveau prêt"}
      footer={
        <div className="row gap">
          {loan && (
            <button className="btn ghost danger" onClick={remove}>
              <Icon name="trash" size={18} />
            </button>
          )}
          <button className="btn primary grow" onClick={save}>
            Enregistrer
          </button>
        </div>
      }
    >
      <div className="draft flat">
        <div className="row gap">
          <label className="field grow">
            <span>Nom</span>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field grow">
            <span>Organisme</span>
            <input value={lender} onChange={(e) => setLender(e.target.value)} placeholder="Interne, banque…" />
          </label>
        </div>
        <div className="field">
          <span>Montant total à rembourser</span>
          <div className="amount-input small">
            <AmountInput value={principal} onChange={setPrincipal} />
            <input className="cur" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
          </div>
        </div>
        <div className="field">
          <span>Reste dû aujourd'hui</span>
          <div className="amount-input small">
            <AmountInput value={remaining} onChange={setRemaining} />
            <span className="cur">{currency}</span>
          </div>
          {!loan && <p className="hint">Laisse vide si le prêt commence maintenant (= montant total).</p>}
        </div>
        <div className="field">
          <span>Mensualité</span>
          <div className="amount-input small">
            <AmountInput value={installment} onChange={setInstallment} />
            <span className="cur">{currency}</span>
          </div>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={fromSalary} onChange={(e) => setFromSalary(e.target.checked)} />
          <span>Retenu directement sur le salaire</span>
        </label>
        <label className="field">
          <span>Début du prêt</span>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Note</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Référence, conditions…" />
        </label>
        {loan && (
          <label className="toggle">
            <input type="checkbox" checked={closedFlag} onChange={(e) => setClosedFlag(e.target.checked)} />
            <span>Prêt soldé</span>
          </label>
        )}
        {loan && loan.payments.length > 0 && (
          <div className="field">
            <span>Historique des remboursements</span>
            <div className="card tight">
              {[...loan.payments]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((p) => (
                  <div key={p.id} className="pay-line">
                    <div className="grow">
                      <div>{money(p.amount, loan.currency)}</div>
                      <div className="small muted">
                        {p.date} · {p.note ?? "Remboursement"}
                      </div>
                    </div>
                    {!p.txId && (
                      <button className="icon-btn" onClick={() => removePayment(p.id)} aria-label="Supprimer">
                        <Icon name="trash" size={16} />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/* ---------- Remboursement manuel ---------- */

function PaymentSheet({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const { toast } = useApp();
  const [amount, setAmount] = useState(Math.min(loan.installment, loanForecast(loan).remaining));
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");

  async function save() {
    if (!(amount > 0)) return toast("Indique un montant");
    const payments = [...loan.payments, { id: uid(), date, amount, note: note || "Remboursement" }];
    const done = payments.reduce((s, p) => s + p.amount, 0) >= loan.principal;
    await db.loans.update(loan.id, { payments, closed: done || loan.closed });
    toast(done ? `🎉 ${loan.name} entièrement remboursé !` : `✓ Remboursement de ${money(amount, loan.currency)} enregistré`);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Remboursement · ${loan.name}`}
      footer={
        <button className="btn primary block" onClick={save}>
          <Icon name="check" size={20} /> Enregistrer
        </button>
      }
    >
      <div className="draft flat">
        <div className={cls("amount-input")}>
          <AmountInput value={amount} onChange={setAmount} autoFocus />
          <span className="cur">{loan.currency}</span>
        </div>
        <label className="field">
          <span>Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Note</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optionnel" />
        </label>
        {loan.fromSalary && (
          <p className="hint">Les retenues sur salaire s'enregistrent toutes seules via « Salaire reçu ». Utilise ceci pour un remboursement en plus.</p>
        )}
      </div>
    </Sheet>
  );
}
