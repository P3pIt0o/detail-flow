#!/usr/bin/env node
// L63 — Décision pure « fusionner ou non ». Elle décide, elle ne fusionne pas (aucun git, aucun réseau).
// Fail-closed : toute information manquante ou douteuse = refus.
// Usage : node scripts/merge-decision.mjs <entrée.json>   (code de sortie 0 = fusion autorisée, 1 = refus)
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

const REVIEWERS = ["metier", "securite", "verificateur"]

// Fichiers qui font les garde-fous : les modifier demande toujours une validation humaine.
const GUARD_PATTERNS = [
  /^\.claude\//,
  /(^|\/)CLAUDE\.md$/,
  /^\.github\//,
  /^scripts\/(merge-decision|smoke|notify|rollback-plan|ci-check|ci-db-guard)\.mjs$/,
  /^tests\/known-failures\.json$/,
  /^(package\.json|tsconfig\.json|vitest\.config\.ts)$/,
]

// Chemin relatif à la racine du dépôt, tel que le donne git (ni « ./ », ni « .. », ni chemin absolu).
function repoPath(f) {
  return typeof f === "string" && f.split("/").every((part) => part !== "" && part !== "." && part !== "..")
}

function reviewOk(r) {
  return !!r && r.verdict === "OK" && r.bloquant === 0 && r.majeur === 0
}

/**
 * @param {{
 *  ci?: string, smoke?: string, smokeIncomplete?: boolean, risk?: string, touchesData?: boolean, tenantIsolationTests?: boolean,
 *  touchesHooks?: boolean, changedFiles?: string[], migration?: {present?: unknown, neonBackupBranch?: string},
 *  reviews?: Record<string, {verdict?: string, bloquant?: number, majeur?: number}|undefined>
 * }} [input]
 * @returns {{merge: boolean, reasons: string[]}}
 */
export function decideMerge(input) {
  const reasons = []
  if (!input || typeof input !== "object") return { merge: false, reasons: ["entrée absente"] }
  const { ci, smoke, risk, touchesData, tenantIsolationTests, touchesHooks, migration, reviews } = input

  if (ci !== "success") reasons.push("CI GitHub non verte")
  if (smoke !== "ok") reasons.push("smoke Preview non OK")
  // Un smoke « OK PARTIEL » (contrôles non configurés) n'est pas une preuve : l'info doit être explicite.
  if (input.smokeIncomplete !== false) reasons.push("smoke incomplet ou information absente (lancer le smoke en --strict)")
  if (touchesHooks !== false) reasons.push("le lot touche .claude/hooks/** (ou l'info manque) : jamais de fusion automatique")
  // changedFiles : sortie de « git diff --name-only --no-renames base...HEAD » (un renommage donne les deux chemins).
  const files = input.changedFiles
  if (!Array.isArray(files) || files.length === 0 || !files.every(repoPath)) {
    reasons.push("liste des fichiers modifiés absente ou mal formée : garde-fous non vérifiables")
  } else {
    const guards = files.filter((f) => GUARD_PATTERNS.some((p) => p.test(f)))
    if (guards.length) reasons.push(`le lot modifie un garde-fou (${guards.join(", ")}) : validation humaine`)
  }
  if (!["faible", "moyen", "critique"].includes(risk)) reasons.push("niveau de risque inconnu")
  // Les migrations restent manuelles : fusion automatique seulement si l'absence de migration est explicite.
  if (migration?.present !== false) {
    reasons.push("migration présente ou information absente : migrations manuelles, pas de fusion automatique")
  }
  if (risk === "critique") {
    for (const k of REVIEWERS) {
      if (!reviewOk(reviews?.[k])) reasons.push(`relecture « ${k} » absente, non OK, ou avec BLOQUANT/MAJEUR`)
    }
  }
  // Isolation exigée quel que soit le risque ; information absente = lot considéré comme touchant les données.
  if (touchesData !== false && tenantIsolationTests !== true) {
    reasons.push("tests d'isolation tenant A/B absents pour un lot touchant données/API")
  }
  return { merge: reasons.length === 0, reasons }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input
  try {
    input = JSON.parse(readFileSync(process.argv[2], "utf8"))
  } catch {
    input = undefined
  }
  const d = decideMerge(input)
  console.log(d.merge ? "FUSION AUTORISÉE" : `FUSION REFUSÉE : ${d.reasons.join(" ; ")}`)
  process.exit(d.merge ? 0 : 1)
}
