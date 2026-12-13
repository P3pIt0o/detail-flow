/**
 * L175 — SEO de la formation : pages d'étape indexables en version résumée (titre + introduction) ;
 * le détail (méthode, outil, cases) n'est affiché qu'après connexion. Fichier pur.
 */
import type { MetadataRoute } from "next"
import { siteConfig } from "@/config/site"
import { STEPS } from "./content"

export const FORMATION_BASE_PATH = "/formation"

/** Adresse de repli, FIXE : jamais tirée de l'en-tête « host » du visiteur (un lien envoyé ne doit pas pouvoir pointer ailleurs). */
export function fallbackOrigin(): string {
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return process.env.NODE_ENV === "development" ? "http://localhost:3000" : siteConfig.seo.url
}

export function stepPath(stepKey: string): string {
  return `${FORMATION_BASE_PATH}/etape/${stepKey}`
}

export function formationSitemapEntries(baseUrl: string, now: Date = new Date()): MetadataRoute.Sitemap {
  const root = baseUrl.replace(/\/+$/, "")
  return [
    { url: `${root}${FORMATION_BASE_PATH}`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    ...STEPS.map((s) => ({ url: `${root}${stepPath(s.key)}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.5 })),
  ]
}

export function stepMetadata(step: { title: string; intro: string; key: string }) {
  return {
    title: `${step.title} — Formation DetailFlow`,
    description: step.intro,
    alternates: { canonical: stepPath(step.key) },
  }
}
