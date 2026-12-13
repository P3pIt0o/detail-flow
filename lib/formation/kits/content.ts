/**
 * L178 — Kits PDF : catalogue (`content/formation/kits.json`), lecture des textes markdown et remplissage des champs.
 * Les fichiers sont lus une fois au chargement (inclus dans les fonctions serveur par `next.config.mjs`).
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import catalogue from "@/content/formation/kits.json"
import { LATE_PAYMENT_PENALTIES_MENTION } from "@/lib/invoice/legal-mentions"

export type Block =
  | { type: "h2" | "p" | "code"; text: string }
  | { type: "ul" | "ol" | "check"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "formules" | "qr" }

/** `document` : titre imprimé d'un document remis au client (sans résumé ni marque Formation). */
export type Kit = { ordre: number; id: string; titre: string; document?: string; resume: string; juridique: boolean; blocks: Block[] }

/** Rubrique des consignes au detailer, sur une page à part. */
export const FOR_YOU = "Pour toi (à ne pas remettre au client)"

/** Champ absent ou vide = ligne à remplir à la main. */
export type KitProfile = {
  fields: Partial<Record<string, string>>
  formules: Array<{ nom: string; contenu: string; prix: string }>
  /** data URL PNG ou JPEG. */
  logo: string | null
}

export const LEGAL_NOTE = "Modèle à adapter. Ne remplace pas un conseil juridique. Vérifié le 11/12/2026"

const OFFICIAL_URL = /https:\/\/(entreprendre\.service-public\.gouv\.fr|www\.service-public\.gouv\.fr|(www\.)?economie\.gouv\.fr|www\.justice\.fr|www\.impots\.gouv\.fr|www\.cnil\.fr)\//

const cells = (line: string) => line.slice(1, -1).split("|").map((c) => c.trim())
const LIST = [
  ["check", /^- \[ \] /],
  ["ul", /^- /],
  ["ol", /^\d+\. /],
] as const

function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r/g, "").replace(/^---\n[\s\S]*?\n---\n/, "").split("\n")
  const blocks: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const list = LIST.find(([, rx]) => rx.test(line))
    if (line.startsWith("```")) {
      const code: string[] = []
      while (++i < lines.length && !lines[i].startsWith("```")) code.push(lines[i])
      blocks.push({ type: "code", text: code.join("\n") })
    } else if (line.startsWith("## ")) blocks.push({ type: "h2", text: line.slice(3) })
    else if (line === "{{formules}}") blocks.push({ type: "formules" })
    else if (line === "{{qr}}") blocks.push({ type: "qr" })
    else if (line.startsWith("|")) {
      const rows: string[][] = []
      for (; i < lines.length && lines[i].trim().startsWith("|"); i++) {
        const row = lines[i].trim()
        if (!/^\|(\s*:?-+:?\s*\|)+$/.test(row)) rows.push(cells(row))
      }
      i--
      blocks.push({ type: "table", head: rows[0], rows: rows.slice(1) })
    } else if (list) {
      const [type, rx] = list
      const last = blocks.at(-1)
      const item = line.replace(rx, "")
      if (last && last.type === type) last.items.push(item)
      else blocks.push({ type, items: [item] })
    } else blocks.push({ type: "p", text: line })
  }
  return blocks
}

const read = (file: string) => readFileSync(path.join(process.cwd(), "content/formation", file), "utf8")

export const KITS: Kit[] = catalogue.map(({ fichiers, ...kit }) => ({ ...kit, blocks: fichiers.flatMap((f) => parseMarkdown(read(f))) }))

export function getKit(id: string): Kit | null {
  return KITS.find((k) => k.id === id) ?? null
}

/** Un document juridique doit citer au moins un lien officiel. */
export function kitProblems(kit: Kit): string[] {
  return kit.juridique && !OFFICIAL_URL.test(JSON.stringify(kit.blocks)) ? [`${kit.id} : aucun lien officiel`] : []
}

const BLANK = "______________"
/** Champs entre crochets des textes L176. « [Prénom] » désigne le destinataire : jamais remplacé. */
const BRACKETS: Record<string, string> = { "Prénom Nom": "nom", entreprise: "entreprise", "téléphone": "telephone", ville: "ville", lien: "avis" }

/** Nom et « EI » pour une entreprise individuelle seulement ; forme inconnue = ligne à remplir. */
function seller(value: (key: string) => string | undefined): string {
  const company = value("entreprise") || BLANK
  const forme = value("forme")
  if (!forme) return `${company} - ${BLANK}`
  return forme.endsWith("(EI)") ? `${company} - ${value("proprietaire") || BLANK} EI` : company
}

export function renderText(text: string, profile: KitProfile | null): string {
  const value = (key: string) =>
    key === "vendeur" ? seller(value) : profile && Object.hasOwn(profile.fields, key) ? profile.fields[key] : undefined
  return text
    .replace(/\{\{([\w-]+)\}\}/g, (_, key: string) => (key === "penalites" ? LATE_PAYMENT_PENALTIES_MENTION : value(key) || BLANK))
    .replace(/\[(Prénom Nom|entreprise|téléphone|ville|lien)\]/g, (all, name: string) => value(BRACKETS[name]) || all)
}
