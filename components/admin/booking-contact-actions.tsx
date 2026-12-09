import { Mail, MessageCircle, MessageSquare, Navigation, Phone } from "lucide-react"
import { toTelHref, toWhatsAppDigits } from "@/lib/phone"
import { buildMapsDirectionsUrl } from "@/lib/notifications/maps"

const btn =
  "inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"

/** Lien `sms:` SANS texte (aucun crédit SMS consommé), numéro nettoyé par `toTelHref`. */
export function toSmsHref(phone: string | null | undefined): string | null {
  const tel = toTelHref(phone)
  return tel ? tel.replace(/^tel:/, "sms:") : null
}

/** Rangée Appeler · SMS · Itinéraire (+ E-mail et WhatsApp sur la fiche client). Un bouton sans donnée exploitable est masqué. */
export function BookingContactActions({
  phone,
  address,
  email,
  whatsapp = false,
}: {
  phone: string | null | undefined
  address?: string | null
  email?: string | null
  whatsapp?: boolean
}) {
  const tel = toTelHref(phone)
  const sms = toSmsHref(phone)
  const maps = buildMapsDirectionsUrl(address)
  const wa = whatsapp ? toWhatsAppDigits(phone) : null
  const mail = email?.trim() || null
  if (!tel && !maps && !mail && !wa) return null
  return (
    <div className="flex flex-wrap gap-2">
      {tel && (
        <a href={tel} className={btn}>
          <Phone className="size-4" aria-hidden="true" /> Appeler
        </a>
      )}
      {sms && (
        <a href={sms} className={btn}>
          <MessageSquare className="size-4" aria-hidden="true" /> SMS
        </a>
      )}
      {maps && (
        <a href={maps} target="_blank" rel="noopener noreferrer" className={btn}>
          <Navigation className="size-4" aria-hidden="true" /> Itinéraire
        </a>
      )}
      {mail && (
        <a href={`mailto:${mail}`} className={btn}>
          <Mail className="size-4" aria-hidden="true" /> Envoyer un e-mail
        </a>
      )}
      {wa && (
        <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className={btn}>
          <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
        </a>
      )}
    </div>
  )
}
