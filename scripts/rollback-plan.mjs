#!/usr/bin/env node
// L63 — Plan de retour arrière si le smoke prod échoue. PRÉPARE seulement : n'exécute aucune commande git,
// n'écrit ni sur Neon ni sur Stripe. Jamais de push --force.
// Usage : node scripts/rollback-plan.mjs --merge-commit <sha> [--smoke-ok] [--migration] [--neon-branch <nom>] [--notify]
import { pathToFileURL } from "node:url"
import { sendNotification } from "./notify.mjs"

const SHA = /^[0-9a-f]{7,40}$/i
const BRANCH = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._\/-]{2,99}$/

/**
 * @param {{mergeCommit: string, smokeOk: boolean, migration?: {done?: boolean, neonBackupBranch?: string}}} p
 */
export function buildRollbackPlan({ mergeCommit, smokeOk, migration }) {
  if (typeof mergeCommit !== "string" || !SHA.test(mergeCommit)) throw new Error("identifiant de commit invalide")
  if (smokeOk) return { needed: false, commands: [], notes: [], notification: null }

  // Fusion en squash = un seul parent : `git revert <sha>` (pas de `-m`). Le développeur relit et lance lui-même.
  const commands = [`git revert ${mergeCommit}`]
  const notes = ["Relire puis lancer la commande à la main : le script ne l'exécute pas."]
  // Un nom mal formé ne doit pas faire perdre l'alerte : on avertit sans jamais le recopier.
  const branch = migration?.neonBackupBranch
  if (branch && !BRANCH.test(branch)) {
    notes.push("Nom de branche de sauvegarde Neon mal formé (non recopié) : à vérifier à la main.")
  } else if (migration?.done) {
    notes.push(
      branch
        ? `Migration appliquée : branche de sauvegarde Neon « ${branch} » à restaurer si besoin.`
        : "Migration appliquée mais aucune branche de sauvegarde Neon journalisée : à vérifier avant tout retour arrière.",
    )
  }
  return {
    needed: true,
    commands,
    notes,
    notification: {
      title: "DetailFlow : smoke prod en échec",
      message: `Retour arrière préparé pour ${mergeCommit.slice(0, 7)}. ${notes.join(" ")}`.slice(0, 500),
    },
  }
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > -1 ? process.argv[i + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const plan = buildRollbackPlan({
      mergeCommit: arg("merge-commit"),
      smokeOk: process.argv.includes("--smoke-ok"),
      migration: process.argv.includes("--migration")
        ? { done: true, neonBackupBranch: arg("neon-branch") }
        : undefined,
    })
    console.log(JSON.stringify(plan, null, 2))
    if (plan.needed && process.argv.includes("--notify")) {
      const r = await sendNotification(plan.notification)
      console.log(r.sent ? "Notification envoyée." : `Notification non envoyée : ${r.reason}`)
    }
    process.exit(plan.needed ? 1 : 0)
  } catch (e) {
    console.error(`Plan impossible : ${e.message}`)
    process.exit(2)
  }
}
