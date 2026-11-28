import { useEffect, useRef, useState } from "react";
import { extractFromInputs, friendlyError, type ExtractedEntry } from "../ai";
import { db, learnCategory, uid } from "../db";
import { cls, money, todayISO } from "../format";
import { prepareImage, speechSupported, useDictation } from "../media";
import { nextDue } from "../planning";
import { aiReady } from "../providers";
import { guessCategory, guessSpace, parseQuick } from "../smart";
import { ALL, useApp } from "../store";
import type { Recurrence } from "../types";
import { AmountInput, CategoryPicker, Icon, Segmented, Sheet } from "./ui";

type Img = Awaited<ReturnType<typeof prepareImage>>;
type Draft = Omit<ExtractedEntry, "importance"> & { key: string; importance: 1 | 2 | 3; receipt?: string };

export function QuickAdd({ open, onClose, prefill }: { open: boolean; onClose: () => void; prefill?: string }) {
  const app = useApp();
  const { settings, categories, spaces, transactions } = app;
  const activeSpace = app.spaceId === ALL ? spaces[0]?.id ?? "perso" : app.spaceId;

  const [images, setImages] = useState<Img[]>([]);
  const [text, setText] = useState("");
  const [step, setStep] = useState<"input" | "thinking" | "review">("input");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  const dictation = useDictation((t) => setText((prev) => (prev ? prev.trimEnd() + " " : "") + t));

  useEffect(() => {
    if (open) {
      setImages([]);
      setText(prefill ?? "");
      setStep("input");
      setDrafts([]);
      setError(null);
      setSummary(null);
      setQuestion(null);
    } else dictation.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill]);

  // coller une capture (ordinateur) depuis le presse-papiers
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  async function addFiles(files: Iterable<File>) {
    setError(null);
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 5);
    try {
      const prepared = await Promise.all(list.map(prepareImage));
      setImages((prev) => [...prev, ...prepared].slice(0, 5));
    } catch {
      setError("Impossible de lire cette image.");
    }
  }

  const baseDraft = (p: Partial<Draft>): Draft => ({
    key: uid(),
    type: "transaction",
    kind: "expense",
    amount: 0,
    currency: settings.currency,
    date: todayISO(),
    label: "",
    categoryId: "other",
    spaceId: activeSpace,
    method: null,
    note: null,
    recurrence: "none",
    importance: 2,
    hasPenalty: false,
    confidence: 0.5,
    ...p,
  });

  function localDraft(): Draft {
    const q = parseQuick(text);
    const g = guessCategory(q.label, q.kind, categories, settings.learned, transactions);
    return baseDraft({
      type: q.upcoming ? "upcoming" : "transaction",
      spaceId: guessSpace(text, spaces) ?? activeSpace,
      kind: q.kind,
      amount: q.amount ?? 0,
      currency: q.currency ?? settings.currency,
      date: q.date,
      label: q.label,
      categoryId: g.categoryId,
      confidence: g.confidence,
      receipt: images[0]?.thumb,
    });
  }

  async function analyze() {
    dictation.stop();
    setError(null);
    const hasImages = images.length > 0;
    const q = parseQuick(text);
    const short = text.trim().split(/\s+/).length <= 6;

    // Saisie express : "café 3,50" → enregistré directement
    if (!hasImages && q.amount && short && !q.upcoming) {
      const d = localDraft();
      await saveDrafts([d]);
      return;
    }
    if (!hasImages && !aiReady(settings)) {
      setDrafts([localDraft()]);
      setStep("review");
      return;
    }
    setStep("thinking");
    try {
      const res = await extractFromInputs({
        settings,
        images: images.map(({ data, mediaType }) => ({ data, mediaType })),
        voice: text,
        categories,
        spaces,
        activeSpaceId: activeSpace,
      });
      const list = res.entries.map((e) =>
        baseDraft({ ...e, importance: e.importance as 1 | 2 | 3, receipt: res.entries.length === 1 ? images[0]?.thumb : undefined }),
      );
      setDrafts(list.length ? list : [localDraft()]);
      setSummary(res.summary);
      setQuestion(res.question);
      setStep("review");
    } catch (e) {
      setError(friendlyError(e, settings));
      setDrafts([localDraft()]);
      setStep("review");
    }
  }

  async function saveDrafts(list: Draft[]) {
    const valid = list.filter((d) => d.amount > 0);
    if (!valid.length) return setError("Indique un montant.");
    let nTx = 0,
      nBill = 0;
    for (const d of valid) {
      const label = d.label.trim() || (d.kind === "income" ? "Revenu" : "Dépense");
      if (d.type === "upcoming") {
        nBill++;
        await db.bills.add({
          id: uid(),
          spaceId: d.spaceId,
          label,
          amount: d.amount,
          currency: d.currency,
          dueDate: d.date,
          categoryId: d.categoryId,
          recurrence: d.recurrence,
          importance: d.importance,
          hasPenalty: d.hasPenalty,
          remindDaysBefore: 3,
          note: d.note ?? undefined,
          createdAt: Date.now(),
        });
      } else {
        nTx++;
        await db.transactions.add({
          id: uid(),
          spaceId: d.spaceId,
          kind: d.kind,
          amount: d.amount,
          currency: d.currency,
          date: d.date,
          label,
          categoryId: d.categoryId,
          note: d.note ?? undefined,
          method: d.method ?? undefined,
          receipt: d.receipt,
          voiceNote: text.trim() || undefined,
          source: images.length || summary ? "ai" : "quick",
          confidence: d.confidence,
          createdAt: Date.now(),
        });
        if (d.recurrence !== "none") {
          // dépense récurrente : on planifie la suivante automatiquement
          const next = nextDue(d.date, d.recurrence);
          if (next)
            await db.bills.add({
              id: uid(),
              spaceId: d.spaceId,
              label,
              amount: d.amount,
              currency: d.currency,
              dueDate: next,
              categoryId: d.categoryId,
              recurrence: d.recurrence,
              importance: d.importance,
              hasPenalty: d.hasPenalty,
              remindDaysBefore: 3,
              createdAt: Date.now(),
            });
        }
      }
      learnCategory(label, d.categoryId);
    }
    const parts = [];
    if (nTx) parts.push(nTx === 1 ? `${valid.find((d) => d.type !== "upcoming")!.label || "Opération"} · ${money(valid.find((d) => d.type !== "upcoming")!.amount, valid[0].currency)}` : `${nTx} opérations`);
    if (nBill) parts.push(`${nBill} échéance${nBill > 1 ? "s" : ""} planifiée${nBill > 1 ? "s" : ""}`);
    app.toast(`✓ ${parts.join(" · ")}`);
    onClose();
  }

  const update = (key: string, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const hasInput = images.length > 0 || text.trim().length > 0;
  const quick = parseQuick(text);
  const willSaveDirect = !images.length && !!quick.amount && !quick.upcoming && text.trim().split(/\s+/).length <= 6;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={step === "review" ? "Vérifier" : "Nouvelle opération"}
      footer={
        step === "input" ? (
          <button className="btn primary block" disabled={!hasInput} onClick={analyze}>
            {willSaveDirect ? (
              <>
                <Icon name="check" size={20} /> Enregistrer {money(quick.amount!, quick.currency ?? settings.currency)}
              </>
            ) : images.length || aiReady(settings) ? (
              <>
                <Icon name="sparkles" size={20} /> Analyser et enregistrer
              </>
            ) : (
              <>Continuer</>
            )}
          </button>
        ) : step === "review" ? (
          <div className="row gap">
            <button className="btn ghost" onClick={() => setStep("input")}>
              Retour
            </button>
            <button className="btn primary grow" onClick={() => saveDrafts(drafts)}>
              <Icon name="check" size={20} /> Enregistrer{drafts.length > 1 ? ` (${drafts.length})` : ""}
            </button>
          </div>
        ) : null
      }
    >
      {step === "input" && (
        <div className="qa">
          <div className="qa-capture">
            <button className="qa-tile" onClick={() => camRef.current?.click()}>
              <Icon name="camera" size={28} />
              <span>Photo</span>
              <small>reçu, ticket</small>
            </button>
            <button className="qa-tile" onClick={() => galRef.current?.click()}>
              <Icon name="image" size={28} />
              <span>Capture</span>
              <small>virement, SMS</small>
            </button>
            <button
              className={cls("qa-tile", dictation.listening && "rec")}
              onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
            >
              <Icon name={dictation.listening ? "stop" : "mic"} size={28} />
              <span>{dictation.listening ? "J'écoute…" : "Vocal"}</span>
              <small>{dictation.listening ? "touche pour finir" : "explique"}</small>
            </button>
          </div>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
          <input ref={galRef} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />

          {images.length > 0 && (
            <div className="qa-thumbs">
              {images.map((img, i) => (
                <div key={i} className="qa-thumb">
                  <img src={img.thumb} alt="" />
                  <button onClick={() => setImages((xs) => xs.filter((_, j) => j !== i))} aria-label="Retirer">
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className={cls("qa-text", dictation.listening && "live")}>
            <textarea
              value={text + (dictation.interim ? (text ? " " : "") + dictation.interim : "")}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                images.length
                  ? "Explique si besoin : « loyer de novembre pour l'appart », « c'est pour le projet travaux »…"
                  : "Tape ou dicte : « café 3,50 », « 45 € essence hier », « facture EDF 82 € à payer avant le 15 »"
              }
              rows={3}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && hasInput) {
                  e.preventDefault();
                  analyze();
                }
              }}
              autoFocus={!("ontouchstart" in window)}
            />
          </div>
          {dictation.error && <p className="hint warn">{dictation.error}</p>}
          {!speechSupported && <p className="hint">Astuce : utilise le micro de ton clavier pour dicter.</p>}
          {images.length > 0 && !aiReady(settings) && (
            <p className="hint warn">
              La lecture automatique des photos demande un fournisseur d'IA configuré (Réglages). Sans clé, tu complètes à la main.
            </p>
          )}
          {error && <p className="hint warn">{error}</p>}
        </div>
      )}

      {step === "thinking" && (
        <div className="thinking">
          <div className="thinking-orb" />
          <p>Lecture du document et de ton explication…</p>
          {images[0] && <img src={images[0].thumb} alt="" className="thinking-img" />}
        </div>
      )}

      {step === "review" && (
        <div className="review">
          {summary && (
            <div className="ai-summary">
              <Icon name="sparkles" size={18} /> {summary}
            </div>
          )}
          {question && <div className="hint warn">❓ {question}</div>}
          {error && <p className="hint warn">{error}</p>}
          {drafts.map((d) => (
            <DraftCard
              key={d.key}
              d={d}
              onChange={(p) => update(d.key, p)}
              onRemove={drafts.length > 1 ? () => setDrafts((ds) => ds.filter((x) => x.key !== d.key)) : undefined}
            />
          ))}
        </div>
      )}
    </Sheet>
  );
}

function DraftCard({ d, onChange, onRemove }: { d: Draft; onChange: (p: Partial<Draft>) => void; onRemove?: () => void }) {
    const { categories, spaces } = useApp();
    const mode = d.type === "upcoming" ? "upcoming" : d.kind;
    return (
      <div className="draft">
        <div className="row between">
          <Segmented
            value={mode}
            options={[
              { value: "expense", label: "Dépense" },
              { value: "income", label: "Revenu" },
              { value: "upcoming", label: "À payer" },
            ]}
            onChange={(v) =>
              onChange(
                v === "upcoming"
                  ? { type: "upcoming", kind: "expense" }
                  : {
                      type: "transaction",
                      kind: v,
                      categoryId:
                        categories.find((c) => c.id === d.categoryId)?.kind === v ? d.categoryId : v === "income" ? "income_other" : "other",
                    },
              )
            }
          />
          {onRemove && (
            <button className="icon-btn" onClick={onRemove} aria-label="Retirer">
              <Icon name="trash" size={18} />
            </button>
          )}
        </div>
        <div className="amount-input">
          <AmountInput value={d.amount} onChange={(amount) => onChange({ amount })} />
          <input className="cur" value={d.currency} maxLength={3} onChange={(e) => onChange({ currency: e.target.value.toUpperCase() })} />
        </div>
        {d.confidence < 0.5 && <p className="hint warn">Vérifie ce montant, la lecture était incertaine.</p>}
        <label className="field">
          <span>Libellé</span>
          <input value={d.label} onChange={(e) => onChange({ label: e.target.value })} placeholder="Ex. Carrefour, Loyer…" />
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>{d.type === "upcoming" ? "Échéance" : "Date"}</span>
            <input type="date" value={d.date} onChange={(e) => onChange({ date: e.target.value })} />
          </label>
          <label className="field grow">
            <span>Espace</span>
            <select value={d.spaceId} onChange={(e) => onChange({ spaceId: e.target.value })}>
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
        <div className="field">
          <span>Catégorie</span>
          <CategoryPicker categories={categories} kind={d.kind} value={d.categoryId} onChange={(id) => onChange({ categoryId: id })} />
        </div>
        {d.kind === "expense" && (
          <div className="row gap wrap">
            <label className="field grow">
              <span>Récurrence</span>
              <select value={d.recurrence} onChange={(e) => onChange({ recurrence: e.target.value as Recurrence })}>
                <option value="none">Ponctuelle</option>
                <option value="weekly">Chaque semaine</option>
                <option value="monthly">Chaque mois</option>
                <option value="quarterly">Chaque trimestre</option>
                <option value="yearly">Chaque année</option>
              </select>
            </label>
            {d.type === "upcoming" && (
              <label className="field grow">
                <span>Importance</span>
                <select value={d.importance} onChange={(e) => onChange({ importance: +e.target.value as 1 | 2 | 3 })}>
                  <option value={3}>Vitale</option>
                  <option value={2}>Normale</option>
                  <option value={1}>Peut attendre</option>
                </select>
              </label>
            )}
          </div>
        )}
        {d.note && <p className="hint">📝 {d.note}</p>}
      </div>
    );
  }
