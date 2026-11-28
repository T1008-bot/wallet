// Salaire, indemnité de congé (avance d'un salaire futur) et prêts.
import { monthKey, shiftMonth, todayISO } from "./format";
import type { Loan, Settings, Transaction } from "./types";

/** Montant déjà versé pour le salaire d'un mois : la part payée ce mois-là + les indemnités de congé qui l'ont avancé. */
export function receivedFor(txs: Transaction[], month: string) {
  let total = 0;
  for (const t of txs) {
    if (!t.salary) continue;
    if (t.salary.month === month) total += t.salary.base;
    if (t.salary.congeMonth === month) total += t.salary.conge ?? 0;
  }
  return total;
}

/** Indemnités de congé déjà reçues pour le salaire d'un mois. */
export function advancedFor(txs: Transaction[], month: string) {
  return txs.reduce((s, t) => s + (t.salary?.congeMonth === month ? t.salary.conge ?? 0 : 0), 0);
}

/** Reste du salaire officiel à recevoir pour ce mois. */
export function remainingFor(settings: Settings, txs: Transaction[], month: string) {
  const base = settings.salary?.amount ?? 0;
  return Math.max(0, base - receivedFor(txs, month));
}

/** Le virement du salaire de ce mois a-t-il déjà été enregistré ? */
export const salaryRecorded = (txs: Transaction[], month: string) => txs.some((t) => t.salary?.month === month);

/** Indemnité de congé prévue avec le salaire de ce mois (et pas encore reçue). */
export function plannedLeaveWith(settings: Settings, txs: Transaction[], month: string) {
  const p = settings.leavePlan;
  if (!p || p.paidWith !== month) return null;
  if (advancedFor(txs, p.month) > 0) return null;
  return p;
}

/**
 * Le bouton « Salaire reçu » apparaît à partir de 2 jours avant le jour de paie, jusqu'à l'enregistrement.
 * Si le salaire du mois a déjà été entièrement avancé (congé), il n'apparaît pas.
 */
export function salaryDue(settings: Settings, txs: Transaction[], today = todayISO()) {
  const cfg = settings.salary;
  if (!cfg?.amount) return null;
  const month = monthKey(today);
  const leave = plannedLeaveWith(settings, txs, month);
  const recorded = salaryRecorded(txs, month);
  // salaire déjà saisi mais indemnité de congé prévue pas encore reçue : on la propose seule
  const indemnityOnly = recorded && !!leave;
  if (recorded && !leave) return null;
  const remaining = recorded ? 0 : remainingFor(settings, txs, month);
  if (remaining <= 0 && !leave) return null;
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const payDay = Math.min(cfg.payDay, lastDay);
  if (+today.slice(8, 10) < payDay - 2) return null;
  return { month, payDay, remaining, advanced: advancedFor(txs, month), leave, indemnityOnly };
}

/** Mois de salaire déjà entièrement versé d'avance (congé) : pour l'afficher comme tel. */
export function fullyAdvanced(settings: Settings, txs: Transaction[], month: string) {
  const base = settings.salary?.amount ?? 0;
  return base > 0 && advancedFor(txs, month) >= base;
}

/** Mois proposé pour une indemnité de congé versée avec le salaire de `month` : le mois suivant. */
export const nextMonth = (month: string) => shiftMonth(month, 1);

// ---------- Prêts ----------

export const loanPaid = (l: Loan) => l.payments.reduce((s, p) => s + p.amount, 0);
export const loanRemaining = (l: Loan) => Math.max(0, l.principal - loanPaid(l));

export function loanForecast(l: Loan, today = todayISO()) {
  const remaining = loanRemaining(l);
  const left = l.installment > 0 ? Math.ceil(remaining / l.installment) : 0;
  const end = left > 0 ? shiftMonth(monthKey(today), left - 1) : null;
  return { remaining, installmentsLeft: left, endMonth: end, progress: l.principal > 0 ? loanPaid(l) / l.principal : 0 };
}

/** Prêts actifs remboursés par retenue sur salaire (pour pré-remplir la case « Retenue »). */
export const salaryLoans = (loans: Loan[]) => loans.filter((l) => !l.closed && l.fromSalary && loanRemaining(l) > 0);
