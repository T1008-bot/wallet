# Wallet — gestion de dépenses intelligente

Application personnelle (PWA, installable sur téléphone) pour suivre ses dépenses par **espaces** (Personnel, projets…), avec une saisie ultra-simple : **une capture + un vocal**, et la dépense est lue, remplie et catégorisée.

## Fonctionnalités

**Saisie (bouton ＋)**
- 📸 **Photo / capture** : reçu, ticket, capture de virement bancaire, SMS de paiement, relevé (plusieurs opérations détectées d'un coup).
- 🎙️ **Vocal** : « c'est le loyer de novembre », « mets ça dans le projet travaux », « facture EDF à payer avant le 15 ». L'explication orale prime sur l'image.
- ⚡ **Saisie express** sans IA : `café 3,50` + Entrée → enregistré. Comprend `45€ essence hier`, `+2400 salaire`, `EDF 82 € échéance le 5` (→ échéance planifiée), `… pour la maison` (→ bon espace).
- Écran de vérification avant d'enregistrer, modifiable en un geste.

**Espaces (onglets en haut)**
- « Personnel » par défaut, + autant d'espaces que voulu (travaux, voyage, mariage…), chacun avec icône, couleur et budget **mensuel** ou **enveloppe totale** (projet). Vue « Tout » pour comparer.

**Intelligence**
- Catégorisation automatique (IA, sinon mots-clés) qui **apprend de tes corrections**.
- Comparaison au mois précédent **à date égale**, projection de fin de mois, évolution sur 6 mois, répartition, écart par catégorie.
- **Conseiller** (IA) : constats chiffrés, dérapages, pistes d'économie, ordre de paiement conseillé.
- Détection des dépenses qui reviennent chaque mois → proposition de les planifier.

**Planning**
- Échéances (une fois, hebdo, mensuel, trimestriel, annuel) avec importance, pénalités, délai de rappel.
- **Score de priorité** (délai + importance + pénalités + montant) → Urgent / Bientôt / Planifié ; en retard en tête.
- ✓ « Payé » : la dépense est enregistrée et l'échéance suivante programmée.
- Rappels : notifications à l'ouverture de l'app + **export agenda (.ics)** avec alarmes, pour des rappels fiables même app fermée.
- Part des échéances à 30 jours vs ton revenu moyen.

**Données**
- Tout est stocké **sur l'appareil** (IndexedDB), fonctionne hors-ligne. Export / restauration JSON, export CSV pour tableur.

## Partage avec la famille

Chacun ouvre la même adresse et installe l'app : **chaque appareil a ses propres données**, rien n'est partagé. Pour l'IA, chacun choisit son fournisseur et saisit **sa propre clé API** dans Réglages (stockée uniquement sur son appareil, jamais exportée).

## Fournisseurs d'IA (lecture photo/vocal, conseiller)

Réglages → Intelligence artificielle → choisir le fournisseur, coller la clé, puis « Tester la connexion » (affiche les modèles disponibles et en choisit un adapté). On peut enregistrer une clé par fournisseur et changer à tout moment.

| Fournisseur | Où créer la clé | Modèle par défaut |
|---|---|---|
| **OpenAI** (ChatGPT) | platform.openai.com/api-keys | `gpt-5-mini` |
| **Google Gemini** | aistudio.google.com/apikey | `gemini-2.5-flash` |
| **Anthropic** (Claude) | console.anthropic.com | `claude-opus-5-5` |
| **Microsoft** (Azure OpenAI) | ai.azure.com — adresse de la ressource + clé + nom du déploiement | — |

Copilot grand public n'a pas d'accès API : chez Microsoft, la voie officielle est un déploiement Azure OpenAI / Azure AI Foundry.

Sans clé, l'app reste pleinement utilisable (saisie express, manuelle, analyses, planning).

## Lancer / publier

```bash
npm install
npm run dev       # développement : http://localhost:5173
npm run build     # version de production dans dist/
```

Le dossier `dist/` est un site statique : il peut être publié tel quel sur Vercel, Netlify, GitHub Pages ou Cloudflare Pages. Une fois en ligne en HTTPS, sur téléphone : *Partager → Sur l'écran d'accueil* (iPhone) ou *Installer l'application* (Android). Sur Android, l'app apparaît aussi dans le menu « Partager » pour y envoyer du texte.

## Technique

React + TypeScript + Vite, Dexie (IndexedDB), vite-plugin-pwa, dictée via Web Speech API (fr-FR). IA : réponses JSON structurées décrites par un schéma Zod, envoyées à OpenAI / Azure (chat completions, `json_schema` strict), Gemini (`responseJsonSchema`) ou Anthropic (SDK officiel), puis revalidées localement.

| Fichier | Rôle |
|---|---|
| `src/ai.ts` | Lecture image + vocal, conseiller |
| `src/providers.ts` | Connecteurs OpenAI, Gemini, Anthropic, Azure ; liste des modèles |
| `src/smart.ts` | Saisie express, catégorisation locale, détection des récurrences |
| `src/planning.ts` | Priorités, échéances, rappels, export .ics |
| `src/db.ts` | Base locale, sauvegarde/restauration |
| `src/components/` | Écrans et formulaires |
