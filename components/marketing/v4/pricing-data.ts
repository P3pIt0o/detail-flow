/**
 * Données d'affichage du comparateur de fonctionnalités (marketing only).
 *
 * L112 — deux offres : Essentiel (gratuit) et DetailFlow (tout compris, prix dans lib/pricing/plans.ts). Les colonnes reflètent le
 * backend réel (PLAN_MATRIX + gardes serveur) : rien n'est coché s'il n'est pas livré.
 *
 * `true`  = inclus ·  `false` = non inclus · `"soon"` = annoncé, non livré (« arrive bientôt », jamais coché)
 * Les colonnes suivent l'ordre de `COMMERCIAL_PLANS` : Essentiel, DetailFlow.
 */
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import { SMS_MONTHLY_INCLUDED_BY_PLAN } from "@/lib/sms/config"

/** `pro`, `ultime`, `entreprise` : anciennes formules (réglage `OFFRE_UNIQUE` à faux). */
export type PlanColumn = "starter" | "detailflow" | "pro" | "ultime" | "entreprise"

export const COMPARE_COLUMNS: { id: PlanColumn; name: string }[] = OFFRE_UNIQUE
  ? [
      { id: "starter", name: "Essentiel" },
      { id: "detailflow", name: "DetailFlow" },
    ]
  : LEGACY_COMMERCIAL_PLANS.map((p) => ({ id: p.id as PlanColumn, name: p.name }))

export type CompareRow = {
  label: string
  values: Partial<Record<PlanColumn, boolean | "soon">>
  /** Courte description utilisateur (volet « Voir toutes les fonctionnalités »). Purement informative. */
  description?: string
  /** Libellé court dans les cards, quand `label` mentionne une limite propre à une autre offre. */
  cardLabel?: string
  /** Limite affichée dans la card d'une offre (reflète PLAN_MATRIX, n'en crée aucune). */
  notes?: Partial<Record<PlanColumn, string>>
}

export type CompareCategory = {
  name: string
  rows: CompareRow[]
}

const all = { starter: true, detailflow: true }
const paid = { starter: false, detailflow: true }
const soon = { starter: false, detailflow: "soon" } as const

const SINGLE_OFFER_CATEGORIES: CompareCategory[] = [
  {
    // PLAN_MATRIX : feature flow ouverte dès FREE.
    name: "Flow",
    rows: [
      {
        label: "Flow, votre assistant",
        values: all,
        description: "Il vous propose des clients professionnels à contacter et prépare vos messages.",
      },
      {
        label: "Point du jour",
        values: all,
        description: "Chaque matin, les actions à mener pour gagner des clients.",
      },
    ],
  },
  {
    name: "Réservation",
    rows: [
      {
        label: "Lien de réservation à partager",
        values: all,
        description: "Partagez votre module par lien sur Instagram, Google, WhatsApp ou votre site.",
      },
      {
        label: "Réservation en ligne",
        values: all,
        description: "Vos clients choisissent leur prestation, leur véhicule, la date et l’heure disponibles.",
      },
      {
        label: "Tarif & durée selon le véhicule",
        values: all,
        description: "Adaptez automatiquement le prix et le temps nécessaire selon le type de véhicule.",
      },
      {
        label: "Options & suppléments",
        values: all,
        description: "Proposez des options complémentaires directement pendant la réservation.",
      },
      {
        label: "Codes promo",
        values: all,
        description: "Créez des codes promotionnels et appliquez automatiquement la remise.",
      },
      {
        label: "Demandes personnalisées",
        values: all,
        description: "Recevez les demandes qui nécessitent un devis ou une prestation sur mesure.",
      },
    ],
  },
  {
    name: "Clients",
    rows: [
      {
        label: "Fiches clients & véhicules",
        values: all,
        description: "Centralisez les coordonnées clients et les informations de leurs véhicules.",
        notes: { starter: "Illimité", detailflow: "Illimité" },
      },
      {
        label: "Historique des prestations",
        values: all,
        description: "Retrouvez les rendez-vous et prestations associés à chaque client.",
      },
      {
        label: "Prospects (CRM)",
        values: paid,
        description: "Suivez vos prospects, leur statut et les actions commerciales à effectuer.",
      },
      {
        label: "Abonnements clients récurrents",
        values: all,
        description: "Créez et gérez des formules d’entretien récurrentes pour vos propres clients.",
        notes: { starter: "2 actifs · 7 % de commission", detailflow: "Illimités · 0 % de commission" },
      },
    ],
  },
  {
    name: "Paiements",
    rows: [
      {
        label: "Acompte en ligne",
        values: all,
        description: "Demandez un acompte lors de la réservation pour sécuriser le rendez-vous.",
      },
      {
        label: "Paiement intégral en ligne",
        values: all,
        description: "Permettez au client de régler entièrement sa prestation en ligne.",
      },
      {
        label: "Suivi des paiements",
        values: all,
        description: "Suivez les paiements et leur statut directement depuis DetailFlow.",
      },
    ],
  },
  {
    name: "Facturation",
    rows: [
      {
        label: "Devis (10/mois en Essentiel)",
        values: all,
        description: "Créez et suivez vos devis. Essentiel est limité à 10 devis par mois.",
        cardLabel: "Devis",
        notes: { starter: "10 devis / mois", detailflow: "Illimité" },
      },
      {
        label: "Factures (10/mois en Essentiel)",
        values: all,
        description: "Créez vos factures depuis DetailFlow. Essentiel est limité à 10 factures par mois.",
        cardLabel: "Factures",
        notes: { starter: "10 factures / mois", detailflow: "Illimité" },
      },
      {
        label: "Avoirs",
        values: all,
        description: "Gérez les corrections et remboursements avec des avoirs liés à vos documents.",
      },
      {
        label: "Facture électronique",
        values: soon,
        description: "Émettez des factures électroniques conformes à la réforme.",
      },
    ],
  },
  {
    name: "Analyse",
    rows: [
      {
        label: "Tableau de bord",
        values: all,
        description: "Gardez une vue synthétique sur votre activité.",
      },
      {
        label: "Chiffre d'affaires & panier moyen",
        values: paid,
        description: "Analysez votre chiffre d’affaires, votre volume de rendez-vous et votre panier moyen.",
      },
      {
        label: "Dépenses & analyse de rentabilité",
        values: paid,
        description: "Estimez la rentabilité de votre activité à partir de votre chiffre d’affaires et de vos dépenses.",
      },
      {
        label: "Analyse avancée & répartition du CA",
        values: paid,
        description: "Comprenez quelles prestations génèrent le plus de chiffre d’affaires.",
      },
    ],
  },
  {
    name: "Marketing",
    rows: [
      {
        label: "Rappels de rendez-vous automatiques",
        values: paid,
        description: "Recevez automatiquement un rappel avant les rendez-vous confirmés.",
      },
      {
        label: "Demandes d'avis Google",
        values: paid,
        description: "Invitez automatiquement vos clients à laisser un avis après une prestation terminée.",
      },
      {
        // PLAN_MATRIX : feature sms ouverte dès FREE (crédits requis pour envoyer).
        label: "SMS",
        values: all,
        description: "Envoyez des rappels SMS à vos clients. Chaque SMS consomme un crédit.",
        notes: {
          starter: `${SMS_MONTHLY_INCLUDED_BY_PLAN.FREE} inclus / mois · packs disponibles`,
          detailflow: `${SMS_MONTHLY_INCLUDED_BY_PLAN.ENTERPRISE ?? 0} offerts / mois · packs disponibles`,
        },
      },
      {
        label: "Campagnes et relances clients",
        values: paid,
        description: "Créez des campagnes et des relances clients par e-mail ou SMS.",
      },
      {
        label: "Cartes cadeaux",
        values: soon,
        description: "Vendez des cartes cadeaux utilisables sur vos prestations.",
      },
      {
        label: "Campagnes pub et automatisations",
        values: soon,
        description: "Automatisez vos relances et vos actions de fidélisation.",
      },
    ],
  },
  {
    name: "Site internet",
    rows: [
      {
        label: "Page professionnelle",
        values: all,
        description: "Disposez d’une page DetailFlow personnalisable pour présenter votre activité et prendre des réservations.",
      },
      {
        label: "Blog et référencement",
        values: soon,
        description: "Publiez des articles pour être mieux trouvé sur Google.",
      },
      {
        label: "Domaine personnalisé",
        values: paid,
        description: "Affichez votre page de réservation à votre propre adresse, depuis votre espace.",
      },
    ],
  },
  {
    name: "Organisation",
    rows: [
      {
        label: "Agenda",
        values: all,
        description: "Centralisez vos rendez-vous dans un planning clair.",
      },
      {
        label: "Tournée",
        values: all,
        description: "Organisez vos rendez-vous à domicile dans l’ordre du trajet.",
      },
      {
        label: "Boutique partenaires",
        values: all,
        description: "Retrouvez les produits de nos partenaires depuis votre espace.",
      },
      {
        label: "Équipe jusqu'à 3 personnes",
        values: soon,
        description: "Travaillez à plusieurs dans le même espace, propriétaire compris.",
      },
    ],
  },
]

/* Comparateur d'avant L112 (retour en arrière) : mêmes lignes qu'à l'époque. */
const legacyAll = { starter: true, pro: true, ultime: true, entreprise: true }
const proUp = { starter: false, pro: true, ultime: true, entreprise: true }
const ultimeUp = { starter: false, pro: false, ultime: true, entreprise: true }
const ultimeSoon = { starter: false, pro: false, ultime: "soon", entreprise: "soon" } as const
const entrepriseSoon = { starter: false, pro: false, ultime: false, entreprise: "soon" } as const

const row = (
  label: string,
  values: CompareRow["values"],
  description: string,
  extra: Pick<CompareRow, "cardLabel" | "notes"> = {},
): CompareRow => ({ label, values, description, ...extra })

const LEGACY_CATEGORIES: CompareCategory[] = [
  {
    name: "Réservation",
    rows: [
      row("Lien de réservation à partager", legacyAll, "Partagez votre module par lien sur Instagram, Google, WhatsApp ou votre site."),
      row("Réservation en ligne", legacyAll, "Vos clients choisissent leur prestation, leur véhicule, la date et l’heure disponibles."),
      row("Tarif & durée selon le véhicule", legacyAll, "Adaptez automatiquement le prix et le temps nécessaire selon le type de véhicule."),
      row("Options & suppléments", legacyAll, "Proposez des options complémentaires directement pendant la réservation."),
      row("Codes promo", legacyAll, "Créez des codes promotionnels et appliquez automatiquement la remise."),
      row("Demandes personnalisées", legacyAll, "Recevez les demandes qui nécessitent un devis ou une prestation sur mesure."),
    ],
  },
  {
    name: "Clients",
    rows: [
      row("Fiches clients & véhicules", legacyAll, "Centralisez les coordonnées clients et les informations de leurs véhicules.", {
        notes: { starter: "Illimité", pro: "Illimité" },
      }),
      row("Historique des prestations", legacyAll, "Retrouvez les rendez-vous et prestations associés à chaque client."),
      row("Leads / CRM prospects", ultimeUp, "Suivez vos prospects, leur statut et les actions commerciales à effectuer."),
      row("Abonnements clients récurrents", legacyAll, "Créez et gérez des formules d’entretien récurrentes pour vos propres clients.", {
        notes: { starter: "2 actifs · 7 % de commission", pro: "10 actifs · 0 % de commission" },
      }),
    ],
  },
  {
    name: "Paiements",
    rows: [
      row("Acompte en ligne", legacyAll, "Demandez un acompte lors de la réservation pour sécuriser le rendez-vous."),
      row("Paiement intégral en ligne", legacyAll, "Permettez au client de régler entièrement sa prestation en ligne."),
      row("Suivi des paiements", legacyAll, "Suivez les paiements et leur statut directement depuis DetailFlow."),
    ],
  },
  {
    name: "Facturation",
    rows: [
      row("Devis (10/mois en Essentiel)", legacyAll, "Créez et suivez vos devis. Essentiel est limité à 10 devis par mois.", {
        cardLabel: "Devis",
        notes: { starter: "10 devis / mois", pro: "Illimité" },
      }),
      row("Factures (10/mois en Essentiel)", legacyAll, "Créez vos factures depuis DetailFlow. Essentiel est limité à 10 factures par mois.", {
        cardLabel: "Factures",
        notes: { starter: "10 factures / mois", pro: "Illimité" },
      }),
      row("Avoirs", legacyAll, "Gérez les corrections et remboursements avec des avoirs liés à vos documents."),
    ],
  },
  {
    name: "Analyse",
    rows: [
      row("Tableau de bord", legacyAll, "Gardez une vue synthétique sur votre activité."),
      row("Statistiques de base", proUp, "Suivez les indicateurs essentiels de votre activité."),
      row("Chiffre d'affaires & panier moyen", proUp, "Analysez votre chiffre d’affaires, votre volume de rendez-vous et votre panier moyen."),
      row("Analyse de rentabilité", proUp, "Estimez la rentabilité de votre activité à partir de votre chiffre d’affaires et de vos dépenses."),
      row("Analyse avancée & répartition du CA", ultimeUp, "Comprenez quelles prestations génèrent le plus de chiffre d’affaires."),
      row("Statistiques par employé", entrepriseSoon, "Analysez l’activité et les performances par collaborateur."),
    ],
  },
  {
    name: "Marketing",
    rows: [
      row("Rappels de rendez-vous automatiques", proUp, "Recevez automatiquement un rappel avant les rendez-vous confirmés."),
      row("Demandes d'avis Google", proUp, "Invitez automatiquement vos clients à laisser un avis après une prestation terminée."),
      row("SMS", legacyAll, "Envoyez des rappels SMS à vos clients. Chaque SMS consomme un crédit.", {
        notes: {
          starter: `${SMS_MONTHLY_INCLUDED_BY_PLAN.FREE} inclus / mois · packs disponibles`,
          pro: `${SMS_MONTHLY_INCLUDED_BY_PLAN.PRO} crédités / mois · packs disponibles`,
        },
      }),
      row("Campagnes et relances clients", ultimeUp, "Créez des campagnes et des relances clients par e-mail ou SMS."),
    ],
  },
  {
    name: "Site internet",
    rows: [
      row("Page professionnelle", legacyAll, "Disposez d’une page DetailFlow personnalisable pour présenter votre activité et prendre des réservations."),
      row("Domaine personnalisé", ultimeSoon, "Utilisez votre propre nom de domaine avec votre présence DetailFlow lorsque cette fonctionnalité est disponible."),
    ],
  },
  {
    // Même nom que la 4ᵉ ancienne formule.
    name: LEGACY_COMMERCIAL_PLANS[3].name,
    rows: [
      row("Comptes employés", entrepriseSoon, "Ajoutez plusieurs collaborateurs dans le même espace."),
      row("Agenda par collaborateur", entrepriseSoon, "Gérez les disponibilités et le planning de chaque membre de l’équipe."),
      row("Rendez-vous simultanés", entrepriseSoon, "Acceptez plusieurs rendez-vous au même horaire lorsque plusieurs collaborateurs sont disponibles."),
      row("Permissions & rôles", entrepriseSoon, "Définissez ce que chaque collaborateur peut consulter ou modifier."),
    ],
  },
]

export const COMPARE_CATEGORIES: CompareCategory[] = OFFRE_UNIQUE ? SINGLE_OFFER_CATEGORIES : LEGACY_CATEGORIES

export type PlanFeatureItem = { label: string; description?: string; note?: string }
export type PlanFeatureGroup = { name: string; items: PlanFeatureItem[] }

/** Colonne du comparateur d'une offre, ou `null` (offre absente du comparateur). */
export function toPlanColumn(planId: string): PlanColumn | null {
  return COMPARE_COLUMNS.some((c) => c.id === planId) ? (planId as PlanColumn) : null
}

/**
 * Détail des fonctionnalités d'UNE offre, DÉRIVÉ de `COMPARE_CATEGORIES`
 * (aucune seconde matrice) : seules les lignes `values[planId] === true`.
 */
export function getPlanFeatureGroups(planId: string): PlanFeatureGroup[] {
  const column = toPlanColumn(planId)
  if (!column) return []
  return COMPARE_CATEGORIES.map((cat) => ({
    name: cat.name,
    items: cat.rows
      .filter((row) => row.values[column] === true)
      .map((row) => ({
        label: row.cardLabel ?? row.label,
        description: row.description,
        note: row.notes?.[column],
      })),
  })).filter((group) => group.items.length > 0)
}

/** Fonctions annoncées (« arrive bientôt ») d'UNE offre : lignes `values[planId] === "soon"`. */
export function getPlanUpcomingFeatures(planId: string): PlanFeatureItem[] {
  const column = toPlanColumn(planId)
  if (!column) return []
  return COMPARE_CATEGORIES.flatMap((cat) =>
    cat.rows
      .filter((row) => row.values[column] === "soon")
      .map((row) => ({ label: row.cardLabel ?? row.label, description: row.description })),
  )
}
