export type TxKind = "expense" | "income";

export interface Space {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** Budget mensuel (espace "continu") ou budget total (projet) */
  budget?: number;
  budgetMode?: "monthly" | "total";
  archived?: boolean;
  createdAt: number;
  order: number;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  color: string;
  kind: TxKind;
  /** mots-clés pour la catégorisation hors-ligne */
  keywords: string[];
}

export interface Transaction {
  id: string;
  spaceId: string;
  kind: TxKind;
  amount: number; // toujours positif
  currency: string;
  date: string; // YYYY-MM-DD
  label: string; // libellé court (marchand / bénéficiaire)
  categoryId: string;
  note?: string;
  /** méthode : virement, carte, espèces… */
  method?: string;
  /** miniature du justificatif (data URL compressée) */
  receipt?: string;
  /** transcription du vocal ayant servi à la saisie */
  voiceNote?: string;
  source: "manual" | "quick" | "ai";
  confidence?: number;
  billId?: string;
  /** détail d'un salaire encaissé */
  salary?: SalaryDetail;
  createdAt: number;
}

export interface SalaryDetail {
  /** mois de salaire réglé par ce virement (absent = virement d'indemnité seule) */
  month?: string; // YYYY-MM
  /** part du salaire de ce mois versée ici */
  base: number;
  /** retenue (ex. échéance de prêt prélevée sur le salaire) — absent = pas de retenue */
  retenue?: number;
  retenueNote?: string;
  /** prêt remboursé par la retenue */
  loanId?: string;
  /** indemnité de congé = avance du salaire d'un mois suivant — absent = pas de congé */
  conge?: number;
  /** mois de salaire avancé par l'indemnité (YYYY-MM) */
  congeMonth?: string;
  /** prime / bonus — absent = pas de bonus */
  bonus?: number;
}

/** Congé prévu : le salaire du mois concerné est avancé (en tout ou partie) avec un salaire précédent. */
export interface LeavePlan {
  start: string; // YYYY-MM-DD premier jour de congé
  month: string; // YYYY-MM mois de salaire avancé
  advance: number; // montant de l'indemnité (salaire entier ou partie)
  paidWith: string; // YYYY-MM salaire avec lequel l'indemnité est versée
}

export interface LoanPayment {
  id: string;
  date: string;
  amount: number;
  /** virement de salaire ayant porté la retenue */
  txId?: string;
  note?: string;
}

export interface Loan {
  id: string;
  name: string;
  lender?: string;
  /** montant total à rembourser */
  principal: number;
  currency: string;
  /** mensualité habituelle */
  installment: number;
  startDate: string;
  /** l'échéance est retenue directement sur le salaire */
  fromSalary: boolean;
  payments: LoanPayment[];
  note?: string;
  closed?: boolean;
  createdAt: number;
}

export interface SalaryConfig {
  amount: number;
  currency: string;
  /** jour habituel du virement (1–31) */
  payDay: number;
  spaceId: string;
}

export type Recurrence = "none" | "weekly" | "monthly" | "quarterly" | "yearly";

export interface Bill {
  id: string;
  spaceId: string;
  label: string;
  amount: number;
  currency: string;
  dueDate: string; // YYYY-MM-DD prochaine échéance
  categoryId: string;
  recurrence: Recurrence;
  /** importance perçue 1 (faible) → 3 (vitale : loyer, impôts…) */
  importance: 1 | 2 | 3;
  /** pénalité/conséquence en cas de retard */
  hasPenalty?: boolean;
  remindDaysBefore: number;
  note?: string;
  done?: boolean;
  lastNotified?: string;
  createdAt: number;
}

export type ProviderId = "openai" | "anthropic" | "gemini" | "azure";

export interface Settings {
  id: "settings";
  /** fournisseur d'IA actif */
  provider: ProviderId;
  /** une clé par fournisseur, gardée uniquement sur l'appareil */
  keys: Partial<Record<ProviderId, string>>;
  /** modèle choisi par fournisseur (pour Azure : nom du déploiement) */
  models: Partial<Record<ProviderId, string>>;
  /** Microsoft Azure OpenAI : https://<ressource>.openai.azure.com */
  azureEndpoint?: string;
  /** @deprecated ancienne clé Anthropic unique (migrée vers keys.anthropic) */
  apiKey?: string;
  /** @deprecated ancien modèle Anthropic (migré vers models.anthropic) */
  model?: string;
  currency: string;
  userName?: string;
  notifications: boolean;
  /** salaire officiel (optionnel) */
  salary?: SalaryConfig;
  /** congé prévu (optionnel) */
  leavePlan?: LeavePlan;
  /** mémoire libellé → catégorie apprise des corrections */
  learned: Record<string, string>;
}
