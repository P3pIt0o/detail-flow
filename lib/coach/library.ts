import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { COACH_SEASONS, COACH_SIGNALS, isCoachTheme, type CoachTip, type TipLevel, type TipPlace } from "./types"

/**
 * L110 — bibliothèque de conseils (`content/conseils/*.md`, un fichier par
 * conseil). Format : en-tête `---` (id, theme, niveau, lieu, signal?, saison?,
 * action, action_label), puis `# Titre` et 3 à 5 lignes de texte.
 * Lue une fois par instance serveur ; un fichier invalide est ignoré (et
 * signalé par les tests), jamais affiché.
 */

export const CONSEILS_DIR = join(process.cwd(), "content", "conseils")

const LEVELS: readonly TipLevel[] = ["debutant", "confirme", "tous"]
const PLACES: readonly TipPlace[] = ["tous", "domicile", "atelier"]

export type ParseResult = { ok: true; tip: CoachTip } | { ok: false; error: string }

export function parseTip(source: string): ParseResult {
  const text = source.replace(/\r\n/g, "\n")
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  if (!m) return { ok: false, error: "en-tête absent" }
  const meta: Record<string, string> = {}
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue
    const i = line.indexOf(":")
    if (i <= 0) return { ok: false, error: `ligne d'en-tête invalide : ${line}` }
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  const body = m[2].split("\n").map((l) => l.trim()).filter(Boolean)
  const titleLine = body[0] ?? ""
  if (!titleLine.startsWith("# ")) return { ok: false, error: "titre absent" }
  const title = titleLine.slice(2).trim()
  const lines = body.slice(1)

  const id = meta.id ?? ""
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return { ok: false, error: "id invalide" }
  if (!isCoachTheme(meta.theme)) return { ok: false, error: "thème inconnu" }
  if (!LEVELS.includes(meta.niveau as TipLevel)) return { ok: false, error: "niveau inconnu" }
  if (!PLACES.includes(meta.lieu as TipPlace)) return { ok: false, error: "lieu inconnu" }
  const signal = meta.signal ?? null
  if (signal !== null && !(COACH_SIGNALS as readonly string[]).includes(signal)) return { ok: false, error: "signal inconnu" }
  const season = meta.saison ?? null
  if (season !== null && !(COACH_SEASONS as readonly string[]).includes(season)) return { ok: false, error: "saison inconnue" }
  const action = meta.action ?? ""
  if (!/^\/admin(\/[a-z0-9-]+)*(\?tab=[a-z-]+)?$/.test(action)) return { ok: false, error: "action invalide" }
  const actionLabel = meta.action_label ?? ""
  if (!actionLabel || actionLabel.length > 30) return { ok: false, error: "libellé d'action invalide" }
  if (!title || title.length > 70) return { ok: false, error: "titre trop long" }
  if (lines.length < 3 || lines.length > 5) return { ok: false, error: "3 à 5 lignes attendues" }
  if (lines.some((l) => l.length > 160)) return { ok: false, error: "ligne trop longue" }

  return {
    ok: true,
    tip: {
      id,
      theme: meta.theme,
      level: meta.niveau as TipLevel,
      place: meta.lieu as TipPlace,
      signal: signal as CoachTip["signal"],
      season: season as CoachTip["season"],
      title,
      lines,
      action,
      actionLabel,
    },
  }
}

export type LoadedLibrary = { tips: CoachTip[]; errors: Array<{ file: string; error: string }> }

export function loadLibraryFrom(dir: string): LoadedLibrary {
  const tips: CoachTip[] = []
  const errors: LoadedLibrary["errors"] = []
  const seen = new Set<string>()
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort()
  } catch {
    return { tips, errors: [{ file: dir, error: "dossier illisible" }] }
  }
  for (const file of files) {
    const r = parseTip(readFileSync(join(dir, file), "utf8"))
    if (!r.ok) errors.push({ file, error: r.error })
    else if (`${r.tip.id}.md` !== file) errors.push({ file, error: "id différent du nom de fichier" })
    else if (seen.has(r.tip.id)) errors.push({ file, error: "id en double" })
    else {
      seen.add(r.tip.id)
      tips.push(r.tip)
    }
  }
  return { tips, errors }
}

let cache: CoachTip[] | null = null

/** Conseils valides (mis en cache). */
export function getCoachLibrary(): CoachTip[] {
  if (!cache) {
    const { tips, errors } = loadLibraryFrom(CONSEILS_DIR)
    if (errors.length) console.error("[coach] conseils ignorés", { count: errors.length })
    cache = tips
  }
  return cache
}

export function findTip(id: string): CoachTip | null {
  return getCoachLibrary().find((t) => t.id === id) ?? null
}
