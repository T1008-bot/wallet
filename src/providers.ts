// Connecteurs vers les fournisseurs d'IA. Une seule interface : envoyer une consigne, du texte et des images,
// recevoir un objet JSON conforme à un schéma Zod. Chaque appel part directement du navigateur vers le fournisseur
// avec la clé de l'utilisateur, stockée uniquement sur son appareil.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { ProviderId, Settings } from "./types";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  short: string;
  /** modèle proposé si l'utilisateur n'a rien choisi (modifiable) */
  defaultModel: string;
  keyUrl: string;
  keyHint: string;
  /** l'utilisateur doit taper le nom du modèle / déploiement */
  manualModel?: boolean;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "openai",
    name: "OpenAI (ChatGPT)",
    short: "OpenAI",
    defaultModel: "gpt-5-mini",
    keyUrl: "https://platform.openai.com/api-keys",
    keyHint: "sk-…",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    short: "Gemini",
    defaultModel: "gemini-2.5-flash",
    keyUrl: "https://aistudio.google.com/apikey",
    keyHint: "AIza…",
  },
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    short: "Claude",
    defaultModel: "claude-opus-5-5",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyHint: "sk-ant-…",
  },
  {
    id: "azure",
    name: "Microsoft (Azure OpenAI · Copilot)",
    short: "Microsoft",
    defaultModel: "",
    keyUrl: "https://ai.azure.com",
    keyHint: "Clé de la ressource Azure",
    manualModel: true,
  },
];

export const providerInfo = (id: ProviderId) => PROVIDERS.find((p) => p.id === id)!;

export const activeKey = (s: Settings) => s.keys[s.provider]?.trim() || "";
export const activeModel = (s: Settings) => s.models[s.provider]?.trim() || providerInfo(s.provider).defaultModel;

/** L'IA est-elle utilisable avec les réglages actuels ? */
export function aiReady(s: Settings) {
  if (!activeKey(s)) return false;
  if (s.provider === "azure") return !!s.azureEndpoint?.trim() && !!s.models.azure?.trim();
  return true;
}

export class AiError extends Error {
  constructor(
    public kind: "no_key" | "auth" | "rate" | "network" | "refused" | "bad_output" | "model" | "other",
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

export interface StructuredRequest<T extends z.ZodType> {
  system: string;
  text: string;
  images?: { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[];
  schema: T;
  name: string;
  /** effort de réflexion demandé (utilisé par les fournisseurs qui le gèrent) */
  effort?: "low" | "medium";
}

export async function structured<T extends z.ZodType>(s: Settings, req: StructuredRequest<T>): Promise<z.infer<T>> {
  if (!aiReady(s)) throw new AiError("no_key", "NO_KEY");
  switch (s.provider) {
    case "anthropic":
      return anthropicCall(s, req);
    case "openai":
      return validate(req.schema, await openaiCall(s, req));
    case "azure":
      return validate(req.schema, await openaiCall(s, req));
    case "gemini":
      return validate(req.schema, await geminiCall(s, req));
  }
}

// ---------- Schéma JSON commun ----------
function jsonSchema(schema: z.ZodType) {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  const clean = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(clean);
    if (n && typeof n === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(n)) {
        if (k === "$schema" || k === "minimum" || k === "maximum") continue;
        out[k] = clean(v);
      }
      return out;
    }
    return n;
  };
  return clean(js) as Record<string, unknown>;
}

function validate<T extends z.ZodType>(schema: T, raw: string): z.infer<T> {
  let data: unknown;
  try {
    // certains modèles entourent le JSON de ```json … ```
    data = JSON.parse(raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
  } catch {
    throw new AiError("bad_output", "Réponse illisible, réessaie.");
  }
  const r = schema.safeParse(data);
  if (!r.success) throw new AiError("bad_output", "Réponse incomplète de l'IA, réessaie.");
  return r.data;
}

async function httpError(res: Response): Promise<AiError> {
  let msg = "";
  try {
    const j = await res.json();
    msg = j?.error?.message ?? j?.message ?? "";
  } catch {
    /* corps vide */
  }
  if (res.status === 401 || res.status === 403) return new AiError("auth", msg || "Clé refusée", res.status);
  if (res.status === 429) return new AiError("rate", msg || "Trop de requêtes", res.status);
  if (res.status === 404 || /model|deployment/i.test(msg)) return new AiError("model", msg || "Modèle introuvable", res.status);
  return new AiError("other", msg || `Erreur ${res.status}`, res.status);
}

async function send(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new AiError("network", "Pas de connexion");
  }
  if (!res.ok) throw await httpError(res);
  return res.json();
}

// ---------- OpenAI et Microsoft Azure OpenAI (même format « chat completions ») ----------
async function openaiCall(s: Settings, req: StructuredRequest<z.ZodType>) {
  const key = activeKey(s);
  const model = activeModel(s);
  const body = {
    model,
    messages: [
      { role: "system", content: req.system },
      {
        role: "user",
        content: [
          ...(req.images ?? []).map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mediaType};base64,${img.data}`, detail: "high" },
          })),
          { type: "text", text: req.text },
        ],
      },
    ],
    response_format: { type: "json_schema", json_schema: { name: req.name, strict: true, schema: jsonSchema(req.schema) } },
    max_completion_tokens: 16000,
  };

  let url: string;
  let headers: Record<string, string>;
  if (s.provider === "azure") {
    const base = (s.azureEndpoint ?? "").trim().replace(/\/+$/, "");
    url = `${base}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=2024-10-21`;
    headers = { "content-type": "application/json", "api-key": key };
  } else {
    url = "https://api.openai.com/v1/chat/completions";
    headers = { "content-type": "application/json", authorization: `Bearer ${key}` };
  }

  const j = await send(url, { method: "POST", headers, body: JSON.stringify(body) });
  const choice = j?.choices?.[0];
  if (choice?.message?.refusal) throw new AiError("refused", "La demande n'a pas pu être traitée. Essaie une saisie manuelle.");
  if (choice?.finish_reason === "content_filter") throw new AiError("refused", "Contenu bloqué par le filtre du fournisseur.");
  const text = choice?.message?.content;
  if (typeof text !== "string") throw new AiError("bad_output", "Réponse vide, réessaie.");
  return text;
}

// ---------- Google Gemini ----------
async function geminiCall(s: Settings, req: StructuredRequest<z.ZodType>) {
  const model = activeModel(s).replace(/^models\//, "");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const headers = { "content-type": "application/json", "x-goog-api-key": activeKey(s) };
  const parts = [
    ...(req.images ?? []).map((img) => ({ inline_data: { mime_type: img.mediaType, data: img.data } })),
    { text: req.text },
  ];
  const make = (withSchema: boolean) => ({
    systemInstruction: {
      parts: [
        {
          text: withSchema
            ? req.system
            : `${req.system}\n\nRéponds uniquement avec un objet JSON conforme à ce schéma :\n${JSON.stringify(jsonSchema(req.schema))}`,
        },
      ],
    },
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      ...(withSchema ? { responseJsonSchema: jsonSchema(req.schema) } : {}),
    },
  });

  let j;
  try {
    j = await send(url, { method: "POST", headers, body: JSON.stringify(make(true)) });
  } catch (e) {
    // modèle plus ancien sans prise en charge du schéma JSON : on le décrit dans la consigne
    if (e instanceof AiError && e.status === 400 && /schema/i.test(e.message)) {
      j = await send(url, { method: "POST", headers, body: JSON.stringify(make(false)) });
    } else throw e;
  }
  if (j?.promptFeedback?.blockReason) throw new AiError("refused", "Contenu bloqué par le filtre du fournisseur.");
  const cand = j?.candidates?.[0];
  if (cand?.finishReason === "SAFETY") throw new AiError("refused", "Contenu bloqué par le filtre du fournisseur.");
  const text = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new AiError("bad_output", "Réponse vide, réessaie.");
  return text;
}

// ---------- Anthropic Claude (SDK officiel) ----------
function anthropicClient(s: Settings) {
  return new Anthropic({ apiKey: activeKey(s), dangerouslyAllowBrowser: true, maxRetries: 2 });
}

async function anthropicCall<T extends z.ZodType>(s: Settings, req: StructuredRequest<T>): Promise<z.infer<T>> {
  const model = activeModel(s);
  // bascule automatique vers un autre modèle Claude si une requête est déclinée (pas disponible sur Haiku)
  const fallback = model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  try {
    const res = await anthropicClient(s).beta.messages.parse({
      model,
      ...fallback,
      max_tokens: 8000,
      system: req.system,
      output_config: { effort: req.effort ?? "low", format: betaZodOutputFormat(req.schema) },
      messages: [
        {
          role: "user",
          content: [
            ...(req.images ?? []).map(
              (img): Anthropic.Beta.BetaContentBlockParam => ({
                type: "image",
                source: { type: "base64", media_type: img.mediaType, data: img.data },
              }),
            ),
            { type: "text", text: req.text },
          ],
        },
      ],
    });
    if (res.stop_reason === "refusal") throw new AiError("refused", "La demande n'a pas pu être traitée. Essaie une saisie manuelle.");
    if (!res.parsed_output) throw new AiError("bad_output", "Réponse illisible, réessaie.");
    return res.parsed_output as z.infer<T>;
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError("auth", e.message, e.status);
    if (e instanceof Anthropic.RateLimitError) throw new AiError("rate", e.message, 429);
    if (e instanceof Anthropic.NotFoundError) throw new AiError("model", e.message, 404);
    if (e instanceof Anthropic.APIConnectionError) throw new AiError("network", e.message);
    if (e instanceof Anthropic.APIError) throw new AiError("other", e.message, e.status);
    throw e;
  }
}

// ---------- Liste des modèles disponibles avec la clé ----------
export async function listModels(s: Settings): Promise<string[]> {
  const key = activeKey(s);
  if (!key) throw new AiError("no_key", "NO_KEY");
  if (s.provider === "openai") {
    const j = await send("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${key}` } });
    return (j.data as { id: string }[])
      .map((m) => m.id)
      .filter((id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/audio|realtime|tts|transcribe|image|search|embedding|instruct|codex/.test(id))
      .sort()
      .reverse();
  }
  if (s.provider === "gemini") {
    const j = await send("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    return (j.models as { name: string; supportedGenerationMethods?: string[] }[])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /gemini/.test(m.name) && !/embedding|tts|image|live|audio/.test(m.name))
      .map((m) => m.name.replace(/^models\//, ""))
      .sort()
      .reverse();
  }
  if (s.provider === "anthropic") {
    const out: string[] = [];
    for await (const m of anthropicClient(s).models.list()) out.push(m.id);
    return out;
  }
  // Azure : pas de liste publique des déploiements avec une simple clé ; on vérifie par un petit appel.
  await structured(s, {
    system: "Réponds au format demandé.",
    text: "Test de connexion : renvoie ok = true.",
    schema: z.object({ ok: z.boolean() }),
    name: "ping",
  });
  return [s.models.azure ?? ""];
}

/** Choisit un modèle raisonnable dans la liste (le plus récent des modèles généralistes). */
export function pickDefault(provider: ProviderId, list: string[]) {
  const prefs: Record<ProviderId, RegExp[]> = {
    openai: [/^gpt-\d+(\.\d+)?-mini$/, /^gpt-\d+(\.\d+)?$/, /^gpt-4o$/],
    gemini: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-pro$/],
    anthropic: [/^claude-opus-\d/, /^claude-sonnet-\d/],
    azure: [],
  };
  for (const re of prefs[provider]) {
    const hit = list.filter((m) => re.test(m)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0];
    if (hit) return hit;
  }
  return list[0];
}
