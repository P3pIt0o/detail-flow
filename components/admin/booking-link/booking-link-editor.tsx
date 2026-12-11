"use client"

import { useMemo, useState, useTransition, type CSSProperties, type ReactNode } from "react"
import { ArrowDown, ArrowUp, Check, Info, Loader2 } from "lucide-react"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { BookingLinkHome } from "@/components/booking-link/booking-link-home"
import type { CategoryRow, PriceMap, ServiceRow, VehicleRow } from "@/components/booking/shared"
import { saveBookingLinkSettings } from "@/app/admin/(dashboard)/mon-lien/actions"
import {
  arrangeLinkServices,
  BOOKING_LINK_CONFIRMATION_MAX,
  BOOKING_LINK_HEADER_MAX,
  bookingLinkImageSrc,
  CGV_MISSING_WARNING,
  type BookingLinkSettings,
} from "@/lib/booking-link/settings"
import { buildLinkServiceCards, groupLinkServices, type LinkSocial } from "@/lib/booking-link/view"
import { btnPrimary } from "@/components/admin/booking-hub/styles"
import { BookingLinkImageField } from "./booking-link-image-field"
import { BookingLinkShareBar } from "./booking-link-share-bar"

export type BookingLinkCompanyDefaults = {
  name: string
  logoSrc: string | null
  city: string | null
  placeLabel: string | null
  placeChips?: string[]
  phone: { display: string; raw: string } | null
  socials: LinkSocial[]
  /** Couleur de l'entreprise (`#rrggbb`) ou null. */
  color: string | null
}

const FALLBACK_COLOR = "#111827"

/**
 * L108 — Écran « Mon lien de réservation » : réglages à gauche, aperçu en
 * direct à droite (une colonne sur téléphone : partage, réglages, aperçu).
 * L'aperçu réutilise `BookingLinkHome` (mode `preview`, aucun lien actif).
 */
export function BookingLinkEditor({
  slug,
  companyId,
  initialSettings,
  company,
  services,
  categories,
  vehicleTypes,
  priceMap,
  share,
  cgvMissing = false,
}: {
  slug: string
  companyId: number
  initialSettings: BookingLinkSettings
  company: BookingLinkCompanyDefaults
  services: ServiceRow[]
  categories: CategoryRow[]
  vehicleTypes: VehicleRow[]
  priceMap: PriceMap
  share: { url: string; scriptSnippet: string; reachable: boolean } | null
  cgvMissing?: boolean
}) {
  const [settings, setSettings] = useState<BookingLinkSettings>(initialSettings)
  // Ordre complet (prestations masquées comprises) : c'est lui qu'on enregistre.
  const [order, setOrder] = useState<number[]>(() =>
    arrangeLinkServices(services, { ...initialSettings, hiddenServiceIds: [] }).map((s) => s.id),
  )
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const update = (patch: Partial<BookingLinkSettings>) => {
    setStatus(null)
    setSettings((prev) => ({ ...prev, ...patch }))
  }

  const toggleId = (key: "popularServiceIds" | "hiddenServiceIds", id: number, on: boolean) => {
    const list = settings[key].filter((x) => x !== id)
    update({ [key]: on ? [...list, id] : list })
  }

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= order.length) return
    setStatus(null)
    setOrder((prev) => {
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const current: BookingLinkSettings = useMemo(() => ({ ...settings, serviceOrder: order }), [settings, order])
  const byId = useMemo(() => new Map(services.map((s) => [s.id, s])), [services])
  const sections = useMemo(
    () => groupLinkServices(buildLinkServiceCards(services, vehicleTypes, priceMap, current, slug), categories),
    [services, vehicleTypes, priceMap, current, categories, slug],
  )

  const color = settings.primaryColor ?? company.color
  const previewStyle = color ? ({ "--primary": color } as CSSProperties) : undefined

  function save() {
    setStatus(null)
    startTransition(async () => {
      const res = await saveBookingLinkSettings(current)
      setStatus(res.ok ? { ok: true, message: "Modifications enregistrées." } : { ok: false, message: res.error })
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground text-balance">Mon lien de réservation</h1>
          <p className="text-base text-muted-foreground text-pretty">
            La page que vos clients ouvrent pour réserver : personnalisez-la puis partagez-la.
          </p>
        </div>
        {share &&
          (share.reachable ? (
            <BookingLinkShareBar url={share.url} scriptSnippet={share.scriptSnippet} />
          ) : (
            <p className="flex items-start gap-2 rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              Votre espace est momentanément indisponible au public : votre lien sera de nouveau actif dès la réactivation
              de votre compte.
            </p>
          ))}
        {cgvMissing && (
          <p className="flex items-start gap-2 rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            {CGV_MISSING_WARNING}
          </p>
        )}
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Apparence">
            <BookingLinkImageField
              kind="banner"
              label="Bannière"
              hint="Format paysage conseillé (JPG, PNG ou WEBP, 6 Mo maximum)."
              fallbackLabel="Aucune bannière."
              value={settings.bannerUrl}
              fallbackSrc={null}
              companyId={companyId}
              slug={slug}
              onChange={(bannerUrl) => update({ bannerUrl })}
            />
            <BookingLinkImageField
              kind="logo"
              label="Logo"
              hint="Format carré conseillé (JPG, PNG ou WEBP, 6 Mo maximum)."
              fallbackLabel="Logo de votre entreprise utilisé par défaut."
              value={settings.logoUrl}
              fallbackSrc={company.logoSrc}
              companyId={companyId}
              slug={slug}
              onChange={(logoUrl) => update({ logoUrl })}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="booking-link-color" className="text-sm font-medium text-foreground">
                Couleur principale
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="booking-link-color"
                  type="color"
                  value={color ?? FALLBACK_COLOR}
                  onChange={(e) => update({ primaryColor: e.target.value })}
                  className="h-10 w-14 cursor-pointer rounded-lg border border-border bg-background p-1"
                />
                <span className="font-mono text-sm text-muted-foreground">{color ?? "Couleur par défaut"}</span>
                {settings.primaryColor && (
                  <button
                    type="button"
                    onClick={() => update({ primaryColor: null })}
                    className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Reprendre la couleur de l&apos;entreprise
                  </button>
                )}
              </div>
            </div>
          </Section>

          <Section title="En-tête">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="booking-link-header" className="text-sm font-medium text-foreground">
                Texte d&apos;accueil
              </label>
              <Textarea
                id="booking-link-header"
                value={settings.headerText}
                maxLength={BOOKING_LINK_HEADER_MAX}
                rows={3}
                placeholder="Ex. : Lavage intérieur et extérieur à domicile, sur rendez-vous."
                onChange={(e) => update({ headerText: e.target.value })}
              />
              <span className="self-end text-xs text-muted-foreground">
                {settings.headerText.length} / {BOOKING_LINK_HEADER_MAX}
              </span>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
              <CheckboxRow
                checked={settings.showPhone}
                onChange={(showPhone) => update({ showPhone })}
                label="Afficher le téléphone"
              />
              <CheckboxRow
                checked={settings.showSocials}
                onChange={(showSocials) => update({ showSocials })}
                label="Afficher les réseaux"
              />
            </div>
            {settings.showPhone && !company.phone && (
              <p className="text-xs text-muted-foreground">Aucun téléphone renseigné dans vos paramètres.</p>
            )}
            {settings.showSocials && company.socials.length === 0 && (
              <p className="text-xs text-muted-foreground">Aucun réseau social renseigné dans vos paramètres.</p>
            )}
          </Section>

          <Section title="Prestations">
            {order.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune prestation visible pour le moment.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {order.map((id, index) => {
                  const service = byId.get(id)
                  if (!service) return null
                  const visible = !settings.hiddenServiceIds.includes(id)
                  return (
                    <li
                      key={id}
                      className={cn(
                        "flex flex-col gap-2 rounded-xl border border-border p-3 sm:flex-row sm:items-center",
                        !visible && "opacity-60",
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <div className="flex shrink-0 gap-1">
                          <IconButton label={`Monter ${service.name}`} disabled={index === 0} onClick={() => move(index, -1)}>
                            <ArrowUp className="size-4" aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            label={`Descendre ${service.name}`}
                            disabled={index === order.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown className="size-4" aria-hidden="true" />
                          </IconButton>
                        </div>
                        <span className="truncate font-medium text-foreground">{service.name}</span>
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <CheckboxRow
                          checked={settings.popularServiceIds.includes(id)}
                          onChange={(on) => toggleId("popularServiceIds", id, on)}
                          label="Conseillé"
                        />
                        <CheckboxRow
                          checked={visible}
                          onChange={(on) => toggleId("hiddenServiceIds", id, !on)}
                          label="Visible sur le lien"
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Section>

          <Section title="Après la réservation">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="booking-link-confirmation" className="text-sm font-medium text-foreground">
                Texte de confirmation
              </label>
              <Textarea
                id="booking-link-confirmation"
                value={settings.confirmationText}
                maxLength={BOOKING_LINK_CONFIRMATION_MAX}
                rows={4}
                placeholder="Ex. : Merci ! Pensez à libérer l'accès au véhicule le jour du rendez-vous."
                onChange={(e) => update({ confirmationText: e.target.value })}
              />
              <span className="self-end text-xs text-muted-foreground">
                {settings.confirmationText.length} / {BOOKING_LINK_CONFIRMATION_MAX}
              </span>
            </div>
          </Section>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button type="button" onClick={save} disabled={pending} className={cn(btnPrimary, "sm:self-start")}>
              {pending && <Loader2 className="size-5 animate-spin" aria-hidden="true" />}
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
            {status && (
              <p
                role={status.ok ? "status" : "alert"}
                className={cn("flex items-center gap-1.5 text-sm", status.ok ? "text-foreground" : "text-destructive")}
              >
                {status.ok && <Check className="size-4 text-primary" aria-hidden="true" />}
                {status.message}
              </p>
            )}
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4">
          <span className="text-sm font-medium text-muted-foreground">Aperçu en direct</span>
          <div
            className="max-h-[80dvh] overflow-y-auto rounded-2xl border border-border bg-background shadow-sm"
            style={previewStyle}
          >
            <BookingLinkHome
              slug={slug}
              preview
              name={company.name}
              logoSrc={settings.logoUrl ? bookingLinkImageSrc(slug, "logo", settings.logoUrl) : company.logoSrc}
              bannerSrc={settings.bannerUrl ? bookingLinkImageSrc(slug, "banner", settings.bannerUrl) : null}
              headerText={settings.headerText.trim()}
              city={company.city}
              placeLabel={company.placeLabel}
              placeChips={company.placeChips}
              phone={settings.showPhone ? company.phone : null}
              socials={settings.showSocials ? company.socials : []}
              sections={sections}
            />
          </div>
        </aside>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  )
}

function CheckboxRow({ checked, onChange, label }: { checked: boolean; onChange: (next: boolean) => void; label: string }) {
  return (
    <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 cursor-pointer accent-primary"
      />
      {label}
    </label>
  )
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-9 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-40"
    >
      {children}
    </button>
  )
}
