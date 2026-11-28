// Intelligence Claude : lecture de captures/photos + vocal, et analyse des dépenses.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { todayISO } from "./format";
import type { Category, Settings, Space } from "./types";

export const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — le plus précis" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — rapide, moins cher" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — très économique" },
];

function client(settings: Settings) {
  if (!settings.apiKey) throw new Error("NO_KEY");
  // Clé personnelle stockée uniquement sur cet appareil ; appel direct navigateur → API Anthropic.
  return new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

/** Paramètres communs : bascule automatique vers un autre modèle si une requête est déclinée. */
function common(settings: Settings) {
  const fallback = settings.model.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  return { model: settings.model, ...fallback };
}

const Entry = z.object({
  type: z.enum(["transaction", "upcoming"]).describe(
    "transaction = paiement déjà effectué/reçu ; upcoming = échéance à payer plus tard (facture à venir, rappel, devis à régler)",
  ),
  kind: z.enum(["expense", "income"]),
  amount: z.number().describe("Montant positif, dans la devise indiquée"),
  currency: z.string().describe("Code ISO 4217, ex. EUR, USD, XOF, MAD"),
  date: z.string().describe("YYYY-MM-DD : date de l'opération, ou date d'échéance si upcoming"),
  label: z.string().describe("Libellé court et propre : nom du marchand, du bénéficiaire ou de l'objet (max 40 caractères)"),
  categoryId: z.string().describe("Un id de la liste des catégories"),
  spaceId: z.string().describe("Un id de la liste des espaces"),
  method: z.string().nullable().describe("virement, carte, espèces, prélèvement, chèque, mobile money… ou null"),
  note: z.string().nullable().describe("Précisions utiles tirées du vocal ou du document (référence, motif), ou null"),
  recurrence: z.enum(["none", "weekly", "monthly", "quarterly", "yearly"]),
  importance: z.number().int().describe("Pour upcoming : 1 faible, 2 normale, 3 vitale (loyer, impôts, santé, crédit)"),
  hasPenalty: z.boolean().describe("Un retard entraînerait des pénalités/coupure"),
  confidence: z.number().describe("0 à 1 : confiance dans la lecture du montant et de la catégorie"),
});

const Extraction = z.object({
  entries: z.array(Entry),
  summary: z.string().describe("Une phrase en français résumant ce qui a été compris"),
  question: z.string().nullable().describe("Si une info essentielle manque ou est ambiguë, une question courte ; sinon null"),
});

export type ExtractedEntry = z.infer<typeof Entry>;
export type ExtractionResult = z.infer<typeof Extraction>;

const SYSTEM_EXTRACT = `Tu es l'assistant d'une application personnelle de gestion de dépenses, en français.
On te donne une ou plusieurs images (capture de virement bancaire, reçu, ticket, facture, relevé, SMS de paiement mobile) et/ou une explication dictée à la voix.
Ta tâche : produire les opérations à enregistrer.

Règles :
- Le vocal de l'utilisateur prime sur l'image pour le motif, la catégorie et l'espace (« c'est pour le chantier », « mets ça dans le projet mariage »).
- Une capture de virement émis = dépense ; un virement reçu = revenu. Montant toujours positif.
- Si l'image liste plusieurs opérations (relevé), crée une entrée par opération pertinente.
- Si l'utilisateur parle d'un paiement à faire plus tard (« je dois payer… avant le 15 », facture non encore réglée), type = upcoming et date = échéance.
- Les dates relatives (« hier », « lundi dernier ») se calculent depuis la date du jour fournie. Sans date visible, utilise la date du jour.
- Libellé : court, lisible, sans numéros de transaction (ex. « Loyer octobre », « Carrefour », « Virement à Maman »).
- Choisis categoryId et spaceId uniquement parmi les ids fournis. En cas de doute sur l'espace, prends l'espace actif.
- N'invente pas de montant : s'il est illisible et non dicté, mets 0, confidence basse, et pose une question.`;

export async function extractFromInputs(opts: {
  settings: Settings;
  images: { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[];
  voice: string;
  categories: Category[];
  spaces: Space[];
  activeSpaceId: string;
}): Promise<ExtractionResult> {
  const { settings, images, voice, categories, spaces, activeSpaceId } = opts;
  const context = {
    today: todayISO(),
    defaultCurrency: settings.currency,
    activeSpaceId,
    spaces: spaces.filter((s) => !s.archived).map((s) => ({ id: s.id, name: s.name })),
    categories: categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
  };

  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...images.map(
      (img): Anthropic.Beta.BetaContentBlockParam => ({
        type: "image",
        source: { type: "base64", media_type: img.mediaType, data: img.data },
      }),
    ),
    {
      type: "text",
      text: `Contexte : ${JSON.stringify(context)}\n\nExplication de l'utilisateur : ${voice.trim() || "(aucune — déduis tout de l'image)"}`,
    },
  ];

  const res = await client(settings).beta.messages.parse({
    ...common(settings),
    max_tokens: 8000,
    system: SYSTEM_EXTRACT,
    output_config: { effort: "low", format: betaZodOutputFormat(Extraction) },
    messages: [{ role: "user", content }],
  });

  if (res.stop_reason === "refusal") throw new Error("La demande n'a pas pu être traitée. Essaie une saisie manuelle.");
  if (!res.parsed_output) throw new Error("Réponse illisible, réessaie.");

  const catIds = new Set(categories.map((c) => c.id));
  const spaceIds = new Set(spaces.map((s) => s.id));
  res.parsed_output.entries = res.parsed_output.entries.map((e) => ({
    ...e,
    amount: Math.abs(e.amount),
    categoryId: catIds.has(e.categoryId) ? e.categoryId : e.kind === "income" ? "income_other" : "other",
    spaceId: spaceIds.has(e.spaceId) ? e.spaceId : activeSpaceId,
    importance: Math.min(3, Math.max(1, Math.round(e.importance))) as 1 | 2 | 3,
  }));
  return res.parsed_output;
}

const Insights = z.object({
  headline: z.string().describe("Une phrase d'accroche qui résume le mois (max 90 caractères)"),
  insights: z.array(
    z.object({
      emoji: z.string(),
      title: z.string(),
      body: z.string().describe("2 phrases max, concrètes, chiffrées"),
      tone: z.enum(["good", "neutral", "warning"]),
    }),
  ),
  priorities: z
    .array(z.object({ billId: z.string(), reason: z.string() }))
    .describe("Échéances à régler en priorité, dans l'ordre, avec une raison courte"),
});
export type InsightsResult = z.infer<typeof Insights>;

export async function analyzeSpending(settings: Settings, summary: unknown): Promise<InsightsResult> {
  const res = await client(settings).beta.messages.parse({
    ...common(settings),
    max_tokens: 8000,
    system: `Tu es un conseiller budgétaire bienveillant, précis et concis, qui écrit en français.
On te donne un résumé chiffré des dépenses d'un espace (mois courant vs précédents, catégories, échéances à venir, revenus).
Produis 3 à 6 constats utiles : évolutions marquantes, catégories qui dérapent, dépenses récurrentes à surveiller, marge restante, risque de découvert vs échéances, une piste d'économie réaliste.
Classe aussi les échéances à venir par priorité (pénalités, caractère vital, date, montant vs trésorerie).
Pas de morale, pas de généralités : appuie-toi sur les chiffres fournis.`,
    output_config: { effort: "medium", format: betaZodOutputFormat(Insights) },
    messages: [{ role: "user", content: JSON.stringify(summary) }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("Analyse indisponible pour le moment.");
  return res.parsed_output;
}

export function friendlyError(e: unknown): string {
  if (e instanceof Error && e.message === "NO_KEY") return "Ajoute ta clé API Claude dans Réglages pour activer la lecture intelligente.";
  if (e instanceof Anthropic.AuthenticationError) return "Clé API invalide. Vérifie-la dans Réglages.";
  if (e instanceof Anthropic.RateLimitError) return "Trop de requêtes, réessaie dans un instant.";
  if (e instanceof Anthropic.APIConnectionError) return "Pas de connexion. Tu peux saisir manuellement, c'est enregistré hors-ligne.";
  if (e instanceof Anthropic.APIError) return `Erreur du service IA (${e.status ?? "?"}).`;
  return e instanceof Error ? e.message : "Erreur inattendue.";
}
