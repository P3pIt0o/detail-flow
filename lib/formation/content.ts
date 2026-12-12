/**
 * L175 — Chargement des contenus de la formation (fichiers `content/formation/*.json`, importés au build : aucun I/O).
 * Pour ajouter une étape ou un outil : modifier les fichiers JSON, pas ce code.
 */
import parcours from "@/content/formation/parcours.json"
import demarrer from "@/content/formation/etapes-demarrer.json"
import lancer from "@/content/formation/etapes-lancer.json"
import conseils from "@/lib/flow/packs/detailing/conseils-techniques.json"
import type { Checklist, PathMeta, Step, ToolEntry } from "./types"

export const PATHS = parcours.paths as PathMeta[]
export const TOOLS = parcours.outils as ToolEntry[]
export const CHECKLISTS = parcours.checklists as Checklist[]
/** Rubriques annoncées, vides pour l'instant : visibles avec « Bientôt ». */
export const COMING_SOON = parcours.bientot as string[]
export const STEPS = [...(demarrer as Step[]), ...(lancer as Step[])]

export function stepsOfPath(pathId: string): Step[] {
  return STEPS.filter((s) => s.path === pathId)
}

export function getStep(key: string): Step | null {
  return STEPS.find((s) => s.key === key) ?? null
}

export function getPath(id: string): PathMeta | null {
  return PATHS.find((p) => p.id === id) ?? null
}

export function getChecklist(id: string): Checklist | null {
  return CHECKLISTS.find((c) => c.id === id) ?? null
}

/** Identifiant stable d'une case : `etape/case`. Seules les cases réellement écrites dans le contenu sont acceptées. */
export function isKnownCheck(stepKey: string, itemKey: string): boolean {
  const step = getStep(stepKey)
  if (step) return step.checks.some((c) => c.key === itemKey)
  const list = getChecklist(stepKey.replace(/^outil:/, ""))
  return stepKey.startsWith("outil:") && !!list && list.items.some((i) => i.key === itemKey)
}

export type LibraryItem = { id: string; theme: string; title: string; text: string }

/** Bibliothèque : conseils de terrain du pack Flow (conseils pratiques, jamais des garanties). */
export function libraryItems(): LibraryItem[] {
  return (conseils.conseils as Array<{ theme: string; titre: string; texte: string }>).map((c, i) => ({
    id: String(i),
    theme: c.theme,
    title: c.titre,
    text: c.texte,
  }))
}
