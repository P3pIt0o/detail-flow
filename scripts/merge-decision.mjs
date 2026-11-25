#!/usr/bin/env node
// L63 — Décision pure « fusionner ou non ». Elle décide, elle ne fusionne pas (aucun git, aucun réseau).
// Fail-closed : toute information manquante ou douteuse = refus.
// Usage : node scripts/merge-decision.mjs <entrée.json>   (code de sortie 0 = fusion autorisée, 1 = refus)
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

const REVIEWERS = ["metier", "securite", "verificateur"]

function reviewOk(r) {
  return !!r && r.verdict === "OK" && r.bloquant === 0 && r.majeur === 0
}

/**
 * @param {{
 *  ci?: string, smoke?: string, smokeIncomplete?: boolean, risk?: string, touchesData?: boolean, tenantIsolationTests?: boolean,
 *  touchesHooks?: boolean, migration?: {present?: unknown, neonBackupBranch?: string},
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
  if (!["faible", "moyen", "critique"].includes(risk)) reasons.push("niveau de risque inconnu")
  // Fail-closed : l'info « migration » doit être explicite (present === false), sinon branche de sauvegarde valide.
  if (migration?.present !== false) {
    const b = migration?.neonBackupBranch
    if (migration?.present !== true || typeof b !== "string" || !/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._\/-]{2,99}$/.test(b)) {
      reasons.push("migration absente/inconnue, ou sans branche de sauvegarde Neon journalisée valide")
    }
  }
  if (risk === "critique") {
    for (const k of REVIEWERS) {
      if (!reviewOk(reviews?.[k])) reasons.push(`relecture « ${k} » absente, non OK, ou avec BLOQUANT/MAJEUR`)
    }
    if (touchesData !== false && tenantIsolationTests !== true) {
      reasons.push("tests d'isolation tenant A/B absents pour un lot touchant données/API")
    }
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
