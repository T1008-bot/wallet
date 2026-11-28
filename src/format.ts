export const todayISO = () => toISO(new Date());

export const toISO = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const parseISO = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const money = (n: number, currency = "EUR", opts: { sign?: boolean; compact?: boolean } = {}) => {
  try {
    const s = new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency,
      maximumFractionDigits: opts.compact && Math.abs(n) >= 1000 ? 0 : 2,
      minimumFractionDigits: opts.compact ? 0 : 2,
      signDisplay: opts.sign ? "exceptZero" : "auto",
    }).format(n);
    return s;
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
};

export const monthKey = (iso: string) => iso.slice(0, 7);

export const monthLabel = (key: string, short = false) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("fr-FR", short ? { month: "short" } : { month: "long", year: "numeric" });
};

export const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return toISO(d).slice(0, 7);
};

export const daysBetween = (a: string, b: string) =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);

export const relativeDay = (iso: string) => {
  const d = daysBetween(todayISO(), iso);
  if (d === 0) return "aujourd'hui";
  if (d === 1) return "demain";
  if (d === -1) return "hier";
  if (d > 1 && d < 7) return `dans ${d} jours`;
  if (d < -1 && d > -7) return `il y a ${-d} jours`;
  return parseISO(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};

export const dayHeader = (iso: string) => {
  const d = daysBetween(todayISO(), iso);
  if (d === 0) return "Aujourd'hui";
  if (d === -1) return "Hier";
  const s = parseISO(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
