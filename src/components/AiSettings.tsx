import { useEffect, useState } from "react";
import { friendlyError } from "../ai";
import { updateSettings } from "../db";
import { cls } from "../format";
import { activeModel, aiReady, listModels, pickDefault, PROVIDERS, providerInfo } from "../providers";
import { useApp } from "../store";
import type { ProviderId } from "../types";
import { Icon } from "./ui";

export function AiSettings() {
  const { settings, toast } = useApp();
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [key, setKey] = useState(settings.keys[settings.provider] ?? "");
  const [model, setModel] = useState(settings.models[settings.provider] ?? "");
  const [endpoint, setEndpoint] = useState(settings.azureEndpoint ?? "");
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const info = providerInfo(provider);

  // changer d'onglet fournisseur recharge ses propres valeurs
  useEffect(() => {
    setKey(settings.keys[provider] ?? "");
    setModel(settings.models[provider] ?? "");
    setModels([]);
    setStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider]);

  const draft = () => ({
    ...settings,
    provider,
    keys: { ...settings.keys, [provider]: key.trim() || undefined },
    models: { ...settings.models, [provider]: model.trim() || undefined },
    azureEndpoint: endpoint.trim() || undefined,
  });

  async function save(silent = false) {
    const d = draft();
    await updateSettings({ provider: d.provider, keys: d.keys, models: d.models, azureEndpoint: d.azureEndpoint });
    if (!silent) toast(`✓ ${info.short} enregistré comme fournisseur actif`);
  }

  async function test() {
    setBusy(true);
    setStatus(null);
    try {
      const d = draft();
      const list = await listModels(d);
      if (provider !== "azure") {
        setModels(list);
        const chosen = model.trim() && list.includes(model.trim()) ? model.trim() : pickDefault(provider, list) ?? "";
        setModel(chosen);
        await updateSettings({
          provider,
          keys: d.keys,
          models: { ...d.models, [provider]: chosen || undefined },
          azureEndpoint: d.azureEndpoint,
        });
        setStatus({ ok: true, msg: `Connexion réussie · ${list.length} modèles disponibles · « ${chosen} » sélectionné` });
      } else {
        await save(true);
        setStatus({ ok: true, msg: "Connexion réussie au déploiement Azure" });
      }
    } catch (e) {
      setStatus({ ok: false, msg: friendlyError(e, draft()) });
    } finally {
      setBusy(false);
    }
  }

  const isActive = settings.provider === provider && aiReady(settings);

  return (
    <section className="card">
      <h3>
        <Icon name="sparkles" size={18} /> Intelligence artificielle
      </h3>
      <p className="muted small">
        Lecture des photos et captures, compréhension du vocal, conseils. Choisis ton fournisseur : chaque personne utilise <b>sa propre
        clé</b>, gardée uniquement sur cet appareil et jamais exportée.
      </p>

      <div className="provider-grid">
        {PROVIDERS.map((p) => (
          <button key={p.id} type="button" className={cls("provider", provider === p.id && "on")} onClick={() => setProvider(p.id)}>
            <b>{p.short}</b>
            {settings.provider === p.id && aiReady(settings) && <span className="dot" title="Actif" />}
            {settings.keys[p.id] && settings.provider !== p.id && <small>clé enregistrée</small>}
          </button>
        ))}
      </div>

      <p className="small muted">
        <b>{info.name}</b> — clé à créer sur{" "}
        <a href={info.keyUrl} target="_blank" rel="noreferrer">
          {info.keyUrl.replace("https://", "")}
        </a>
        {provider === "azure" && (
          <>
            . Copilot (grand public) n'a pas d'accès API : chez Microsoft, on passe par un déploiement Azure OpenAI (ou Azure AI
            Foundry). Il faut l'adresse de la ressource, sa clé et le nom du déploiement.
          </>
        )}
      </p>

      {provider === "azure" && (
        <label className="field">
          <span>Adresse de la ressource</span>
          <input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="https://ma-ressource.openai.azure.com" />
        </label>
      )}
      <label className="field">
        <span>Clé API</span>
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={info.keyHint} autoComplete="off" />
      </label>
      <label className="field">
        <span>{provider === "azure" ? "Nom du déploiement" : "Modèle"}</span>
        {models.length > 0 ? (
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        ) : (
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={info.manualModel ? "ex. mon-deploiement-gpt" : `${info.defaultModel} (par défaut)`}
          />
        )}
      </label>
      {!info.manualModel && models.length === 0 && <p className="hint">« Tester la connexion » affiche la liste des modèles de ton compte.</p>}
      {status && <p className={cls("hint", status.ok ? "ok" : "warn")}>{status.msg}</p>}
      <div className="row gap wrap">
        <button className="btn primary small" disabled={!key.trim() || busy} onClick={test}>
          {busy ? "Test en cours…" : "Tester la connexion"}
        </button>
        <button className="btn soft small" disabled={!key.trim() || busy} onClick={() => save()}>
          Enregistrer{settings.provider !== provider ? " et activer" : ""}
        </button>
        {isActive && <span className="pill good">Actif · {activeModel(settings)}</span>}
      </div>
    </section>
  );
}
