import { ErrorContactProvider } from "@/components/booking/error-contact"
import { getPublicContact } from "@/lib/public-contact"
import { getCurrentTenant } from "@/lib/tenant"

/** L70 : prépare, côté serveur, le téléphone et l'accueil du detailer pour l'écran d'erreur. */
export default async function ReservationLayout({ children }: { children: React.ReactNode }) {
  // Même tenant que le contact ; les deux lectures sont déjà faites par le layout du site (`cache`).
  const [tenant, { phone, phoneRaw }] = await Promise.all([getCurrentTenant(), getPublicContact()])
  const homeHref = tenant ? `/?tenant=${encodeURIComponent(tenant.slug)}` : "/"
  return <ErrorContactProvider value={{ phone, phoneRaw, homeHref }}>{children}</ErrorContactProvider>
}
