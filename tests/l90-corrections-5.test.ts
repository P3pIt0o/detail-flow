import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  CAMPAIGN_HOURLY_WINDOW_MS,
  buildSmsText,
  campaignSummary,
  channelForContinue,
} from "@/lib/campaigns/core"

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")

describe("L90 — corrections de la 5e revue", () => {
  it("le SMS contient le lien de réservation suivi, avant le lien de désinscription", () => {
    const t = buildSmsText("Réservez en ligne.", {
      firstName: "Camille",
      companyName: "Lavage Pro",
      bookingUrl: "https://x.fr/c/abc",
      unsubscribeUrl: "https://x.fr/u/abc",
    })
    expect(t).toBe("Lavage Pro : Réservez en ligne.\nRéserver : https://x.fr/c/abc\nSe désinscrire : https://x.fr/u/abc")
  })

  it("l'historique d'une campagne SMS affiche les réservations venues du lien, sans parler d'ouvertures", () => {
    const s = campaignSummary(
      { segment: "all", serviceName: null, channel: "sms", status: "done", scheduledAt: new Date(), recipientsCount: 3, sent: 3, failed: 0, uncertain: 0, unsubscribed: 0, pending: 0, bookingsFromLink: 2 },
      "Europe/Paris",
    )
    expect(s.detail).toContain("2 réservations depuis le lien")
    expect(s.detail).not.toContain("ouvertures")
  })

  it("étape 1 : des clients joignables par SMS seulement ne bloquent pas l'assistant", () => {
    expect(channelForContinue("email", 0, 4)).toBe("sms")
    expect(channelForContinue("sms", 0, 4)).toBe("email")
    expect(channelForContinue("email", 2, 4)).toBe("email")
    expect(channelForContinue("email", 0, 0)).toBeNull()
    expect(channelForContinue("email", 0, null)).toBeNull()
  })

  it("la fenêtre de la limite horaire laisse une marge au cron de 30 minutes", () => {
    expect(CAMPAIGN_HOURLY_WINDOW_MS).toBeGreaterThan(30 * 60_000)
    expect(CAMPAIGN_HOURLY_WINDOW_MS).toBeLessThan(60 * 60_000)
  })

  it("la page des prix ne promet aucune automatisation des campagnes", () => {
    expect(read("components/marketing/v4/pricing-data.ts")).not.toContain("Automatisez certaines relances")
  })

  it("l'annulation prévient que des messages en cours d'envoi peuvent encore partir", () => {
    expect(read("components/admin/campaigns/cancel-campaign-button.tsx")).toContain("peuvent encore partir")
  })
})
