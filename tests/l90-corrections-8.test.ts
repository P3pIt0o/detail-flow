import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/** L90 — revue finale : textes de la maquette validée dans l'assistant. */
const wizard = readFileSync(join(process.cwd(), "components/admin/campaigns/campaign-wizard.tsx"), "utf8")

describe("L90 — assistant conforme à la maquette", () => {
  it("la mention des désinscrits (campagnes ou relances Flow) est toujours affichée", () => {
    expect(wizard).toContain("Désinscrits (campagnes ou relances Flow) exclus.")
  })

  it("la case de consentement reprend le texte validé", () => {
    expect(wizard).toContain("Je confirme que ces clients ont accepté de recevoir mes messages.")
  })

  it("à l'étape 1, le comptage ne dépend pas du texte du message en cours", () => {
    expect(wizard).toContain("step === 1 ? { ...draft, ...DEFAULT_TEMPLATES[channel] } : draft")
  })
})
