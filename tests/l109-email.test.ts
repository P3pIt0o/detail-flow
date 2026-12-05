import { describe, expect, it } from "vitest"
import { renderNewsletter, escapeHtml } from "@/lib/newsletter/template"
import { isRecipientError, newsletterConfig, unsubscribeHeaders } from "@/lib/newsletter/send"
import { createUnsubscribeToken, verifyUnsubscribeToken } from "@/lib/newsletter/token"
import { idempotencyKeyFor, unsubscribeUrlFor } from "@/lib/newsletter/campaign"
import { NEWS } from "@/lib/newsletter/news"
import { legalConfig } from "@/config/legal"

const SECRET = "test-secret-for-newsletter-0123456789"
process.env.BETTER_AUTH_SECRET = SECRET

const base = {
  items: [
    { title: "Des réglages <b>faciles</b>", body: "Texte & détails" },
    { title: "Deux", body: "b2" },
  ],
  unsubscribeUrl: "https://www.detailflow.fr/api/newsletter/unsubscribe?t=abc",
}

describe("L109 — e-mail", () => {
  it("objet, prénom, bouton unique, liens connexion/inscription, signature, texte brut", () => {
    const m = renderNewsletter({ ...base, firstName: "Julie", kind: "account", source: null })
    expect(m.subject).toBe("Nouveau : des réglages <b>faciles</b>")
    expect(m.html).toContain("Bonjour Julie,")
    expect(m.html.match(/Voir les nouveautés/g)).toHaveLength(1)
    expect(m.html).toContain("https://www.detailflow.fr/nouveautes")
    expect(m.html).toContain("https://www.detailflow.fr/admin/login")
    expect(m.html).toContain("https://www.detailflow.fr/demarrer")
    expect(m.html).toContain("L'équipe DetailFlow")
    expect(m.html).not.toMatch(/<img/i)
    expect(m.text).toContain("Bonjour Julie,")
    expect(m.text).toContain("Me désinscrire : https://www.detailflow.fr/api/newsletter/unsubscribe?t=abc")
    expect(m.text).not.toMatch(/<(p|a|div|br|strong|hr)[\s>]/i)
  })

  it("HTML échappé (titre, corps, prénom)", () => {
    const m = renderNewsletter({ ...base, firstName: '<script>"x"</script>', kind: "account", source: null })
    expect(m.html).not.toContain("<b>faciles</b>")
    expect(m.html).toContain("Des réglages &lt;b&gt;faciles&lt;/b&gt;")
    expect(m.html).toContain("Texte &amp; détails")
    expect(m.html).not.toContain("<script>")
    expect(escapeHtml(`<a href="x">'`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;")
  })

  it("sans prénom → « Bonjour, »", () => {
    const m = renderNewsletter({ ...base, firstName: null, kind: "prospect", source: null })
    expect(m.html).toContain("Bonjour,")
    expect(m.text.startsWith("Bonjour,")).toBe(true)
  })

  it("pied légal : nom, EI, adresse, SIREN, raison de réception, désinscription", () => {
    const account = renderNewsletter({ ...base, firstName: null, kind: "account", source: null })
    const prospect = renderNewsletter({ ...base, firstName: null, kind: "prospect", source: "demande d'accès bêta" })
    for (const m of [account, prospect]) {
      expect(m.text).toContain(legalConfig.legalBusinessName!)
      expect(m.text).toContain("entrepreneur individuel")
      expect(m.text).toContain(legalConfig.addressLine)
      expect(m.text).toContain(`SIREN ${legalConfig.siren}`)
      expect(m.html).toContain("Me désinscrire")
    }
    expect(account.text).toContain("parce que vous avez un compte DetailFlow")
    expect(prospect.text).toContain("professionnel du detailing")
    expect(prospect.text).toContain("(source : demande d'accès bêta)")
  })

  it("aucune mention d'IA ni d'outil interne (e-mail et nouveautés)", () => {
    const m = renderNewsletter({ items: NEWS.slice(0, 4), firstName: "Julie", kind: "account", source: null, unsubscribeUrl: base.unsubscribeUrl })
    const forbidden = /\b(IA|AI|Claude|Anthropic|GPT|agent|intelligence artificielle|lot L\d+)\b/i
    expect(m.html).not.toMatch(forbidden)
    expect(m.text).not.toMatch(forbidden)
    for (const n of NEWS) expect(`${n.title} ${n.body}`).not.toMatch(forbidden)
  })

  it("objet sans retour à la ligne (injection d'en-tête)", () => {
    const m = renderNewsletter({ ...base, items: [{ title: "A\r\nBcc: x@y.z", body: "b" }], firstName: null, kind: "account", source: null })
    expect(m.subject).not.toMatch(/[\r\n]/)
  })
})

describe("L109 — en-têtes et configuration", () => {
  it("List-Unsubscribe + One-Click", () => {
    expect(unsubscribeHeaders("https://x.fr/u?t=1")).toEqual({
      "List-Unsubscribe": "<https://x.fr/u?t=1>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    })
  })

  it("clé d'idempotence stable par campagne et destinataire, sans l'adresse en clair", () => {
    const k = idempotencyKeyFor(3, "Julie@Garage.fr")
    expect(k).toBe(idempotencyKeyFor(3, "julie@garage.fr"))
    expect(k).not.toBe(idempotencyKeyFor(4, "julie@garage.fr"))
    expect(k).not.toContain("julie")
  })

  const env = (over: Record<string, string | undefined>) =>
    ({
      NEWSLETTER_FROM: "DetailFlow <bonjour@nouveautes.detailflow.fr>",
      RESEND_WEBHOOK_SECRET: "whsec_x",
      RESEND_API_KEY: "re_x",
      BETTER_AUTH_SECRET: SECRET,
      EMAIL_FROM: "DetailFlow <contact@detailflow.fr>",
      ...over,
    }) as unknown as NodeJS.ProcessEnv

  it("prêt seulement avec NEWSLETTER_FROM, RESEND_WEBHOOK_SECRET et un domaine distinct d'EMAIL_FROM", () => {
    expect(newsletterConfig(env({})).ready).toBe(true)
    expect(newsletterConfig(env({ NEWSLETTER_FROM: undefined })).missing).toContain("NEWSLETTER_FROM")
    expect(newsletterConfig(env({ RESEND_WEBHOOK_SECRET: "" })).missing).toContain("RESEND_WEBHOOK_SECRET")
    const same = newsletterConfig(env({ NEWSLETTER_FROM: "Nouveautés <news@detailflow.fr>" }))
    expect(same.ready).toBe(false)
    expect(same.problems[0]).toMatch(/autre domaine/)
  })

  it("seul un refus de validation (422) vise l'adresse ; domaine, clé, quota et panne restent globaux", () => {
    expect(isRecipientError({ statusCode: 422, name: "validation_error" })).toBe(true)
    expect(isRecipientError({ statusCode: 422, name: "invalid_parameter" })).toBe(true)
    expect(isRecipientError({ statusCode: 422, name: "invalid_from_address" })).toBe(false)
    expect(isRecipientError({ statusCode: 403, name: "validation_error" })).toBe(false)
    expect(isRecipientError({ statusCode: 401, name: "invalid_api_key" })).toBe(false)
    expect(isRecipientError({ statusCode: 429, name: "rate_limit_exceeded" })).toBe(false)
    expect(isRecipientError({ statusCode: 500, name: "internal_server_error" })).toBe(false)
    expect(isRecipientError({ statusCode: null, name: "application_error" })).toBe(false)
    expect(isRecipientError(null)).toBe(false)
  })
})

describe("L109 — jeton de désinscription", () => {
  it("aller-retour, casse normalisée", () => {
    const t = createUnsubscribeToken("Julie@Garage.fr")!
    expect(verifyUnsubscribeToken(t)).toBe("julie@garage.fr")
    expect(unsubscribeUrlFor("julie@garage.fr", "https://www.detailflow.fr")).toBe(
      `https://www.detailflow.fr/api/newsletter/unsubscribe?t=${encodeURIComponent(t)}`,
    )
  })

  it("jeton falsifié, échangé ou signé avec un autre secret → refusé", () => {
    const t = createUnsubscribeToken("julie@garage.fr")!
    const other = createUnsubscribeToken("paul@garage.fr")!
    const [, sigOther] = other.split(".")
    const [emailPart] = t.split(".")
    expect(verifyUnsubscribeToken(`${emailPart}.${sigOther}`)).toBe(null)
    expect(verifyUnsubscribeToken(`${Buffer.from("paul@garage.fr").toString("base64url")}.${t.split(".")[1]}`)).toBe(null)
    expect(verifyUnsubscribeToken(createUnsubscribeToken("julie@garage.fr", "un-autre-secret-tres-long-xyz"))).toBe(null)
    expect(verifyUnsubscribeToken("")).toBe(null)
    expect(verifyUnsubscribeToken("abc")).toBe(null)
    expect(verifyUnsubscribeToken(null)).toBe(null)
  })

  it("sans secret → aucun jeton", () => {
    expect(createUnsubscribeToken("a@b.fr", "court")).toBe(null)
  })
})
