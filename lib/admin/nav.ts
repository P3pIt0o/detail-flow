import type { OnboardingIntentValue } from "@/lib/onboarding/intent"
import { usesLegacyBookingWizard } from "@/lib/company/publication-shared"
import { findCategoryByTab } from "@/lib/admin/settings-nav"
import { isAdminNavHidden } from "@/lib/admin/custom-site-admin-profile"
/**
 * Construction du menu admin — SOURCE DE VÉRITÉ pure (sans I/O, sans JSX).
 *
 * Le choix d'onboarding (`companies.onboardingIntent`, déjà résolu par
 * `resolveDashboardIntent`) détermine DURABLEMENT l'expérience web de l'espace
 * pro. Les modules MÉTIER (calendrier, réservations, clients, prestations,
 * produits, factures, paramètres) sont COMMUNS aux deux parcours et ne changent
 * jamais. Seule l'entrée « web » diffère :
 *
 *   - booking_only  → « Ma réservation » (moteur + lien partageable + widget).
 *                     L'éditeur de site vitrine n'est PAS proposé.
 *   - public_page   → « Mon site » (éditeur du site vitrine DetailFlow).
 *   - null / custom_website / site personnalisé → « Page publique » (libellé
 *                     et cible historiques, STRICTEMENT inchangés).
 *
 * Aucune route n'est supprimée : `/admin/page-publique` reste servie pour tous.
 * On ne fait que choisir quel lien afficher — jamais retirer une capacité.
 */

/** Clé d'icône (mappée vers un composant lucide côté client). */
export type AdminNavIcon =
  | "dashboard"
  | "calendar"
  | "reservations"
  | "demandes"
  | "leads"
  | "factures"
  | "clients"
  | "abonnements"
  | "prestations"
  | "produits"
  | "offres"
  | "analyse"
  | "reservationLink"
  | "web"
  | "settings"
  | "billing"

export type AdminNavItem = {
  href: string
  label: string
  icon: AdminNavIcon
}

/**
 * Entrées masquées POUR SPIRIT ACS UNIQUEMENT (site 100 % personnalisé, parcours
 * demande → devis). Les routes/modules restent intacts et disponibles pour tous
 * les autres tenants — seuls les liens disparaissent de SA navigation.
 */
export const SPIRIT_ACS_HIDDEN_NAV = new Set<string>([
  "/admin/reservations",
  "/admin/prestations",
  "/admin/produits",
])

/**
 * L108 — « Mon lien de réservation » (tunnel `/r/<slug>`), distinct de « Mon site »,
 * proposé à tous les parcours, sans restriction de forfait.
 */
export const BOOKING_LINK_NAV_ITEM: Readonly<AdminNavItem> = {
  href: "/admin/mon-lien",
  label: "Mon lien de réservation",
  icon: "reservationLink",
}

/** Entrée « web » selon le parcours (voir doc du module). */
export function webNavItem(intent: OnboardingIntentValue | null): AdminNavItem {
  if (intent === "booking_only") {
    return { href: "/admin/ma-reservation", label: "Ma réservation", icon: "reservationLink" }
  }
  if (intent === "public_page") {
    return { href: "/admin/page-publique", label: "Mon site", icon: "web" }
  }
  // null (legacy), custom_website, sites personnalisés → historique inchangé.
  return { href: "/admin/page-publique", label: "Page publique", icon: "web" }
}

/**
 * Construit la liste ORDONNÉE des entrées du menu admin.
 *
 * @param intent         intention résolue (`resolveDashboardIntent`) ou null.
 * @param customSiteKey  clé de site personnalisé (Spirit ACS…) ou null.
 */
export function buildAdminNav(opts: {
  intent: OnboardingIntentValue | null
  customSiteKey: string | null
  /** `companies.bookingDistributionMode` : "widget" masque « Page publique » (la route reste servie). */
  bookingDistributionMode?: string | null
}): AdminNavItem[] {
  // L102 : pages masquées par le profil du site sur mesure (L108 : ou seulement retirées du menu).
  const nav = baseAdminNav(opts).filter((item) => !isAdminNavHidden(opts.customSiteKey, item.href))
  if (opts.bookingDistributionMode === "widget") {
    return nav.filter((item) => item.href !== "/admin/page-publique")
  }
  return nav
}

function baseAdminNav(opts: { intent: OnboardingIntentValue | null; customSiteKey: string | null }): AdminNavItem[] {
  const nav: AdminNavItem[] = [
    { href: "/admin", label: "Tableau de bord", icon: "dashboard" },
    { href: "/admin/calendrier", label: "Calendrier", icon: "calendar" },
    { href: "/admin/mon-agenda", label: "Mon agenda", icon: "calendar" },
    { href: "/admin/reservations", label: "Réservations", icon: "reservations" },
    { href: "/admin/demandes", label: "Demandes", icon: "demandes" },
    { href: "/admin/leads", label: "Prospects", icon: "leads" },
    { href: "/admin/factures", label: "Factures", icon: "factures" },
    { href: "/admin/clients", label: "Clients", icon: "clients" },
    { href: "/admin/abonnements-clients", label: "Abonnements clients", icon: "abonnements" },
    { href: "/admin/prestations", label: "Prestations", icon: "prestations" },
    { href: "/admin/produits", label: "Produits", icon: "produits" },
    { href: "/admin/offres", label: "Offres & réductions", icon: "offres" },
    { href: "/admin/cartes-cadeaux", label: "Cartes cadeaux", icon: "offres" },
    { href: "/admin/analyse", label: "Analyse", icon: "analyse" },
    webNavItem(opts.intent),
    BOOKING_LINK_NAV_ITEM,
    { href: "/admin/parametres", label: "Paramètres", icon: "settings" },
    { href: "/admin/abonnement", label: "Mon abonnement", icon: "billing" },
  ]

  // L21 : offres automatiques indisponibles pour les tunnels historiques (Spirit ACS, Rozan).
  // L74 : même règle pour les cartes cadeaux (pas d'étape de paiement dans ces tunnels).
  // L108 : leur `/r/<slug>` renvoie vers leur page historique → pas de « Mon lien de réservation ».
  const withOffers = usesLegacyBookingWizard(opts.customSiteKey)
    ? nav.filter((item) => item.href !== "/admin/offres" && item.href !== "/admin/cartes-cadeaux" && item.href !== BOOKING_LINK_NAV_ITEM.href)
    : nav
  if (opts.customSiteKey === "spirit-acs") {
    return withOffers.filter((item) => !SPIRIT_ACS_HIDDEN_NAV.has(item.href))
  }
  return withOffers
}

/* ------------------------------------------------------------------------- */
/*  Présentation groupée (refonte UX du shell admin).                         */
/*                                                                            */
/*  Les fonctions ci-dessous ne changent NI les routes, NI la logique         */
/*  d'éligibilité (Spirit ACS, parcours web) : elles réutilisent              */
/*  `buildAdminNav` et se contentent de REGROUPER et de RENOMMER les libellés */
/*  affichés pour un vocabulaire plus proche du métier. Les libellés de       */
/*  l'entrée « web » (`webNavItem`) restent inchangés.                        */
/* ------------------------------------------------------------------------- */

/** Groupe visuel de la navigation (titre discret + entrées). */
export type AdminNavGroup = { id: string; label: string; items: AdminNavItem[] }

/**
 * Libellés d'AFFICHAGE plus naturels, indexés par route. Ne renomme jamais la
 * route ni l'entrée « web ». Toute route absente conserve son libellé d'origine.
 */
const ADMIN_NAV_DISPLAY_LABEL: Readonly<Record<string, string>> = {
  "/admin": "Accueil",
  "/admin/calendrier": "Planning",
  "/admin/reservations": "Rendez-vous",
  "/admin/factures": "Devis & factures",
}

/** Rattachement route → groupe métier. L'entrée « web » est traitée à part. */
const ADMIN_NAV_GROUP_OF: Readonly<Record<string, string>> = {
  "/admin": "quotidien",
  "/admin/calendrier": "quotidien",
  "/admin/reservations": "quotidien",
  "/admin/demandes": "quotidien",
  "/admin/leads": "quotidien",
  "/admin/clients": "quotidien",
  "/admin/abonnements-clients": "gestion",
  "/admin/prestations": "gestion",
  "/admin/produits": "gestion",
  "/admin/offres": "gestion",
  "/admin/cartes-cadeaux": "gestion",
  "/admin/factures": "gestion",
  "/admin/analyse": "gestion",
  "/admin/mon-agenda": "reglages",
  "/admin/parametres": "reglages",
  "/admin/abonnement": "reglages",
}

const ADMIN_NAV_GROUP_LABELS: Readonly<Record<string, string>> = {
  quotidien: "Quotidien",
  gestion: "Gestion",
  enligne: "En ligne",
  reglages: "Réglages",
}

const ADMIN_NAV_GROUP_ORDER = ["quotidien", "gestion", "enligne", "reglages"] as const

/** Applique le libellé d'affichage naturel si défini pour cette route. */
function withDisplayLabel(item: AdminNavItem): AdminNavItem {
  const label = ADMIN_NAV_DISPLAY_LABEL[item.href]
  return label ? { ...item, label } : item
}

/**
 * Libellés LONGS réservés à la navigation groupée (sidebar desktop + menu
 * « Plus »). La barre mobile principale garde le libellé court pour sa mise en
 * page.
 */
const ADMIN_NAV_GROUPED_LABEL: Readonly<Record<string, string>> = {
  "/admin/demandes": "Demandes spéciales",
}

function withGroupedLabel(item: AdminNavItem): AdminNavItem {
  const label = ADMIN_NAV_GROUPED_LABEL[item.href]
  return label ? { ...item, label } : item
}

/** Routes de l'entrée « web » (mutuellement exclusives selon le parcours). */
const WEB_HREFS = new Set<string>(["/admin/ma-reservation", "/admin/page-publique", "/admin/mon-lien"])

/**
 * Construit la navigation GROUPÉE du shell admin. Réutilise strictement
 * `buildAdminNav` (même filtrage Spirit ACS, même entrée web) puis répartit les
 * entrées en groupes lisibles. Les groupes vides sont omis.
 */
export function buildAdminNavGroups(opts: {
  intent: OnboardingIntentValue | null
  customSiteKey: string | null
  bookingDistributionMode?: string | null
}): AdminNavGroup[] {
  const flat = buildAdminNav(opts).map(withDisplayLabel).map(withGroupedLabel)
  const buckets = new Map<string, AdminNavItem[]>()
  for (const item of flat) {
    const groupId = WEB_HREFS.has(item.href) ? "enligne" : (ADMIN_NAV_GROUP_OF[item.href] ?? "gestion")
    const list = buckets.get(groupId) ?? []
    list.push(item)
    buckets.set(groupId, list)
  }
  const groups: AdminNavGroup[] = []
  for (const id of ADMIN_NAV_GROUP_ORDER) {
    const items = buckets.get(id)
    if (items && items.length > 0) groups.push({ id, label: ADMIN_NAV_GROUP_LABELS[id], items })
  }
  return groups
}

/* ------------------------------------------------------------------------- */
/*  L77 — navigation « Aujourd'hui · Agenda · (+) · Clients · Plus ».         */
/*  Les liens métier viennent toujours de `buildAdminNav` (mêmes règles).     */
/* ------------------------------------------------------------------------- */

export type MainNavIcon = AdminNavIcon | "today" | "more" | "export" | "reviews" | "seo" | "blog" | "flow" | "shop" | "campaigns"

/** L78 (décision L56) : sites sur mesure sans blog — pas d'entrée « Blog » dans « Plus ». */
const SITE_KEYS_WITHOUT_BLOG = new Set(["cleanyzer", "rozan"])

/** L184 : sites sur mesure dont les prix sont modifiables (mêmes clés que `prices.server.ts`). */
const SITE_KEYS_WITH_PRICES = new Set(["cleanyzer", "rozan", "spirit-acs"])

/** L125 : assistant Flow — jamais pour Spirit ACS (écran d'accueil à part). */
export function showFlow(opts: { customSiteKey: string | null; flow?: boolean }): boolean {
  return opts.flow !== false && opts.customSiteKey !== "spirit-acs"
}

export type MainNavItem = { href: string; label: string; icon: MainNavIcon }

export type PlusItem = MainNavItem & {
  hint?: string
  /** Téléchargement de fichier : lien classique, jamais de navigation client. */
  download?: boolean
}

export type PlusGroup = { id: "activite" | "connaitre" | "reglages"; label: string; items: PlusItem[] }

/** Entrées principales (barre mobile et haut du menu ordinateur), communes à tous. */
export function buildMainNav(): MainNavItem[] {
  return [
    { href: "/admin", label: "Aujourd'hui", icon: "today" },
    { href: "/admin/calendrier", label: "Agenda", icon: "calendar" },
    { href: "/admin/clients", label: "Clients", icon: "clients" },
    { href: "/admin/plus", label: "Plus", icon: "more" },
  ]
}

/** L93 — menu du Collaborateur : uniquement ce que `lib/team/permissions.ts` lui ouvre. */
export function buildEmployeeMainNav(): MainNavItem[] {
  return [
    { href: "/admin/calendrier", label: "Agenda", icon: "calendar" },
    { href: "/admin/reservations", label: "Rendez-vous", icon: "today" },
    { href: "/admin/clients", label: "Clients", icon: "clients" },
  ]
}

/** Rubriques de la page « Plus » (reprises telles quelles par le menu ordinateur). */
export function buildPlusGroups(opts: {
  intent: OnboardingIntentValue | null
  customSiteKey: string | null
  bookingDistributionMode?: string | null
  /** Droit d'export lu côté serveur (OWNER/ADMIN/super-admin, comme la route `/admin/export`). Défaut : oui. */
  canExport?: boolean
  /** Droit `ad_campaigns` lu côté serveur par l'appelant. Défaut : oui ; `false` masque l'entrée (la page vérifie aussi). */
  adCampaigns?: boolean
  /** L125 : droit `flow` lu côté serveur. Défaut : oui (la page /admin/flow revérifie le droit). */
  flow?: boolean
  /** L111 : au moins une offre partenaire visible (lu côté serveur). Défaut : non (pas d'entrée sans catalogue). */
  shop?: boolean
  /** L93 : droit `team_members` lu côté serveur. Défaut : non (pas d'entrée « Équipe »). */
  team?: boolean
}): PlusGroup[] {
  const byHref = new Map(buildAdminNav(opts).map((i) => [i.href, i] as const))
  const fromNav = (href: string, label?: string, hint?: string): PlusItem[] => {
    const item = byHref.get(href)
    return item ? [{ ...item, label: label ?? item.label, hint }] : []
  }
  const settingsTab = (tab: string, label: string, icon: MainNavIcon): PlusItem[] =>
    findCategoryByTab(tab, opts.customSiteKey, opts.intent)
      ? [{ href: `/admin/parametres?tab=${tab}`, label, icon }]
      : []

  const groups: PlusGroup[] = [
    {
      id: "activite",
      label: "Mon activité",
      items: [
        ...fromNav("/admin/prestations", "Mes prestations", "Vos prestations et leurs prix"),
        ...fromNav("/admin/produits"),
        // L111 : toutes formules et tous rôles, seulement s'il existe une offre visible.
        ...(opts.shop === true ? [{ href: "/admin/boutique", label: "Boutique", icon: "shop" as const }] : []),
        ...fromNav("/admin/factures", "Devis & factures"),
        // L74 : cartes cadeaux, sous « Devis & factures » (masquées pour les tunnels historiques par baseAdminNav).
        ...fromNav("/admin/cartes-cadeaux"),
        ...(opts.canExport === false
          ? []
          : [{ href: "/admin/export", label: "Export de vos données", icon: "export" as const, download: true }]),
        ...fromNav("/admin/reservations", "Tous les rendez-vous"),
        ...fromNav("/admin/analyse", "Statistiques"),
        ...fromNav("/admin/demandes", "Demandes spéciales"),
        ...fromNav("/admin/leads"),
        ...fromNav("/admin/abonnements-clients"),
      ],
    },
    {
      id: "connaitre",
      label: "Me faire connaître",
      items: [
        // L127 (décision de Clément : sans sous-titre) ; L125 : masqué sans le droit `flow` ou sur Spirit ACS (showFlow)
        ...(showFlow(opts) ? [{ href: "/admin/flow", label: "Flow", icon: "flow" as const }] : []),
        // L155 : « Bonnes pratiques » sous Flow, masquée comme Flow (avec phrase d'aide, exigée par L106).
        ...(showFlow(opts) ? [{ href: "/admin/flow/bonnes-pratiques", label: "Bonnes pratiques", icon: "flow" as const }] : []),
        ...fromNav(webNavItem(opts.intent).href),
        // L184 : `canExport` porte la même règle de rôle (OWNER/ADMIN/super-admin) que l'écran.
        ...(SITE_KEYS_WITH_PRICES.has(opts.customSiteKey ?? "") && opts.canExport !== false
          ? [{ href: "/admin/prix-site", label: "Prix de mon site", icon: "web" as const }]
          : []),
        ...fromNav(BOOKING_LINK_NAV_ITEM.href),
        // L78 : « Référencement » et « Blog » sous « Mon site » (pas d'entrée dans le menu principal).
        { href: "/admin/referencement", label: "Référencement", icon: "seo" as const },
        ...(SITE_KEYS_WITHOUT_BLOG.has(opts.customSiteKey ?? "")
          ? []
          : [{ href: "/admin/blog", label: "Blog", icon: "blog" as const }]),
        ...fromNav("/admin/offres"),
        ...settingsTab("reviews", "Avis clients", "reviews"),
        // L175 : centre de formation gratuit, ouvert à tous les forfaits (aucune vérification de plan).
        // L'adresse admin ne fait que rediriger vers /formation : « Plus » garde `?tenant=` et les sous-domaines.
        { href: "/admin/formation", label: "Formation", icon: "blog" as const },
        // Un tenant au site 100 % personnalisé l'a déjà : pas de proposition en double.
        ...(opts.customSiteKey
          ? []
          : [{ href: "/admin/site-personnalise", label: "Site personnalisé", icon: "web" as const }]),
        // L100 — Campagnes pub (la page vérifie le droit `ad_campaigns` côté serveur).
        ...(opts.adCampaigns === false
          ? []
          : [{ href: "/admin/campagnes", label: "Campagnes pub", icon: "campaigns" as const }]),
      ],
    },
    {
      id: "reglages",
      label: "Réglages",
      items: [
        ...settingsTab("payments", "Paiements en ligne", "billing"),
        ...fromNav("/admin/mon-agenda", "Mon agenda"),
        ...fromNav("/admin/parametres", "Tous les réglages"),
        ...fromNav("/admin/abonnement"),
        // L93 — « Équipe » : droit `team_members` lu côté serveur (la page revérifie).
        ...(opts.team ? [{ href: "/admin/equipe", label: "Équipe", icon: "clients" as const }] : []),
      ],
    },
  ]
  return groups.filter((g) => g.items.length > 0)
}

/**
 * L106 — phrase d'aide sous chaque entrée de la page « Plus » (pas dans le menu ordinateur).
 * Indexée par route ; l'entrée « web » suit le parcours via son libellé.
 */
const PLUS_HINTS: Readonly<Record<string, string>> = {
  "/admin/flow/bonnes-pratiques": "Les astuces du terrain, par thème",
  "/admin/prestations": "Vos prestations et leurs prix",
  "/admin/produits": "Ce que vous vendez en plus",
  "/admin/factures": "Créer, envoyer et suivre vos documents",
  "/admin/export": "Télécharger vos clients, rendez-vous et factures",
  "/admin/reservations": "Passés, à venir et annulés",
  "/admin/analyse": "Chiffre d'affaires, visites et rendez-vous",
  "/admin/demandes": "Les demandes de devis de vos clients",
  "/admin/leads": "Les contacts à rappeler",
  "/admin/abonnements-clients": "Les formules d'entretien de vos clients",
  "/admin/ma-reservation": "Votre lien de réservation et votre QR code",
  "/admin/mon-lien": "Le lien à partager pour réserver en ligne",
  "/admin/prix-site": "Modifier les prix affichés sur votre site",
  "/admin/offres": "Codes promo et réductions",
  "/admin/cartes-cadeaux": "Vendre et suivre vos cartes cadeaux",
  "/admin/boutique": "Les offres de nos partenaires",
  "/admin/referencement": "Être trouvé sur Google",
  "/admin/blog": "Écrire et publier des articles",
  "/admin/formation": "Parcours de 90 jours, calculateurs, checklists",
  "/admin/campagnes": "Faire connaître vos prestations avec une publicité",
  "/admin/parametres?tab=reviews": "Demander et afficher des avis",
  "/admin/site-personnalise": "Un site à votre image, fait pour vous",
  "/admin/parametres?tab=payments": "Acomptes et paiement en ligne",
  "/admin/mon-agenda": "Relier votre agenda de téléphone",
  "/admin/parametres": "Entreprise, horaires, lieu, factures…",
  "/admin/abonnement": "Votre formule DetailFlow",
}

export function plusHint(item: Pick<PlusItem, "href" | "label" | "hint">): string {
  if (item.hint) return item.hint
  if (item.href === "/admin/page-publique") {
    return item.label === "Mon site" ? "Modifier votre page visible par les clients" : "Votre page visible par les clients"
  }
  return PLUS_HINTS[item.href] ?? ""
}

/** « Une question ? Nous écrire » (adresse déjà utilisée par le formulaire d'assistance). */
export const PLUS_SUPPORT = {
  label: "Une question ? Nous écrire",
  hint: "Ouvre votre messagerie",
  href: "mailto:support@detailflow.fr",
} as const

/** Même règle que la route `/admin/export` (qui garde son 403). */
export function canExportData(ctx: { role: string | null | undefined; isSuperAdmin?: boolean }): boolean {
  return ctx.role === "OWNER" || ctx.role === "ADMIN" || Boolean(ctx.isSuperAdmin)
}

/** « Itinéraire » : seulement pour un detailer qui se déplace (réglage « Lieu »). */
export function showDirections(config: { mobileEnabled: boolean }): boolean {
  return config.mobileEnabled
}
