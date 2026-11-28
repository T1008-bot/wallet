import { useEffect, useState } from "react";
import { getSettings, updateSettings } from "../db";
import { money, monthLabel, parseISO } from "../format";
import { useApp } from "../store";
import type { LeavePlan } from "../types";
import { Icon, Sheet } from "./ui";

/**
 * Lien de configuration : https://…/#config=<base64url(JSON)>
 * Le contenu reste dans l'adresse (partie après #, jamais envoyée au serveur) et n'est appliqué
 * qu'après confirmation. Sert à pré-remplir salaire / congé prévu sans tout ressaisir.
 */
interface ConfigPayload {
  currency?: string;
  salary?: { amount: number; currency: string; payDay?: number };
  leavePlan?: LeavePlan;
}

function decode(hash: string): ConfigPayload | null {
  const m = hash.match(/^#config=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  try {
    const json = decodeURIComponent(escape(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))));
    const p = JSON.parse(json) as ConfigPayload;
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const ym = /^\d{4}-\d{2}$/;
    if (p.salary && !(p.salary.amount > 0 && /^[A-Z]{3}$/.test(p.salary.currency))) return null;
    if (p.leavePlan && !(iso.test(p.leavePlan.start) && ym.test(p.leavePlan.month) && ym.test(p.leavePlan.paidWith) && p.leavePlan.advance > 0))
      return null;
    if (p.currency && !/^[A-Z]{3}$/.test(p.currency)) return null;
    return p;
  } catch {
    return null;
  }
}

export function ConfigLink() {
  const { toast } = useApp();
  const [payload, setPayload] = useState<ConfigPayload | null>(null);

  useEffect(() => {
    const read = () => {
      const p = decode(location.hash);
      if (p) setPayload(p);
      else if (location.hash.startsWith("#config=")) toast("Lien de configuration invalide");
      if (location.hash.startsWith("#config=")) history.replaceState(null, "", location.pathname + location.search);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [toast]);

  if (!payload) return null;
  const m = (k: string) => monthLabel(k).split(" ")[0];

  async function apply() {
    const s = await getSettings();
    const p = payload!;
    await updateSettings({
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.salary
        ? {
            salary: {
              amount: p.salary.amount,
              currency: p.salary.currency,
              payDay: s.salary?.payDay ?? p.salary.payDay ?? 28,
              spaceId: s.salary?.spaceId ?? "perso",
            },
          }
        : {}),
      ...(p.leavePlan ? { leavePlan: p.leavePlan } : {}),
    });
    toast("✓ Configuration appliquée");
    setPayload(null);
  }

  return (
    <Sheet
      open
      onClose={() => setPayload(null)}
      title="Appliquer la configuration ?"
      footer={
        <div className="row gap">
          <button className="btn ghost" onClick={() => setPayload(null)}>
            Ignorer
          </button>
          <button className="btn primary grow" onClick={apply}>
            <Icon name="check" size={20} /> Appliquer
          </button>
        </div>
      }
    >
      <div className="draft flat">
        <ul className="config-list">
          {payload.currency && <li>Devise principale : <b>{payload.currency}</b></li>}
          {payload.salary && (
            <li>
              Salaire officiel : <b>{money(payload.salary.amount, payload.salary.currency)}</b>
            </li>
          )}
          {payload.leavePlan && (
            <li>
              Congé à partir du <b>{parseISO(payload.leavePlan.start).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</b> : salaire de{" "}
              {m(payload.leavePlan.month)} ({money(payload.leavePlan.advance, payload.salary?.currency ?? "MRU")}) versé avec celui de{" "}
              <b>{m(payload.leavePlan.paidWith)}</b>
            </li>
          )}
        </ul>
        <p className="hint">Tes autres données ne sont pas modifiées. Le jour de paie déjà réglé est conservé.</p>
      </div>
    </Sheet>
  );
}

export function encodeConfig(p: ConfigPayload) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(p)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Applique un lien collé (utile dans l'app installée, qui n'a pas de barre d'adresse). */
export function openConfigFromText(text: string) {
  const m = text.match(/#config=[A-Za-z0-9_-]+/);
  if (!m) return false;
  location.hash = m[0];
  return true;
}
