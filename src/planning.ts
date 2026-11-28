import { db, getSettings, updateSettings, uid } from "./db";
import { daysBetween, money, parseISO, toISO, todayISO } from "./format";
import type { Bill, Recurrence } from "./types";

/**
 * Score de priorité 0–100 : urgence (délai), importance (vitale ?), pénalités, montant relatif.
 * Plus le score est haut, plus il faut payer tôt.
 */
export function priorityScore(b: Bill, maxAmount = 1) {
  const d = daysBetween(todayISO(), b.dueDate);
  const urgency = d < 0 ? 1 : d <= 2 ? 0.9 : d <= 7 ? 0.7 : d <= 14 ? 0.45 : d <= 30 ? 0.25 : 0.1;
  const importance = (b.importance - 1) / 2; // 0..1
  const penalty = b.hasPenalty ? 1 : 0;
  const size = Math.min(1, b.amount / Math.max(maxAmount, 1));
  return Math.round(100 * (0.45 * urgency + 0.3 * importance + 0.15 * penalty + 0.1 * size));
}

export function priorityLevel(score: number): { label: string; tone: "high" | "mid" | "low" } {
  if (score >= 65) return { label: "Urgent", tone: "high" };
  if (score >= 40) return { label: "Bientôt", tone: "mid" };
  return { label: "Planifié", tone: "low" };
}

export function sortByPriority(bills: Bill[]) {
  const max = Math.max(1, ...bills.map((b) => b.amount));
  return [...bills]
    .map((b) => ({ bill: b, score: priorityScore(b, max) }))
    .sort((a, b) => b.score - a.score || a.bill.dueDate.localeCompare(b.bill.dueDate));
}

export function nextDue(iso: string, r: Recurrence): string | undefined {
  if (r === "none") return undefined;
  const d = parseISO(iso);
  if (r === "weekly") d.setDate(d.getDate() + 7);
  if (r === "monthly") d.setMonth(d.getMonth() + 1);
  if (r === "quarterly") d.setMonth(d.getMonth() + 3);
  if (r === "yearly") d.setFullYear(d.getFullYear() + 1);
  return toISO(d);
}

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "Une fois",
  weekly: "Chaque semaine",
  monthly: "Chaque mois",
  quarterly: "Chaque trimestre",
  yearly: "Chaque année",
};

/** Marque une échéance payée : crée la dépense et programme l'occurrence suivante. */
export async function payBill(b: Bill, paidDate = todayISO()) {
  await db.transaction("rw", db.bills, db.transactions, async () => {
    await db.transactions.add({
      id: uid(),
      spaceId: b.spaceId,
      kind: "expense",
      amount: b.amount,
      currency: b.currency,
      date: paidDate,
      label: b.label,
      categoryId: b.categoryId,
      note: b.note,
      source: "manual",
      billId: b.id,
      createdAt: Date.now(),
    });
    const next = nextDue(b.dueDate, b.recurrence);
    if (next) await db.bills.update(b.id, { dueDate: next, lastNotified: undefined });
    else await db.bills.update(b.id, { done: true });
  });
}

/** Échéances qui demandent l'attention maintenant (dans la fenêtre de rappel ou en retard). */
export function dueSoon(bills: Bill[]) {
  const today = todayISO();
  return bills.filter((b) => !b.done && daysBetween(today, b.dueDate) <= b.remindDaysBefore);
}

export async function requestNotifications() {
  if (!("Notification" in window)) return false;
  const p = await Notification.requestPermission();
  await updateSettings({ notifications: p === "granted" });
  return p === "granted";
}

/** Appelé à l'ouverture et périodiquement : notifie une fois par jour les échéances proches. */
export async function checkReminders() {
  const s = await getSettings();
  if (!s.notifications || !("Notification" in window) || Notification.permission !== "granted") return;
  const today = todayISO();
  const bills = dueSoon(await db.bills.filter((b) => !b.done).toArray()).filter((b) => b.lastNotified !== today);
  if (!bills.length) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const b of bills) {
    const d = daysBetween(today, b.dueDate);
    const when = d < 0 ? `en retard de ${-d} j` : d === 0 ? "aujourd'hui" : d === 1 ? "demain" : `dans ${d} jours`;
    const title = `${b.label} — ${money(b.amount, b.currency)}`;
    const body = `Échéance ${when}${b.hasPenalty ? " · pénalités en cas de retard" : ""}`;
    if (reg) await reg.showNotification(title, { body, icon: "icon-512.png", tag: b.id });
    else new Notification(title, { body, tag: b.id });
    await db.bills.update(b.id, { lastNotified: today });
  }
}

/** Export calendrier (.ics) : rappels fiables même app fermée, via l'agenda du téléphone. */
export function billsToICS(bills: Bill[]) {
  const esc = (s: string) => s.replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const rr: Record<Recurrence, string> = {
    none: "",
    weekly: "RRULE:FREQ=WEEKLY",
    monthly: "RRULE:FREQ=MONTHLY",
    quarterly: "RRULE:FREQ=MONTHLY;INTERVAL=3",
    yearly: "RRULE:FREQ=YEARLY",
  };
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wallet//FR", "CALSCALE:GREGORIAN"];
  for (const b of bills.filter((x) => !x.done)) {
    const d = b.dueDate.replace(/-/g, "");
    const end = toISO(new Date(parseISO(b.dueDate).getTime() + 864e5)).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${b.id}@wallet`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${esc(`💳 ${b.label} — ${money(b.amount, b.currency)}`)}`,
      ...(b.note ? [`DESCRIPTION:${esc(b.note)}`] : []),
      ...(rr[b.recurrence] ? [rr[b.recurrence]] : []),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${esc(b.label)}`,
      `TRIGGER:-P${Math.max(0, b.remindDaysBefore)}D`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
