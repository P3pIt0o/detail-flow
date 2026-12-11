import { MAX_CAPTION_LENGTH } from "./config"
import type { FlowSocialPack } from "./pack-types"

/**
 * L127 — légende proposée à partir des modèles du pack (prestation, ville, mots-clés).
 * Aucune IA externe ; le pro peut la modifier avant publication. Fichier PUR.
 */

const MAX_HASHTAGS = 30

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

/** Mot-clé utilisable : minuscules, sans accents, lettres et chiffres seulement. */
export function toHashtag(s: string): string {
  return fold(s).replace(/[^a-z0-9]/g, "")
}

function clean(s: string | null | undefined): string {
  return (s ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)
}

export function buildCaption(pack: FlowSocialPack, input: { serviceName?: string | null; city?: string | null }): string {
  const service = clean(input.serviceName)
  const city = clean(input.city)
  const cityPart = city ? pack.caption.city.replace("{city}", city) : ""
  const first = (service ? pack.caption.withService : pack.caption.withoutService)
    .replace("{service}", service)
    .replace("{city}", cityPart)

  const tags: string[] = [...pack.baseHashtags]
  const folded = fold(service)
  for (const k of pack.keywordHashtags) {
    if (k.words.some((w) => folded.includes(fold(w)))) tags.push(...k.tags)
  }
  if (city) tags.push(city)
  const unique = [...new Set(tags.map(toHashtag).filter(Boolean))].slice(0, MAX_HASHTAGS)

  const lines = [first, pack.caption.callToAction, unique.map((t) => `#${t}`).join(" ")].filter(Boolean)
  return lines.join("\n").slice(0, MAX_CAPTION_LENGTH)
}

/** Légende saisie : texte simple, longueur bornée ; null si vide. */
export function normalizeCaption(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const v = raw.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim()
  if (!v) return null
  return v.slice(0, MAX_CAPTION_LENGTH)
}
