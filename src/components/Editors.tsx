import { useEffect, useState } from "react";
import { db, learnCategory, uid } from "../db";
import { money, todayISO } from "../format";
import { PALETTE, SPACE_EMOJIS } from "../categories";
import { useApp } from "../store";
import type { Bill, Recurrence, Space, Transaction } from "../types";
import { AmountInput, CategoryPicker, Icon, Segmented, Sheet } from "./ui";
import { cls } from "../format";

export function TxEditor({ tx, onClose }: { tx: Transaction | null; onClose: () => void }) {
  const { categories, spaces, toast } = useApp();
  const [t, setT] = useState<Transaction | null>(tx);
  useEffect(() => setT(tx), [tx]);
  if (!t) return null;
  const set = (p: Partial<Transaction>) => setT({ ...t, ...p });

  async function save() {
    if (!t || t.amount <= 0) return;
    if (tx && tx.categoryId !== t.categoryId) learnCategory(t.label, t.categoryId); // apprend la correction
    await db.transactions.put(t);
    toast("✓ Modifié");
    onClose();
  }
  async function remove() {
    if (!t || !confirm("Supprimer cette opération ?")) return;
    await db.transaction("rw", db.transactions, db.loans, async () => {
      await db.transactions.delete(t.id);
      // la retenue de ce salaire ne compte plus dans le remboursement du prêt
      if (t.salary?.loanId) {
        const loan = await db.loans.get(t.salary.loanId);
        if (loan) await db.loans.update(loan.id, { payments: loan.payments.filter((p) => p.txId !== t.id) });
      }
    });
    toast("Opération supprimée");
    onClose();
  }

  return (
    <Sheet
      open={!!tx}
      onClose={onClose}
      title="Opération"
      footer={
        <div className="row gap">
          <button className="btn ghost danger" onClick={remove}>
            <Icon name="trash" size={18} />
          </button>
          <button className="btn primary grow" onClick={save}>
            Enregistrer
          </button>
        </div>
      }
    >
      <div className="draft flat">
        <Segmented
          value={t.kind}
          options={[
            { value: "expense", label: "Dépense" },
            { value: "income", label: "Revenu" },
          ]}
          onChange={(kind) => set({ kind, categoryId: kind === "income" ? "income_other" : "other" })}
        />
        <div className="amount-input">
          <AmountInput value={t.amount} onChange={(amount) => set({ amount })} />
          <input className="cur" value={t.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
        </div>
        <label className="field">
          <span>Libellé</span>
          <input value={t.label} onChange={(e) => set({ label: e.target.value })} />
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>Date</span>
            <input type="date" value={t.date} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="field grow">
            <span>Espace</span>
            <select value={t.spaceId} onChange={(e) => set({ spaceId: e.target.value })}>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.emoji} {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field">
          <span>Catégorie</span>
          <CategoryPicker categories={categories} kind={t.kind} value={t.categoryId} onChange={(categoryId) => set({ categoryId })} />
        </div>
        <label className="field">
          <span>Note</span>
          <input value={t.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} placeholder="Optionnel" />
        </label>
        {t.salary && (
          <div className="salary-detail">
            <div className="row between">
              <span>Salaire{t.salary.month ? ` de ${t.salary.month}` : ""}</span>
              <b>{money(t.salary.base, t.currency)}</b>
            </div>
            {t.salary.retenue ? (
              <div className="row between">
                <span>{t.salary.retenueNote || "Retenue"}</span>
                <b className="bad">−{money(t.salary.retenue, t.currency)}</b>
              </div>
            ) : null}
            {t.salary.conge ? (
              <div className="row between">
                <span>Indemnité de congé{t.salary.congeMonth ? ` (salaire de ${t.salary.congeMonth})` : ""}</span>
                <b className="pos">+{money(t.salary.conge, t.currency)}</b>
              </div>
            ) : null}
            {t.salary.bonus ? (
              <div className="row between">
                <span>Bonus</span>
                <b className="pos">+{money(t.salary.bonus, t.currency)}</b>
              </div>
            ) : null}
          </div>
        )}
        {t.voiceNote && <p className="hint">🎙️ « {t.voiceNote} »</p>}
        {t.receipt && <img className="receipt" src={t.receipt} alt="Justificatif" />}
      </div>
    </Sheet>
  );
}

export function BillEditor({ bill, open, onClose }: { bill?: Bill; open: boolean; onClose: () => void }) {
  const { categories, spaces, spaceId, settings, toast } = useApp();
  const blank = (): Bill => ({
    id: uid(),
    spaceId: spaces.find((s) => s.id === spaceId)?.id ?? spaces[0]?.id ?? "perso",
    label: "",
    amount: 0,
    currency: settings.currency,
    dueDate: todayISO(),
    categoryId: "bills",
    recurrence: "monthly",
    importance: 2,
    hasPenalty: false,
    remindDaysBefore: 3,
    createdAt: Date.now(),
  });
  const [b, setB] = useState<Bill>(() => bill ?? blank());
  const set = (p: Partial<Bill>) => setB({ ...b, ...p });

  async function save() {
    if (b.amount <= 0 || !b.label.trim()) return toast("Indique un libellé et un montant");
    await db.bills.put({ ...b, done: false });
    toast(bill ? "✓ Échéance modifiée" : "✓ Échéance planifiée");
    onClose();
  }
  async function remove() {
    if (!bill || !confirm("Supprimer cette échéance ?")) return;
    await db.bills.delete(bill.id);
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={bill ? "Échéance" : "Planifier une dépense"}
      footer={
        <div className="row gap">
          {bill && (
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
        <div className="amount-input">
          <AmountInput value={b.amount} onChange={(amount) => set({ amount })} />
          <input className="cur" value={b.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
        </div>
        <label className="field">
          <span>Quoi ?</span>
          <input value={b.label} onChange={(e) => set({ label: e.target.value })} placeholder="Loyer, assurance auto, acompte artisan…" />
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>Échéance</span>
            <input type="date" value={b.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
          </label>
          <label className="field grow">
            <span>Répétition</span>
            <select value={b.recurrence} onChange={(e) => set({ recurrence: e.target.value as Recurrence })}>
              <option value="none">Une fois</option>
              <option value="weekly">Chaque semaine</option>
              <option value="monthly">Chaque mois</option>
              <option value="quarterly">Chaque trimestre</option>
              <option value="yearly">Chaque année</option>
            </select>
          </label>
        </div>
        <div className="field">
          <span>Importance</span>
          <Segmented
            value={String(b.importance) as "1" | "2" | "3"}
            options={[
              { value: "3", label: "Vitale" },
              { value: "2", label: "Normale" },
              { value: "1", label: "Peut attendre" },
            ]}
            onChange={(v) => set({ importance: +v as 1 | 2 | 3 })}
          />
        </div>
        <label className="toggle">
          <input type="checkbox" checked={!!b.hasPenalty} onChange={(e) => set({ hasPenalty: e.target.checked })} />
          <span>Pénalités ou coupure en cas de retard</span>
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>Me rappeler</span>
            <select value={b.remindDaysBefore} onChange={(e) => set({ remindDaysBefore: +e.target.value })}>
              {[0, 1, 2, 3, 5, 7, 14].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "Le jour même" : `${n} jour${n > 1 ? "s" : ""} avant`}
                </option>
              ))}
            </select>
          </label>
          <label className="field grow">
            <span>Espace</span>
            <select value={b.spaceId} onChange={(e) => set({ spaceId: e.target.value })}>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.emoji} {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field">
          <span>Catégorie</span>
          <CategoryPicker categories={categories} kind="expense" value={b.categoryId} onChange={(categoryId) => set({ categoryId })} />
        </div>
        <label className="field">
          <span>Note</span>
          <input value={b.note ?? ""} onChange={(e) => set({ note: e.target.value || undefined })} placeholder="Référence, IBAN, contact…" />
        </label>
      </div>
    </Sheet>
  );
}

export function SpaceEditor({ space, open, onClose }: { space?: Space; open: boolean; onClose: () => void }) {
  const { spaces, setSpaceId, toast, settings } = useApp();
  const blank = (): Space => ({
    id: uid(),
    name: "",
    emoji: "🏗️",
    color: PALETTE[spaces.length % PALETTE.length],
    budgetMode: "total",
    createdAt: Date.now(),
    order: spaces.length,
  });
  const [s, setS] = useState<Space>(() => space ?? blank());
  const set = (p: Partial<Space>) => setS({ ...s, ...p });

  async function save() {
    if (!s.name.trim()) return toast("Donne un nom à l'espace");
    await db.spaces.put(s);
    if (!space) setSpaceId(s.id);
    toast(space ? "✓ Espace modifié" : `✓ Espace « ${s.name} » créé`);
    onClose();
  }
  async function remove() {
    if (!space || space.id === "perso") return;
    const n = await db.transactions.where("spaceId").equals(space.id).count();
    if (!confirm(n ? `Supprimer « ${space.name} » et ses ${n} opérations ?` : `Supprimer « ${space.name} » ?`)) return;
    await db.transaction("rw", db.spaces, db.transactions, db.bills, async () => {
      await db.transactions.where("spaceId").equals(space.id).delete();
      await db.bills.where("spaceId").equals(space.id).delete();
      await db.spaces.delete(space.id);
    });
    setSpaceId("perso");
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={space ? "Modifier l'espace" : "Nouvel espace"}
      footer={
        <div className="row gap">
          {space && space.id !== "perso" && (
            <button className="btn ghost danger" onClick={remove}>
              <Icon name="trash" size={18} />
            </button>
          )}
          <button className="btn primary grow" onClick={save}>
            {space ? "Enregistrer" : "Créer l'espace"}
          </button>
        </div>
      }
    >
      <div className="draft flat">
        <p className="hint">Un espace = un volet séparé : le quotidien, un chantier, un voyage, un mariage, les dépenses pour les parents…</p>
        <label className="field">
          <span>Nom</span>
          <input value={s.name} onChange={(e) => set({ name: e.target.value })} placeholder="Travaux maison, Voyage Japon…" autoFocus />
        </label>
        <div className="field">
          <span>Icône</span>
          <div className="emoji-row">
            {SPACE_EMOJIS.map((e) => (
              <button type="button" key={e} className={cls("emoji-btn", s.emoji === e && "on")} onClick={() => set({ emoji: e })}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Couleur</span>
          <div className="emoji-row">
            {PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                className={cls("swatch", s.color === c && "on")}
                style={{ background: c }}
                onClick={() => set({ color: c })}
                aria-label={c}
              />
            ))}
          </div>
        </div>
        <div className="field">
          <span>Budget</span>
          <Segmented
            value={s.budgetMode ?? "monthly"}
            options={[
              { value: "monthly", label: "Par mois" },
              { value: "total", label: "Enveloppe totale (projet)" },
            ]}
            onChange={(budgetMode) => set({ budgetMode })}
          />
          <div className="amount-input small">
            <AmountInput value={s.budget ?? 0} onChange={(n) => set({ budget: n || undefined })} />
            <span className="cur">{settings.currency}</span>
          </div>
        </div>
        {space && (
          <label className="toggle">
            <input type="checkbox" checked={!!s.archived} onChange={(e) => set({ archived: e.target.checked })} />
            <span>Archiver (projet terminé)</span>
          </label>
        )}
      </div>
    </Sheet>
  );
}
