import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"

/** L175 — /demarrer avec une adresse déjà utilisée pour la formation, et libellé dans « Plus ». Base simulée. */
vi.mock("@/lib/db", () => ({ db: {}, pool: { query: async () => ({ rows: [] }) } }))
vi.mock("better-auth", () => ({ betterAuth: () => ({ api: {} }) }))

import { MAGIC_LINK_LIMITS, sendPasswordSetupIfNoPassword } from "@/lib/auth"

const read = (p: string) => readFileSync(p, "utf8")
const flat = (s: string) => s.replace(/&apos;/g, "'").replace(/\s+/g, " ")

/** Fausses tables `account` et `formation_link_requests`. */
function fakeBase(hasPassword: boolean) {
  const seen: string[] = []
  return async (text: string, values: unknown[]) => {
    if (text.includes("FROM account")) return { rows: hasPassword ? [{}] : [] }
    if (text.startsWith("INSERT")) seen.push(String(values[0]))
    return { rows: text.startsWith("SELECT") ? [{ n: seen.filter((h) => h === values[0]).length }] : [] }
  }
}

const user = { id: "u1", email: "x@exemple.fr" }

describe("L175 — lien de création de mot de passe : envois limités", () => {
  it("limite atteinte pour l'adresse : plus aucun e-mail", async () => {
    const send = vi.fn(async () => {})
    const query = fakeBase(false)
    for (let i = 0; i < MAGIC_LINK_LIMITS.email.max + 3; i++) await sendPasswordSetupIfNoPassword(user, send, query)
    expect(send).toHaveBeenCalledTimes(MAGIC_LINK_LIMITS.email.max)
  })
  it("limite par IP, toutes adresses confondues", async () => {
    const send = vi.fn(async () => {})
    const query = fakeBase(false)
    for (let i = 0; i < MAGIC_LINK_LIMITS.ip.max + 3; i++) {
      await sendPasswordSetupIfNoPassword({ id: `u${i}`, email: `${i}@exemple.fr` }, send, query, "1.2.3.4")
    }
    expect(send).toHaveBeenCalledTimes(MAGIC_LINK_LIMITS.ip.max)
  })
  it("compte avec mot de passe : aucun e-mail, la limite n'est pas entamée", async () => {
    const send = vi.fn(async () => {})
    const query = vi.fn(fakeBase(true))
    await sendPasswordSetupIfNoPassword(user, send, query)
    expect(send).not.toHaveBeenCalled()
    expect(query).toHaveBeenCalledTimes(1)
  })
  it("l'inscription transmet l'IP de la requête à la limite", () => {
    expect(read("lib/auth.ts")).toMatch(/onExistingUserSignUp[\s\S]{0,600}clientIp\(request\?\.headers\)/)
  })
})

describe("L175 — /demarrer : écran après inscription", () => {
  const onboarding = read("app/demarrer/onboarding.tsx")
  const screen = flat(onboarding.slice(onboarding.indexOf('{step === "verify" && (')))

  it("un seul texte couvre le compte neuf et l'adresse déjà utilisée pour la formation", () => {
    expect(screen).toContain("Consultez vos e-mails")
    expect(screen).toContain("Cliquez sur le lien qu'il contient pour continuer.")
    expect(screen).toContain(
      "Si vous utilisiez déjà cette adresse pour la formation, il sert à créer votre mot de passe : celui saisi ici n'est pas pris en compte, puis connectez-vous pour créer votre espace.",
    )
    expect(screen).toContain("J'ai déjà un accès, me connecter")
    expect(screen).not.toContain("Confirmez votre email")
  })
  it("« Renvoyer l'email » redemande l'inscription et la confirmation", () => {
    const resend = onboarding.slice(onboarding.indexOf("async function resend"), onboarding.indexOf("Écrans ---"))
    expect(resend).toContain("signUp()")
    expect(resend).toContain("authClient.sendVerificationEmail")
    expect(onboarding).toMatch(/function signUp\(\)[\s\S]{0,200}authClient\.signUp\.email/)
  })
})

describe("L175 — Plus › Formation", () => {
  it("libellé de la maquette validée", () => {
    expect(read("lib/admin/nav.ts")).toContain('"/admin/formation": "Parcours de 90 jours, calculateurs, checklists"')
  })
})
