import { useRef, useState } from "react";
import { db, exportAll, importAll, uid, updateSettings } from "../db";
import { download, requestNotifications } from "../planning";
import { useApp } from "../store";
import type { Category, Space } from "../types";
import { AiSettings } from "./AiSettings";
import { openConfigFromText } from "./ConfigLink";
import { SalarySettings } from "./Income";
import { SpaceEditor } from "./Editors";
import { Icon } from "./ui";
import { PALETTE } from "../categories";

const CURRENCIES = ["MRU", "EUR", "USD", "GBP", "CHF", "CAD", "XOF", "XAF", "MAD", "DZD", "TND"];

export function SettingsScreen() {
  const { settings, spaces, categories, toast } = useApp();
  const [editSpace, setEditSpace] = useState<Space | undefined>();
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [newCat, setNewCat] = useState({ name: "", emoji: "🏷️" });
  const fileRef = useRef<HTMLInputElement>(null);
  const [cfgLink, setCfgLink] = useState("");

  return (
    <div className="screen">
      <div className="screen-head">
        <h1>Réglages</h1>
      </div>

      <section className="card">
        <h3>Profil</h3>
        <label className="field">
          <span>Prénom (optionnel)</span>
          <input defaultValue={settings.userName ?? ""} onBlur={(e) => updateSettings({ userName: e.target.value || undefined })} />
        </label>
        <label className="field">
          <span>Devise principale</span>
          <select value={settings.currency} onChange={(e) => updateSettings({ currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c === "MRU" ? "MRU — Ouguiya (Mauritanie)" : c}
              </option>
            ))}
          </select>
        </label>
      </section>

      <SalarySettings />

      <AiSettings />

      <section className="card">
        <div className="card-head">
          <h3>Espaces</h3>
          <button
            className="link"
            onClick={() => {
              setEditSpace(undefined);
              setSpaceOpen(true);
            }}
          >
            + Nouveau
          </button>
        </div>
        {spaces.map((s) => (
          <button
            key={s.id}
            className="tx-row"
            onClick={() => {
              setEditSpace(s);
              setSpaceOpen(true);
            }}
          >
            <span className="cat-badge" style={{ ["--c" as string]: s.color, width: 36, height: 36, fontSize: 17 }}>
              {s.emoji}
            </span>
            <div className="tx-main">
              <div className="tx-label">{s.name}</div>
              <div className="tx-sub">
                {s.archived ? "Archivé" : s.budget ? `Budget ${s.budget} ${settings.currency} ${s.budgetMode === "total" ? "au total" : "/ mois"}` : "Sans budget"}
              </div>
            </div>
            <Icon name="chevR" size={18} />
          </button>
        ))}
      </section>

      <section className="card">
        <h3>Catégories</h3>
        <div className="cat-grid">
          {categories.map((c) => (
            <span key={c.id} className="cat-chip static" style={{ ["--c" as string]: c.color }}>
              <span>{c.emoji}</span>
              {c.name}
              {!DEFAULT_IDS.has(c.id) && (
                <button className="chip-x" onClick={() => deleteCat(c)} aria-label="Supprimer">
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
        <div className="row gap mt">
          <input className="emoji-input" value={newCat.emoji} onChange={(e) => setNewCat({ ...newCat, emoji: e.target.value })} />
          <input
            className="grow"
            value={newCat.name}
            placeholder="Nouvelle catégorie"
            onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
          />
          <button
            className="btn soft small"
            onClick={async () => {
              if (!newCat.name.trim()) return;
              await db.categories.add({
                id: uid(),
                name: newCat.name.trim(),
                emoji: newCat.emoji || "🏷️",
                color: PALETTE[categories.length % PALETTE.length],
                kind: "expense",
                keywords: [newCat.name.trim().toLowerCase()],
              });
              setNewCat({ name: "", emoji: "🏷️" });
            }}
          >
            Ajouter
          </button>
        </div>
      </section>

      <section className="card">
        <h3>Rappels</h3>
        <p className="muted small">
          Notifications à l'ouverture de l'app pour les échéances proches. Pour des rappels garantis même app fermée, utilise « Ajouter à mon
          agenda » dans Planning.
        </p>
        <button
          className="btn soft small"
          onClick={async () => toast((await requestNotifications()) ? "🔔 Rappels activés" : "Notifications refusées par le navigateur")}
        >
          <Icon name="bell" size={16} /> {settings.notifications ? "Rappels actifs" : "Activer les notifications"}
        </button>
      </section>

      <section className="card">
        <h3>Mes données</h3>
        <p className="muted small">
          Tout est stocké sur cet appareil, rien sur un serveur. Pense à exporter une sauvegarde de temps en temps (ou pour changer de
          téléphone). Les clés API ne sont jamais incluses dans l'export.
        </p>
        <div className="row gap wrap">
          <button
            className="btn soft small"
            onClick={async () =>
              download(`wallet-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await exportAll()), "application/json")
            }
          >
            <Icon name="download" size={16} /> Exporter
          </button>
          <button className="btn soft small" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={16} /> Restaurer
          </button>
          <button className="btn soft small" onClick={exportCsv}>
            CSV (tableur)
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f || !confirm("Remplacer toutes les données actuelles par cette sauvegarde ?")) return;
            try {
              await importAll(JSON.parse(await f.text()));
              toast("✓ Données restaurées");
            } catch (err) {
              toast(err instanceof Error ? err.message : "Fichier invalide");
            }
          }}
        />
      </section>
      <section className="card">
        <h3>Lien de configuration</h3>
        <p className="muted small">Colle ici un lien de configuration reçu (salaire, congé prévu…). Rien n'est appliqué sans ta confirmation.</p>
        <div className="row gap">
          <input className="grow" value={cfgLink} onChange={(e) => setCfgLink(e.target.value)} placeholder="https://…#config=…" />
          <button
            className="btn soft small"
            onClick={() => {
              if (!openConfigFromText(cfgLink)) toast("Ce n'est pas un lien de configuration");
              setCfgLink("");
            }}
          >
            Ouvrir
          </button>
        </div>
      </section>

      <p className="hint center">Wallet · application personnelle · données locales</p>

      {spaceOpen && <SpaceEditor space={editSpace} open onClose={() => setSpaceOpen(false)} />}
    </div>
  );

  async function deleteCat(c: Category) {
    const n = await db.transactions.where("categoryId").equals(c.id).count();
    if (!confirm(n ? `Supprimer « ${c.name} » ? ${n} opérations passeront en « Autre ».` : `Supprimer « ${c.name} » ?`)) return;
    await db.transactions.where("categoryId").equals(c.id).modify({ categoryId: "other" });
    await db.categories.delete(c.id);
  }

  async function exportCsv() {
    const txs = await db.transactions.orderBy("date").toArray();
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const spName = new Map(spaces.map((s) => [s.id, s.name]));
    const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = [
      ["Date", "Espace", "Type", "Libellé", "Catégorie", "Montant", "Devise", "Note"].join(";"),
      ...txs.map((t) =>
        [t.date, q(spName.get(t.spaceId)), t.kind === "expense" ? "Dépense" : "Revenu", q(t.label), q(catName.get(t.categoryId)), String(t.kind === "expense" ? -t.amount : t.amount).replace(".", ","), t.currency, q(t.note)].join(";"),
      ),
    ];
    download("wallet-operations.csv", "﻿" + rows.join("\n"), "text/csv");
  }
}

import { DEFAULT_CATEGORIES } from "../categories";
const DEFAULT_IDS = new Set(DEFAULT_CATEGORIES.map((c) => c.id));
