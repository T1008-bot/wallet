// Intelligence : lecture de captures/photos + vocal, et analyse des dépenses — quel que soit le fournisseur choisi.
import { z } from "zod";
import { todayISO } from "./format";
import { AiError, providerInfo, structured } from "./providers";
import type { Category, Settings, Space } from "./types";

const Entry = z.object({
  type: z.enum(["transaction", "upcoming"]).describe(
    "transaction = paiement déjà effectué/reçu ; upcoming = échéance à payer plus tard (facture à venir, rappel, devis à régler)",
  ),
  kind: z.enum(["expense", "income"]),
  amount: z.number().describe("Montant positif, dans la devise indiquée"),
  currency: z.string().describe("Code ISO 4217, ex. EUR, USD, MRU (ouguiya, souvent noté UM), XOF, MAD"),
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

  const out = await structured(settings, {
    system: SYSTEM_EXTRACT,
    text: `Contexte : ${JSON.stringify(context)}\n\nExplication de l'utilisateur : ${voice.trim() || "(aucune — déduis tout de l'image)"}`,
    images,
    schema: Extraction,
    name: "operations",
    effort: "low",
  });

  const catIds = new Set(categories.map((c) => c.id));
  const spaceIds = new Set(spaces.map((s) => s.id));
  out.entries = out.entries.map((e) => ({
    ...e,
    amount: Math.abs(e.amount),
    currency: (e.currency || settings.currency).toUpperCase().slice(0, 3),
    date: /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : todayISO(),
    categoryId: catIds.has(e.categoryId) ? e.categoryId : e.kind === "income" ? "income_other" : "other",
    spaceId: spaceIds.has(e.spaceId) ? e.spaceId : activeSpaceId,
    importance: Math.min(3, Math.max(1, Math.round(e.importance))) as 1 | 2 | 3,
    confidence: Math.min(1, Math.max(0, e.confidence)),
  }));
  return out;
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
  return structured(settings, {
    system: `Tu es un conseiller budgétaire bienveillant, précis et concis, qui écrit en français.
On te donne un résumé chiffré des dépenses d'un espace (mois courant vs précédents, catégories, échéances à venir, revenus).
Produis 3 à 6 constats utiles : évolutions marquantes, catégories qui dérapent, dépenses récurrentes à surveiller, marge restante, risque de découvert vs échéances, une piste d'économie réaliste.
Classe aussi les échéances à venir par priorité (pénalités, caractère vital, date, montant vs trésorerie).
Pas de morale, pas de généralités : appuie-toi sur les chiffres fournis.`,
    text: JSON.stringify(summary),
    schema: Insights,
    name: "analyse",
    effort: "medium",
  });
}

export function friendlyError(e: unknown, s?: Settings): string {
  const who = s ? providerInfo(s.provider).short : "le fournisseur";
  if (e instanceof AiError) {
    switch (e.kind) {
      case "no_key":
        return "Configure un fournisseur d'IA (clé API) dans Réglages pour activer la lecture intelligente.";
      case "auth":
        return `Clé refusée par ${who}. Vérifie-la dans Réglages.`;
      case "rate":
        return `${who} limite les requêtes (quota ou crédit épuisé). Réessaie plus tard.`;
      case "network":
        return "Pas de connexion. Tu peux saisir manuellement, c'est enregistré hors-ligne.";
      case "model":
        return `Modèle indisponible chez ${who}. Choisis-en un autre dans Réglages.`;
      default:
        return e.message;
    }
  }
  return e instanceof Error ? e.message : "Erreur inattendue.";
}
