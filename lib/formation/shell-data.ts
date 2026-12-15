/**
 * L189 — Données du cadre « appli » de la formation : onglets, chemin public, liste de recherche.
 * Contenu public uniquement (étapes, outils, conseils) : aucune donnée d'utilisateur, aucun appel serveur.
 */
import { STEPS, TOOLS, libraryItems } from "./content"
import { BRAND_ASSETS } from "@/lib/brand"
import { stepPath } from "./seo"

export const TABS = [
  { id: "accueil", href: "/formation", label: "Accueil" },
  { id: "parcours", href: "/formation/parcours", label: "Parcours" },
  { id: "outils", href: "/formation/outils", label: "Outils", sideLabel: "Tes outils" },
  { id: "bibliotheque", href: "/formation/bibliotheque", label: "Conseils", sideLabel: "Bibliothèque" },
] as const

export type SearchEntry = { kind: "Étape" | "Outil" | "Conseil"; title: string; href: string }

/** Manifeste de l'appli Formation (servi par `app/formation/manifest.webmanifest/route.ts`). */
export const FORMATION_MANIFEST = {
  id: "/formation",
  name: "Formation DetailFlow",
  short_name: "Formation",
  description: "Le centre de formation gratuit des detailers : parcours, outils et conseils.",
  start_url: "/formation",
  // Sans barre finale : « /formation » doit être DANS la portée (sinon Chromium retombe sur « / » et couvre tout le site).
  scope: "/formation",
  display: "standalone",
  orientation: "any",
  background_color: "#070B16",
  theme_color: "#070B16",
  lang: "fr",
  icons: [
    { src: BRAND_ASSETS.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
    { src: BRAND_ASSETS.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
    { src: BRAND_ASSETS.iconMaskable512, sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
}

export function searchEntries(): SearchEntry[] {
  return [
    ...STEPS.map((s) => ({ kind: "Étape" as const, title: s.title, href: stepPath(s.key) })),
    ...TOOLS.filter((t) => t.ready).map((t) => ({ kind: "Outil" as const, title: t.title, href: `/formation/outils/${t.id}` })),
    ...libraryItems().map((c) => ({ kind: "Conseil" as const, title: c.title, href: `/formation/bibliotheque#c-${c.id}` })),
  ]
}
