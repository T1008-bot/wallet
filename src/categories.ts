import type { Category } from "./types";

const c = (
  id: string,
  name: string,
  emoji: string,
  color: string,
  keywords: string[],
  kind: Category["kind"] = "expense",
): Category => ({ id, name, emoji, color, keywords, kind });

export const DEFAULT_CATEGORIES: Category[] = [
  c("food", "Courses", "🛒", "#5a9367", ["carrefour", "leclerc", "auchan", "lidl", "aldi", "monoprix", "intermarche", "franprix", "casino", "supermarche", "marche", "epicerie", "courses", "boulangerie", "boucherie"]),
  c("resto", "Restaurants & cafés", "🍽️", "#d2804a", ["restaurant", "resto", "cafe", "bar", "mcdo", "mcdonald", "burger", "pizza", "sushi", "uber eats", "deliveroo", "kebab", "brasserie", "starbucks"]),
  c("housing", "Logement", "🏠", "#6c6aa8", ["loyer", "rent", "edf", "engie", "electricite", "gaz", "eau", "syndic", "charges", "assurance habitation", "credit immobilier"]),
  c("transport", "Transport", "🚗", "#4a86b4", ["essence", "carburant", "total", "shell", "esso", "sncf", "ratp", "navigo", "uber", "taxi", "bolt", "peage", "parking", "train", "bus", "metro", "avion", "vol"]),
  c("bills", "Abonnements & factures", "📱", "#8a6fb5", ["netflix", "spotify", "free", "orange", "sfr", "bouygues", "internet", "abonnement", "forfait", "amazon prime", "disney", "icloud", "google"]),
  c("health", "Santé", "💊", "#c45b6e", ["pharmacie", "medecin", "docteur", "dentiste", "mutuelle", "hopital", "clinique", "opticien", "kine", "analyse"]),
  c("shopping", "Shopping", "🛍️", "#c99a3d", ["amazon", "fnac", "zara", "h&m", "decathlon", "ikea", "vetement", "chaussures", "cdiscount", "boutique"]),
  c("leisure", "Loisirs & sorties", "🎟️", "#3fa3a0", ["cinema", "concert", "musee", "sport", "salle", "voyage", "hotel", "airbnb", "booking", "jeu", "livre", "vacances"]),
  c("family", "Famille & enfants", "👨‍👩‍👧", "#e0875f", ["ecole", "creche", "nounou", "cantine", "enfant", "jouet", "famille", "cadeau"]),
  c("transfer", "Virements & dons", "💸", "#7b8a86", ["virement", "transfert", "envoi", "western union", "wise", "remboursement", "don", "pret"]),
  c("taxes", "Impôts & frais", "🏛️", "#8d7b68", ["impot", "taxe", "amende", "frais bancaires", "agios", "commission", "urssaf", "tresor public"]),
  c("project", "Travaux & projet", "🧱", "#a1704b", ["travaux", "materiaux", "leroy merlin", "castorama", "brico", "artisan", "devis", "acompte", "ciment", "outil"]),
  c("other", "Autre", "✨", "#9aa19c", []),
  c("salary", "Salaire", "💼", "#3f7d5c", ["salaire", "paie", "payroll"], "income"),
  c("income_other", "Autres revenus", "💰", "#5b9b7a", ["remboursement", "vente", "prime", "virement recu", "cadeau recu", "allocation", "caf"], "income"),
];

export const PALETTE = ["#3f7d5c", "#4a86b4", "#d2804a", "#8a6fb5", "#c45b6e", "#c99a3d", "#3fa3a0", "#6c6aa8", "#a1704b", "#7b8a86"];

export const SPACE_EMOJIS = ["🏠", "🏗️", "✈️", "🎓", "💍", "🚗", "👶", "💼", "🎉", "🌍", "🏥", "🐾", "🎁", "📦"];
