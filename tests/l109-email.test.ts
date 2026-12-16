import { describe, expect, it } from "vitest"
import { renderNewsletter, escapeHtml, newsletterSubject, ticketParts } from "@/lib/newsletter/template"
import { isRecipientError, newsletterConfig, unsubscribeHeaders } from "@/lib/newsletter/send"
import { createUnsubscribeToken, verifyUnsubscribeToken } from "@/lib/newsletter/token"
import { idempotencyKeyFor, unsubscribeUrlFor } from "@/lib/newsletter/campaign"
import { NEWS } from "@/lib/newsletter/news"
import { legalConfig } from "@/config/legal"

const SECRET = "test-secret-for-newsletter-0123456789"
process.env.BETTER_AUTH_SECRET = SECRET

const base = {
  items: [
    {
      title: "Des réglages <b>faciles</b>",
      body: "Texte & détails",
      section: "Réglages",
      kind: "improved" as const,
      where: "Plus › Réglages",
      href: "/admin/reglages",
      cta: "Voir mes réglages",
    },
    { title: "Deux", body: "b2" },
  ],
  unsubscribeUrl: "https://www.detailflow.fr/api/newsletter/unsubscribe?t=abc",
  baseUrl: "https://www.detailflow.fr",
  reportNumber: 7,
  date: new Date("2026-12-15T09:00:00Z"),
  companyName: "TM Detailing",
}

describe("L109 — e-mail au modèle « ticket »", () => {
  it("fidèle à l'aperçu : relevé, date, de la part de, pour, numéros, étiquettes, Où, total à 0 €, un seul bouton", () => {
    const m = renderNewsletter({ ...base, kind: "account", source: null })
    expect(m.subject).toBe("Vos nouveautés DetailFlow : 2 nouveautés")
    expect(m.html).toContain("RELEVÉ N° 007")
    expect(m.html).toContain("MAR. 15/12/2026")
    expect(m.html).toContain("DE LA PART DE : DETAILFLOW")
    expect(m.html).toContain("POUR : TM DETAILING")
    expect(m.html).toContain(">01</span>")
    expect(m.html).toContain(">02</span>")
    expect(m.html).toContain("AMÉLIORÉ")
    expect(m.html).toContain("NOUVEAU")
    expect(m.html).toContain("Inclus")
    expect(m.html).toContain("Où : <span")
    expect(m.html).toContain("https://www.detailflow.fr/admin/reglages")
    expect(m.html).toContain("1 nouvelle fonction, 1 amélioration.")
    expect(m.html).toContain("Montant à payer : 0 €, tout est inclus dans votre abonnement.")
    expect(m.html.match(/Ouvrir mon espace DetailFlow/g)).toHaveLength(1)
    expect(m.html).toContain("https://www.detailflow.fr/admin/login")
    expect(m.html).toContain("MARDI PROCHAIN")
    expect(m.html).not.toMatch(/<img|<svg|<script/i)
    expect(m.html).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(m.html).toContain("Courier New")
  })

  it("version texte brut : mêmes informations, aucune balise, désinscription en un clic", () => {
    const m = renderNewsletter({ ...base, kind: "account", source: null })
    expect(m.text).toContain("RELEVÉ N° 007 · MAR. 15/12/2026")
    expect(m.text).toContain("POUR : TM DETAILING")
    expect(m.text).toContain("01 RÉGLAGES [AMÉLIORÉ]")
    expect(m.text).toContain("Où : Plus › Réglages")
    expect(m.text).toContain("TOTAL : 2 nouveautés")
    expect(m.text).toContain("Montant à payer : 0 €")
    expect(m.text).toContain("Me désinscrire en un clic : https://www.detailflow.fr/api/newsletter/unsubscribe?t=abc")
    expect(m.text).not.toMatch(/<(p|a|div|br|strong|hr|table|td)[\s>]/i)
  })

  it("entreprise absente → « votre entreprise » ; prospects → « professionnel du detailing », pas d'espace client", () => {
    const a = renderNewsletter({ ...base, companyName: null, kind: "account", source: null })
    expect(a.html).toContain("POUR : VOTRE ENTREPRISE")
    const p = renderNewsletter({ ...base, kind: "prospect", source: "demande d'accès bêta" })
    expect(p.html).toContain("POUR : PROFESSIONNEL DU DETAILING")
    expect(p.html).not.toContain("tout est inclus dans votre abonnement")
    expect(p.html).not.toContain("OUVRIR MON ESPACE")
  })

  it("deux tickets : « 1/2 » et « 2/2 » dans l'objet, numérotation continue", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({ title: `T${i + 1}`, body: "b" }))
    const parts = ticketParts(items)
    expect(parts.map((p) => p.length)).toEqual([8, 1])
    expect(ticketParts(items.slice(0, 8))).toHaveLength(1)
    const one = renderNewsletter({ ...base, items: parts[0], kind: "account", source: null, part: { index: 1, total: 2 } })
    const two = renderNewsletter({ ...base, items: parts[1], kind: "account", source: null, part: { index: 2, total: 2 } })
    expect(one.subject).toBe("Vos nouveautés DetailFlow : 8 nouveautés (1/2)")
    expect(two.subject).toBe("Vos nouveautés DetailFlow : 1 nouveauté (2/2)")
    expect(two.html).toContain(">09</span>")
    expect(newsletterSubject(items.slice(0, 1))).toBe("Vos nouveautés DetailFlow : 1 nouveauté")
  })

  it("HTML échappé (titre, corps, entreprise)", () => {
    const m = renderNewsletter({ ...base, companyName: '<script>"x"</script>', kind: "account", source: null })
    expect(m.html).not.toContain("<b>faciles</b>")
    expect(m.html).toContain("Des réglages &lt;b&gt;faciles&lt;/b&gt;")
    expect(m.html).toContain("Texte &amp; détails")
    expect(m.html).not.toContain("<script>")
    expect(escapeHtml(`<a href="x">'`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;")
  })

  it("pied légal : nom, EI, adresse, SIREN, raison de réception, désinscription", () => {
    const account = renderNewsletter({ ...base, kind: "account", source: null })
    const prospect = renderNewsletter({ ...base, kind: "prospect", source: "demande d'accès bêta" })
    for (const m of [account, prospect]) {
      expect(m.text).toContain(legalConfig.legalBusinessName!)
      expect(m.text).toContain("entrepreneur individuel")
      expect(m.text).toContain(legalConfig.addressLine)
      expect(m.text).toContain(`SIREN ${legalConfig.siren}`)
      expect(m.html).toContain("Me désinscrire en un clic")
    }
    expect(account.text).toContain("car vous avez un compte DetailFlow")
    expect(prospect.text).toContain("professionnel du detailing")
    expect(prospect.text).toContain("(source : demande d'accès bêta)")
  })

  it("aucune mention d'IA ni d'outil interne (e-mail et nouveautés)", () => {
    const m = renderNewsletter({ items: NEWS.slice(0, 8), kind: "account", source: null, unsubscribeUrl: base.unsubscribeUrl })
    const forbidden = /\b(IA|AI|Claude|Anthropic|GPT|agent|intelligence artificielle|lot L\d+)\b/i
    expect(m.html).not.toMatch(forbidden)
    expect(m.text).not.toMatch(forbidden)
    for (const n of NEWS) {
      expect(`${n.title} ${n.body} ${n.section ?? ""} ${n.where ?? ""} ${n.cta ?? ""}`).not.toMatch(forbidden)
    }
  })

  it("objet sans retour à la ligne (injection d'en-tête)", () => {
    const m = renderNewsletter({ ...base, items: [{ title: "A\r\nBcc: x@y.z", body: "b" }], kind: "account", source: null })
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

  it("expéditeur : NEWSLETTER_FROM prioritaire, sinon nouveautes@ sur le domaine d'EMAIL_FROM pour les comptes seuls", () => {
    const withFrom = newsletterConfig(env({}))
    expect(withFrom.ready).toBe(true)
    expect(withFrom.accountFrom).toBe("DetailFlow <bonjour@nouveautes.detailflow.fr>")
    expect(withFrom.from).toBe("DetailFlow <bonjour@nouveautes.detailflow.fr>")
    expect(withFrom.prospectsNote).toBeNull()

    const without = newsletterConfig(env({ NEWSLETTER_FROM: undefined }))
    expect(without.ready).toBe(true)
    expect(without.accountFrom).toBe("DetailFlow <nouveautes@detailflow.fr>")
    expect(without.from).toBeNull()
    expect(without.prospectsNote).toMatch(/prospects ne partent pas/)
    expect(without.missing).not.toContain("NEWSLETTER_FROM")
  })

  it("NEWSLETTER_FROM sur le même domaine qu'EMAIL_FROM : accepté ; adresse invalide ou secret manquant : refusé", () => {
    expect(newsletterConfig(env({ NEWSLETTER_FROM: "Nouveautés <news@detailflow.fr>" })).ready).toBe(true)
    expect(newsletterConfig(env({ NEWSLETTER_FROM: "pas-une-adresse" })).problems[0]).toMatch(/adresse valide/)
    expect(newsletterConfig(env({ RESEND_WEBHOOK_SECRET: "" })).missing).toContain("RESEND_WEBHOOK_SECRET")
    const none = newsletterConfig(env({ NEWSLETTER_FROM: undefined, EMAIL_FROM: undefined }))
    expect(none.ready).toBe(false)
    expect(none.accountFrom).toBeNull()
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
