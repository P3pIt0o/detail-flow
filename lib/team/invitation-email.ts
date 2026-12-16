import "server-only"
import { sendEmail } from "@/lib/email/send"
import { marketingOrigin } from "@/lib/tenant-shared"

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function invitationUrl(token: string, rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN): string {
  return `${marketingOrigin(rootDomain)}/admin/invitation/${token}`
}

/** Contenu du message (pur, testable). Le lien est valable 7 jours et ne sert qu'une fois. */
export function buildInvitationEmail(input: { companyName: string; url: string }) {
  const company = esc(input.companyName)
  const subject = `${input.companyName} vous invite à rejoindre son équipe`
  const html =
    `<p>Bonjour,</p>` +
    `<p>${company} vous invite à rejoindre son espace DetailFlow en tant que collaborateur.</p>` +
    `<p><a href="${esc(input.url)}">Accepter l'invitation</a></p>` +
    `<p>Ce lien est valable 7 jours et ne peut servir qu'une fois. Connectez-vous avec cette adresse e-mail pour l'accepter.</p>`
  return { subject, html }
}

/** Envoie l'invitation ; ne lève jamais (le gérant est averti si l'envoi échoue). */
export async function sendInvitationEmail(input: { to: string; companyName: string; token: string }): Promise<boolean> {
  try {
    const { subject, html } = buildInvitationEmail({ companyName: input.companyName, url: invitationUrl(input.token) })
    const res = await sendEmail({ to: input.to, subject, html, fromName: input.companyName })
    return res.ok
  } catch {
    return false
  }
}
