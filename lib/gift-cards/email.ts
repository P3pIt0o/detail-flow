import "server-only"
import { eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { companies } from "@/lib/db/schema"
import { sendEmail } from "@/lib/email/send"
import { tenantPublicPathUrl } from "@/lib/tenant-shared"
import { formatDateLong, formatPrice } from "@/lib/format"
import { claimGiftEmail, getCardById, markGiftEmail, type GiftCardRow, type GiftEmailRecipient } from "./queries"
import { isValidEmail } from "./logic"

/**
 * L74 — E-mails de carte cadeau (bénéficiaire + acheteur). Signés par le pro
 * (nom d'expéditeur = entreprise). Idempotence durable : gift_card_purchases.emails.
 */

const INK = "#0f172a"
const MUTED = "#64748b"
const BORDER = "#e2e8f0"
const BG = "#f1f5f9"

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

const HEX = /^#[0-9a-fA-F]{6}$/

type CardMail = {
  businessName: string
  accent: string
  code: string
  amountCents: number
  expiresAt: Date
  recipientName: string
  buyerName: string
  message: string | null
  cardUrl: string
  /** Logo du pro (URL absolue), s'il en a un. */
  logoUrl?: string | null
}

function giftLayout(m: CardMail, heading: string, intro: string): string {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:${INK};">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid ${BORDER};border-radius:14px;overflow:hidden;">
      <div style="background:${m.accent};padding:20px 28px;">${m.logoUrl ? `<img src="${esc(m.logoUrl)}" alt="" height="40" style="display:block;height:40px;margin-bottom:8px;">` : ""}<div style="color:#fff;font-size:18px;font-weight:700;">${esc(m.businessName)}</div></div>
      <div style="padding:28px;">
        <h1 style="margin:0 0 12px;font-size:20px;color:${INK};">${esc(heading)}</h1>
        <p style="font-size:14px;line-height:1.6;color:${MUTED};margin:0 0 16px;">${intro}</p>
        ${m.message ? `<blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid ${m.accent};background:${BG};font-size:14px;color:${INK};">${esc(m.message)}</blockquote>` : ""}
        <div style="border:2px dashed ${m.accent};border-radius:12px;padding:18px;text-align:center;margin:8px 0 16px;">
          <div style="font-size:13px;color:${MUTED};">Carte cadeau</div>
          <div style="font-size:28px;font-weight:800;color:${INK};margin:4px 0;">${formatPrice(m.amountCents)}</div>
          <div style="font-size:20px;font-weight:700;letter-spacing:0.08em;color:${m.accent};">${esc(m.code)}</div>
          <div style="font-size:12px;color:${MUTED};margin-top:8px;">Valable jusqu'au ${esc(formatDateLong(m.expiresAt))}</div>
        </div>
        <p style="font-size:13px;line-height:1.6;color:${MUTED};margin:0 0 16px;">
          Pour l'utiliser, saisissez le code dans le champ « Carte cadeau » lors du paiement de votre réservation chez ${esc(m.businessName)}.
          Le solde non utilisé est conservé.
        </p>
        <p style="margin:0;"><a href="${esc(m.cardUrl)}" style="display:inline-block;background:${m.accent};color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:14px;font-weight:600;">Voir / imprimer la carte</a></p>
      </div>
    </div>
    <div style="text-align:center;padding:18px 8px;color:${MUTED};font-size:12px;">L'équipe ${esc(m.businessName)}</div>
  </div>
</body></html>`
}

export function giftCardRecipientEmail(m: CardMail) {
  // Carte ajoutée à la main sans nom d'acheteur : texte sans « X vous offre ».
  if (!m.buyerName) {
    return {
      subject: `Votre carte cadeau ${m.businessName}`,
      html: giftLayout(
        m,
        "Vous avez reçu une carte cadeau",
        `Bonjour${m.recipientName ? ` ${esc(m.recipientName)}` : ""}, voici votre carte cadeau de ${formatPrice(m.amountCents)} chez ${esc(m.businessName)}.`,
      ),
    }
  }
  return {
    subject: `${m.buyerName} vous offre une carte cadeau ${m.businessName}`,
    html: giftLayout(
      m,
      "Vous avez reçu une carte cadeau",
      `Bonjour ${esc(m.recipientName)}, <strong>${esc(m.buyerName)}</strong> vous offre une carte cadeau de ${formatPrice(m.amountCents)} chez ${esc(m.businessName)}.`,
    ),
  }
}

export function giftCardBuyerEmail(m: CardMail, printedByBuyer: boolean) {
  return {
    subject: `Votre carte cadeau ${m.businessName} est prête`,
    html: giftLayout(
      m,
      "Merci pour votre achat",
      `Bonjour ${esc(m.buyerName)}, votre paiement est confirmé. ${
        printedByBuyer
          ? `Vous pouvez imprimer la carte pour ${esc(m.recipientName)} depuis le lien ci-dessous.`
          : `La carte a été envoyée à ${esc(m.recipientName)}.`
      }`,
    ),
  }
}

/** Données de mise en forme d'une carte (nom, couleur, logo du pro), bornées au tenant. */
async function buildCardMail(
  companyId: number,
  card: GiftCardRow,
  names: { recipientName: string; buyerName: string; message: string | null },
): Promise<CardMail | null> {
  const [co] = await db
    .select({ name: companies.name, slug: companies.slug, logoUrl: companies.logoUrl })
    .from(companies)
    .where(eq(companies.id, companyId))
    .limit(1)
  if (!co) return null
  const acc = await db.execute(sql`SELECT "accentPrimary" FROM public_page_config WHERE "companyId" = ${companyId} LIMIT 1`).catch(() => null)
  const accentRaw = (acc?.rows[0] as { accentPrimary?: string | null } | undefined)?.accentPrimary ?? null
  return {
    businessName: co.name,
    accent: accentRaw && HEX.test(accentRaw) ? accentRaw : "#2563eb",
    code: card.code,
    amountCents: card.initialCents,
    expiresAt: card.expiresAt,
    recipientName: names.recipientName,
    buyerName: names.buyerName,
    message: names.message,
    cardUrl: tenantPublicPathUrl(`/cartes-cadeaux/carte/${card.code}`, co.slug),
    logoUrl: co.logoUrl ? tenantPublicPathUrl(`/api/company-logo?company=${encodeURIComponent(co.slug)}`, co.slug) : null,
  }
}

async function loadMailData(companyId: number, purchaseId: number) {
  const res = await db.execute(sql`
    SELECT p."cardId", p."buyerName", p."buyerEmail", p."recipientName", p."recipientEmail", p.message
    FROM gift_card_purchases p WHERE p.id = ${purchaseId} AND p."companyId" = ${companyId} AND p.status = 'paid'
  `)
  const p = res.rows[0] as Record<string, unknown> | undefined
  if (!p || p.cardId == null) return null
  const card = await getCardById(companyId, Number(p.cardId))
  if (!card) return null
  const mail = await buildCardMail(companyId, card, {
    recipientName: String(p.recipientName),
    buyerName: String(p.buyerName),
    message: (p.message as string | null) ?? null,
  })
  if (!mail) return null
  return { mail, buyerEmail: String(p.buyerEmail), recipientEmail: (p.recipientEmail as string | null) ?? null }
}

/**
 * Renvoi depuis l'admin (limite déjà réservée par `claimGiftCardResend`) : au
 * bénéficiaire et à l'acheteur dont l'adresse est connue, cartes manuelles
 * comprises. Ignore l'état d'envoi de l'achat (un « sending » bloqué n'empêche
 * rien). Ne lève jamais ; true si au moins un e-mail est parti.
 */
export async function resendGiftCardEmails(companyId: number, card: GiftCardRow): Promise<boolean> {
  try {
    const mail = await buildCardMail(companyId, card, {
      recipientName: card.recipientName ?? "",
      buyerName: card.buyerName ?? "",
      message: card.message,
    })
    if (!mail) return false
    const targets: { to: string | null; m: { subject: string; html: string } }[] = [
      { to: card.recipientEmail, m: giftCardRecipientEmail(mail) },
      // Seules les cartes achetées en ligne ont une adresse d'acheteur.
      { to: card.buyerEmail, m: giftCardBuyerEmail(mail, !card.recipientEmail) },
    ]
    let sent = false
    for (const t of targets) {
      if (!isValidEmail(t.to)) continue
      const r = await sendEmail({ to: t.to, subject: t.m.subject, html: t.m.html, fromName: mail.businessName })
      if (r.ok) sent = true
    }
    return sent
  } catch (e) {
    console.log("[v0] gift-cards: renvoi e-mail échoué:", e instanceof Error ? e.message : e)
    return false
  }
}

/**
 * Envoie bénéficiaire + acheteur, une seule fois chacun. Ne lève jamais.
 * false = au moins un envoi a échoué et reste à retenter.
 */
export async function sendGiftCardEmails(companyId: number, purchaseId: number): Promise<boolean> {
  let allSent = true
  try {
    const data = await loadMailData(companyId, purchaseId)
    if (!data) return true
    const targets: { who: GiftEmailRecipient; to: string | null; mail: { subject: string; html: string } }[] = [
      { who: "recipient", to: data.recipientEmail, mail: giftCardRecipientEmail(data.mail) },
      { who: "buyer", to: data.buyerEmail, mail: giftCardBuyerEmail(data.mail, !data.recipientEmail) },
    ]
    for (const t of targets) {
      // Pas d'e-mail bénéficiaire (« je l'imprime moi-même ») : rien à envoyer.
      if (t.who === "recipient" && !t.to) continue
      if (!(await claimGiftEmail(companyId, purchaseId, t.who))) continue
      if (!isValidEmail(t.to)) {
        await markGiftEmail(companyId, purchaseId, t.who, "invalid")
        continue
      }
      const r = await sendEmail({ to: t.to, subject: t.mail.subject, html: t.mail.html, fromName: data.mail.businessName })
      await markGiftEmail(companyId, purchaseId, t.who, r.ok ? "sent" : "failed")
      if (!r.ok) allSent = false
    }
  } catch (e) {
    console.log("[v0] gift-cards: envoi e-mails échoué:", e instanceof Error ? e.message : e)
    return false
  }
  return allSent
}
