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
  createdAt: number;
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

export interface Settings {
  id: "settings";
  apiKey?: string;
  model: string;
  currency: string;
  userName?: string;
  notifications: boolean;
  /** mémoire libellé → catégorie apprise des corrections */
  learned: Record<string, string>;
}
