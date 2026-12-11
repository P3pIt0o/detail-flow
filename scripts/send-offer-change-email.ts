/**
 * L112 — SCRIPT MANUEL : prévenir les abonnés payants actuels (ancien prix) de l'offre unique.
 *
 * - Simulation PAR DÉFAUT : affiche seulement le nombre d'entreprises visées (aucune adresse affichée).
 * - Envoi réel UNIQUEMENT avec `--send`, lancé par Clément après validation du texte (lib/email/offer-change.ts).
 * - Lecture seule en base (SELECT) ; aucune écriture.
 *
 * Exécution (depuis un terminal du développeur, base de PRODUCTION seulement après validation) :
 *   npx tsx scripts/send-offer-change-email.ts          # simulation
 *   npx tsx scripts/send-offer-change-email.ts --send   # envoi réel
 *
 * Journaux : uniquement des compteurs et des identifiants techniques d'entreprise (jamais d'e-mail en clair).
 */

import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies, companyMembers, user } from "@/lib/db/schema"
import { resolveAllInIntervalForPriceId } from "@/lib/billing/config"
import { sendEmail } from "@/lib/email/send"
import { runOfferChangeEmail, type OfferChangeCandidate } from "@/lib/email/offer-change"

async function main() {
  const dryRun = !process.argv.includes("--send")
  const rows = await db
    .select({
      companyId: companies.id,
      companyName: companies.name,
      ownerEmail: user.email,
      billingMode: companies.billingMode,
      licensePlan: companies.licensePlan,
      stripeSubscriptionId: companies.stripeSubscriptionId,
      subscriptionStatus: companies.subscriptionStatus,
      subscriptionPriceId: companies.subscriptionPriceId,
    })
    .from(companies)
    .innerJoin(companyMembers, and(eq(companyMembers.companyId, companies.id), eq(companyMembers.role, "OWNER")))
    .innerJoin(user, eq(user.id, companyMembers.userId))
    .where(and(eq(companies.billingMode, "subscription"), inArray(companies.licensePlan, ["PRO", "BUSINESS", "ENTERPRISE"])))

  const candidates: OfferChangeCandidate[] = rows.map((r) => ({
    companyId: r.companyId,
    companyName: r.companyName,
    ownerEmail: r.ownerEmail,
    billingMode: r.billingMode,
    licensePlan: r.licensePlan,
    stripeSubscriptionId: r.stripeSubscriptionId,
    subscriptionStatus: r.subscriptionStatus,
    onAllInPrice: resolveAllInIntervalForPriceId(r.subscriptionPriceId) !== null,
  }))

  const report = await runOfferChangeEmail({ rows: candidates, dryRun, send: (args) => sendEmail(args) })
  console.log(`[DetailFlow] Mode : ${report.mode} — entreprises visées : ${report.targeted}`)
  if (!dryRun) {
    console.log(`[DetailFlow] Envoyés : ${report.sent} — échecs : ${report.failed.length}`)
    if (report.failed.length > 0) console.log(`[DetailFlow] Entreprises en échec (id) : ${report.failed.join(", ")}`)
  } else {
    console.log("[DetailFlow] Simulation : aucun e-mail envoyé. Relancez avec --send pour envoyer.")
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(`[DetailFlow] Échec : ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
