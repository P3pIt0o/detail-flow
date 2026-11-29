import { toHashtag } from "./caption"
import { MAX_CAPTION_LENGTH } from "./config"
import { stripEmoji } from "./emoji"
import type { SocialLibrary } from "./pack-types"

/**
 * L134 — légende proposée à partir de la bibliothèque du pack (style par défaut) :
 * catégorie de la prestation, titre en rotation, légende à trous remplie avec les vraies
 * données, 6 mots-clés au plus. Aucun appel à l'IA. Fichier PUR (aucun texte métier ici).
 */

export type PostLayout = "side-by-side" | "swipe"
export const POST_LAYOUTS: readonly PostLayout[] = ["side-by-side", "swipe"]
/** Nombre de publications récentes relues pour la rotation des titres. */
export const ROTATION_WINDOW = 5
const MAX_HASHTAGS = 6

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

function words(s: string): string[] {
  return fold(s).split(/[^a-z0-9]+/).filter(Boolean)
}

function clean(s: string | null | undefined, max = 80): string {
  return stripEmoji(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
}

/** Mot-clé trouvé dans les mots de la prestation : mot entier ; début de mot s'il a 4 lettres ou plus. */
function hasKeyword(serviceWords: string[], keyword: string): boolean {
  const k = words(keyword)
  if (k.length === 0) return false
  if (k.length > 1) return ` ${serviceWords.join(" ")} `.includes(` ${k.join(" ")} `)
  const [w] = k
  return serviceWords.some((sw) => sw === w || (w.length >= 4 && sw.startsWith(w)))
}

/** Prestation → catégorie (ordre du pack, la plus précise d'abord) ; inconnue → catégorie par défaut. */
export function matchCategory(lib: SocialLibrary, serviceName: string | null | undefined): string {
  const sw = words(clean(serviceName, 200))
  if (sw.length > 0) {
    for (const cat of lib.categoryOrder) {
      if ((lib.categoryWords[cat] ?? []).some((k) => hasKeyword(sw, k))) return cat
    }
  }
  return lib.defaultCategory
}

export function defaultLayout(lib: SocialLibrary, category: string): PostLayout {
  return lib.sideBySideCategories.includes(category) ? "side-by-side" : "swipe"
}

export function parseLayout(v: unknown): PostLayout | null {
  return POST_LAYOUTS.includes(v as PostLayout) ? (v as PostLayout) : null
}

/** Durée lisible : « 45 min », « 1 h », « 4 h 30 » ; null si inconnue. */
export function formatDuration(min: number | null | undefined): string | null {
  if (typeof min !== "number" || !Number.isFinite(min) || min <= 0) return null
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const hours = Math.floor(m / 60)
  const rest = m % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`
}

const TOKEN_RX = /\{([^{}\s]+)\}/g

/**
 * Remplit une légende à trous. Une variable inconnue fait disparaître la phrase qui la contient
 * (seule la variable si elle forme une phrase à elle seule) ; paragraphe vide retiré ;
 * jamais d'accolade dans le résultat.
 */
export function fillTemplate(template: string, values: Record<string, string | null | undefined>): string {
  const known = (name: string) => {
    const v = values[name]
    return typeof v === "string" && v.trim() !== ""
  }
  const paragraphs = template.split(/\n{2,}/).map((p) => {
    // Variable seule entre deux phrases (ou seule dans le paragraphe) : retirée si inconnue.
    const lone = p.replace(/(^|[.!?]\s+)\{([^{}\s]+)\}(?=\s+\p{Lu}|\s*$)/gu, (m, before: string, name: string) =>
      known(name) ? m : before,
    )
    return lone
      .split(/(?<=[.!?])\s+/)
      .filter((s) => [...s.matchAll(TOKEN_RX)].every((t) => known(t[1])))
      .map((s) => s.replace(TOKEN_RX, (_m, name: string) => clean(values[name], 120)))
      .join(" ")
      .replace(/[{}]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  })
  return paragraphs.filter(Boolean).join("\n\n")
}

/** Titre : 1er non utilisé parmi les 5 dernières publications, sinon le moins récemment utilisé. */
export function pickTitle(titles: string[], recentCaptions: string[]): string {
  const recent = recentCaptions.slice(0, ROTATION_WINDOW).map((c) => (c ?? "").split("\n")[0].trim())
  const unused = titles.find((t) => !recent.includes(t.trim()))
  if (unused) return unused
  let best = titles[0] ?? ""
  let bestIndex = -1
  for (const t of titles) {
    const i = recent.indexOf(t.trim())
    if (i > bestIndex) {
      bestIndex = i
      best = t
    }
  }
  return best
}

export type HashtagInput = { model?: string | null; brand?: string | null; city?: string | null }

/** 6 mots-clés au plus : modèle, techniques de la catégorie, ville (toujours gardée), base. */
export function buildLibraryHashtags(lib: SocialLibrary, category: string, input: HashtagInput): string[] {
  const max = Math.min(Math.max(1, lib.hashtags.max || MAX_HASHTAGS), MAX_HASHTAGS)
  const city = clean(input.city)
  const cityTag = city ? toHashtag(lib.hashtags.city.split(`{${lib.variables.city}}`).join(city)) : ""
  const base = new Set(lib.hashtags.base.map(toHashtag))
  // Modèle sans lettre (« 3008 ») : hashtag non cliquable sur Instagram → marque + modèle.
  const model = clean(input.model)
  const subjectTag = toHashtag(model && !/\p{L}/u.test(model) ? `${clean(input.brand)}${model}` : model || clean(input.brand))
  const pool: string[] = []
  for (const t of [subjectTag, ...(lib.hashtags.byCategory[category] ?? []).map(toHashtag), ...base]) {
    if (t && t !== cityTag && !pool.includes(t)) pool.push(t)
  }
  const picked = pool.slice(0, cityTag ? max - 1 : max)
  const head = picked.filter((t) => !base.has(t))
  const tail = picked.filter((t) => base.has(t))
  return [...head, ...(cityTag ? [cityTag] : []), ...tail]
}

export type LibraryCaptionInput = {
  serviceName?: string | null
  city?: string | null
  /** Marque et modèle tels qu'affichés (« Peugeot 3008 »). */
  subject?: string | null
  model?: string | null
  brand?: string | null
  durationMin?: number | null
  /** Légendes des dernières publications de l'entreprise (la plus récente d'abord). */
  recentCaptions: string[]
}

export function buildLibraryCaption(
  lib: SocialLibrary,
  input: LibraryCaptionInput,
): { caption: string; category: string; layout: PostLayout } {
  const category = matchCategory(lib, input.serviceName)
  const v = lib.variables
  const title = pickTitle(lib.titles[category] ?? [], input.recentCaptions)
  const body = fillTemplate(lib.captions[category] ?? `{${v.title}}`, {
    [v.title]: title,
    [v.subject]: clean(input.subject, 60) || null,
    [v.city]: clean(input.city) || null,
    [v.duration]: formatDuration(input.durationMin),
    [v.service]: clean(input.serviceName) || null,
  })
  const tags = buildLibraryHashtags(lib, category, input)
  const text = [body, tags.map((t) => `#${t}`).join(" ")].filter(Boolean).join("\n\n")
  return { caption: stripEmoji(text).slice(0, MAX_CAPTION_LENGTH), category, layout: defaultLayout(lib, category) }
}
