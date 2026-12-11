"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "framer-motion"
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  CircleCheck,
  Clock,
  Loader2,
  Lock,
  MapPin,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react"
import { usePathname } from "next/navigation"
import { startSaasCheckoutAction } from "@/app/admin/(dashboard)/abonnement/actions"
import { dismissLaunchOfferAction } from "@/app/admin/(dashboard)/launch-offer-actions"
import { splitCountdown, type LaunchOfferView } from "@/lib/billing/launch-offer"

/* Couleurs de la maquette validée (docs/lots/L158-medias) : la fenêtre est sombre quel que soit le thème. */
const CTA_CLASS =
  "rounded-2xl bg-gradient-to-b from-[#3B82FF] to-[#1F5FF0] px-4 py-3.5 text-base font-extrabold text-white shadow-[0_12px_30px_#1f6bff59,inset_0_1px_0_#ffffff40]"

/**
 * L158 — fenêtre « offre de lancement » (2 écrans : accroche, puis détail Mensuel / Annuel).
 * Tous les montants, la date et les textes arrivent déjà calculés dans `offer` (lib/pricing/plans.ts).
 * Fermée (croix, Échap, « Plus tard », détail ouvert) = mémorisée côté serveur, sans argument navigateur.
 * Le bouton final réutilise le parcours d'abonnement EXISTANT : aucune nouvelle écriture Stripe.
 */
export function LaunchOfferDialog({ offer, isOwner }: { offer: LaunchOfferView; isOwner: boolean }) {
  const reduce = useReducedMotion() ?? false
  const pathname = usePathname()
  const [open, setOpen] = useState(true)
  const [closing, setClosing] = useState(false)
  const [screen, setScreen] = useState<"hook" | "detail">("hook")
  const [interval, setBillingInterval] = useState<"month" | "year">("month")
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const dismissed = useRef(false)

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  function remember() {
    if (dismissed.current) return
    dismissed.current = true
    void dismissLaunchOfferAction().catch(() => {})
  }

  function close() {
    if (closing) return
    remember()
    setClosing(true)
    window.setTimeout(() => setOpen(false), reduce ? 0 : 150)
  }

  function showDetail() {
    remember()
    setScreen("detail")
  }

  function subscribe() {
    setError(null)
    startTransition(async () => {
      setError(await startLaunchCheckout(billing, (url) => window.location.assign(url)))
    })
  }

  // Les hooks sont tous au-dessus de ce retour.
  if (!open || isLaunchDialogHidden(pathname, now, offer.endsAtMs)) return null

  const billing = offer.yearlyAvailable ? interval : "month"
  const slide = reduce ? 0 : 24

  return (
    <MotionConfig reducedMotion="user">
      <DialogPrimitive.Root open disablePointerDismissal onOpenChange={(next) => !next && close()}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop
            render={
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: closing ? 0 : 1 }}
                transition={{ duration: closing ? 0.15 : 0.2 }}
              />
            }
            className="fixed inset-0 z-50 bg-[#020409]/80"
          />
          <DialogPrimitive.Popup
            aria-label="Offre de lancement"
            render={
              <motion.div
                initial={{ opacity: 0, y: reduce ? 0 : 16, scale: reduce ? 1 : 0.96 }}
                animate={
                  closing
                    ? { opacity: 0, y: reduce ? 0 : 8, scale: 1, transition: { duration: 0.15 } }
                    : { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 260, damping: 26 } }
                }
              />
            }
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[362px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[30px] border border-[#233457] bg-[#0d1322] text-[#F2F5FB] shadow-[0_40px_90px_#000,0_0_80px_#1f6bff2e] outline-none"
          >
            <DialogPrimitive.Close
              aria-label="Fermer"
              className="absolute right-3.5 top-3.5 z-10 inline-flex size-9 items-center justify-center rounded-full border border-white/10 bg-[#0b1430]/70 text-[#DCE8FF] transition hover:bg-[#0b1430] focus-visible:outline-2 focus-visible:outline-white"
            >
              <X className="size-4" aria-hidden="true" />
            </DialogPrimitive.Close>

            <LaunchOfferScreens>
              {screen === "hook" ? (
                <motion.div
                  key="hook"
                  exit={{ opacity: 0, x: -slide }}
                  transition={{ duration: 0.2 }}
                  className="flex min-h-0 flex-col overflow-y-auto"
                >
                  <div className="relative shrink-0 overflow-hidden bg-[radial-gradient(120%_90%_at_85%_-10%,#2d6dff_0%,#173a8a_38%,#0d1322_78%)] px-6 pb-6 pt-7">
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-[linear-gradient(#ffffff0a_1px,transparent_1px),linear-gradient(90deg,#ffffff0a_1px,transparent_1px)] bg-[size:26px_26px] [mask-image:linear-gradient(#000,transparent_85%)]"
                    />
                    <motion.div
                      initial={{ opacity: 0, scale: reduce ? 1 : 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.1 }}
                      className="relative flex size-14 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-white/20 to-white/5"
                    >
                      <Lock className="size-6" aria-hidden="true" />
                      {reduce ? null : (
                        <motion.span
                          aria-hidden="true"
                          className="absolute inset-y-0 left-0 w-6 -skew-x-12 bg-white/50"
                          initial={{ x: -40 }}
                          animate={{ x: 80 }}
                          transition={{ delay: 0.7, duration: 0.7, ease: "easeInOut" }}
                        />
                      )}
                    </motion.div>
                    <motion.p
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.16 }}
                      className="relative mt-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-xs font-extrabold uppercase tracking-[0.13em] text-[#DCE8FF]"
                    >
                      <motion.span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-[#7CF0B5] shadow-[0_0_10px_#7CF0B5]"
                        animate={reduce ? undefined : { opacity: [1, 0.35, 1] }}
                        transition={{ repeat: Infinity, duration: 2 }}
                      />
                      Offre de lancement
                    </motion.p>
                    <DialogPrimitive.Title
                      render={
                        <motion.h2
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.22 }}
                        />
                      }
                      className="relative mt-3 text-3xl font-extrabold leading-[1.08] tracking-tight"
                    >
                      Votre prix,
                      <br />
                      bloqué à vie.
                    </DialogPrimitive.Title>
                  </div>

                  <div className="flex flex-col gap-4 px-6 pb-5 pt-4">
                    <LaunchOfferPrice offer={offer} reduce={reduce} />

                    <motion.p
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.34 }}
                      className="text-pretty text-[14.5px] leading-normal text-[#C3CBDA]"
                    >
                      {offer.guarantee}, {offer.condition}.
                    </motion.p>

                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.4 }}
                    >
                      <LaunchOfferCountdown label={offer.countdownLabel} remainingMs={offer.endsAtMs - now} reduce={reduce} />
                    </motion.div>

                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.46 }}
                      className="flex flex-col items-stretch gap-1.5"
                    >
                      <motion.button
                        type="button"
                        onClick={showDetail}
                        whileTap={{ scale: 0.98 }}
                        className={`relative overflow-hidden ${CTA_CLASS}`}
                      >
                        <span className="inline-flex items-center gap-2">
                          Voir l&apos;offre
                          <ArrowRight className="size-4" aria-hidden="true" />
                        </span>
                        {reduce ? null : (
                          <motion.span
                            aria-hidden="true"
                            className="absolute inset-y-0 left-0 w-10 -skew-x-12 bg-white/25"
                            initial={{ x: -80 }}
                            animate={{ x: 460 }}
                            transition={{ repeat: Infinity, repeatDelay: 4, duration: 1.1, ease: "easeInOut" }}
                          />
                        )}
                      </motion.button>
                      <button
                        type="button"
                        onClick={close}
                        className="rounded-lg px-4 py-2 text-sm font-bold text-[#8D97AC] underline-offset-4 hover:underline"
                      >
                        Plus tard
                      </button>
                    </motion.div>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="detail"
                  initial={{ opacity: 0, x: slide }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.22 }}
                  className="flex min-h-0 flex-1 flex-col bg-[#070B16]"
                >
                  <div className="px-5 pt-5">
                    <LaunchOfferBack onBack={() => setScreen("hook")} />
                  </div>

                  <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pb-4 pt-3">
                    <div>
                      <DialogPrimitive.Title className="text-[28px] font-extrabold leading-tight tracking-tight">
                        L&apos;offre de lancement
                      </DialogPrimitive.Title>
                      <p className="mt-1 text-sm text-[#8D97AC]">Le même DetailFlow, à un prix qui ne bougera plus.</p>
                    </div>

                    <LaunchOfferPlans offer={offer} interval={billing} onIntervalChange={setBillingInterval} reduce={reduce} />

                    <LaunchOfferIncluded highlights={offer.highlights} reduce={reduce} />
                  </div>

                  <LaunchOfferFooter
                    offer={offer}
                    interval={billing}
                    isOwner={isOwner}
                    pending={pending}
                    error={error}
                    onSubscribe={subscribe}
                  />
                </motion.div>
              )}
            </LaunchOfferScreens>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </MotionConfig>
  )
}

type BillingInterval = "month" | "year"

/**
 * Masquée sur le retour de paiement (le webhook n'a pas forcément encore enregistré l'abonnement) et dès la
 * fin du lancement, y compris dans un onglet resté ouvert : on n'affiche jamais un prix périmé.
 */
export function isLaunchDialogHidden(pathname: string | null, now: number, endsAtMs: number): boolean {
  return now >= endsAtMs || Boolean(pathname?.startsWith("/admin/abonnement/retour"))
}

/**
 * Passage d'un écran à l'autre. Pas de `initial={false}` ici : il bloquerait toutes les animations
 * d'ouverture du premier écran (cascade, reflets, trait sur l'ancien prix).
 */
export function LaunchOfferScreens({ children }: { children: React.ReactNode }) {
  return <AnimatePresence mode="wait">{children}</AnimatePresence>
}

/** Prix de lancement en grand ; ancien prix barré et remise empilés à droite. */
export function LaunchOfferPrice({ offer, reduce }: { offer: LaunchOfferView; reduce: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.28 }}
      className="flex items-end gap-2.5"
    >
      <span className="whitespace-nowrap text-[56px] font-extrabold leading-[0.9] tracking-tighter tabular-nums">
        {offer.monthlyLabel}
      </span>
      <span className="whitespace-nowrap pb-1 text-[15px] font-semibold text-[#AEB7C8]">/ mois</span>
      <div className="ml-auto flex flex-col items-end gap-1">
        <span className="relative text-lg font-bold text-[#5d6880] tabular-nums">
          {offer.regularMonthlyLabel}
          <motion.span
            aria-hidden="true"
            className="absolute left-0 top-1/2 h-0.5 w-full origin-left bg-current"
            initial={{ scaleX: reduce ? 1 : 0 }}
            animate={{ scaleX: 1 }}
            transition={{ delay: 0.5, duration: 0.35 }}
          />
        </span>
        {offer.monthlyDiscountLabel ? (
          <motion.span
            initial={{ opacity: 0, scale: reduce ? 1 : 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.85 }}
            className="whitespace-nowrap rounded-lg border border-[#7CF0B5]/20 bg-[#7CF0B5]/10 px-2 py-0.5 text-xs font-extrabold text-[#7CF0B5]"
          >
            − {offer.monthlyDiscountLabel} / mois
          </motion.span>
        ) : null}
      </div>
    </motion.div>
  )
}

export function LaunchOfferBack({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-[15px] font-bold text-[#5AA2FF]">
      <ChevronLeft className="size-4" aria-hidden="true" />
      Retour
    </button>
  )
}

/** Icônes de la maquette, dans l'ordre des points forts ; coche au-delà. */
const HIGHLIGHT_ICONS = [Sparkles, Calendar, MapPin, ShoppingBag]

export function LaunchOfferIncluded({ highlights, reduce }: { highlights: string[]; reduce: boolean }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-extrabold uppercase tracking-[0.12em] text-[#8D97AC]">Tout est inclus</h3>
      <ul className="divide-y divide-[#182136] rounded-2xl border border-[#1b2438] bg-[#0d1322]">
        {highlights.map((line, i) => {
          const Icon = HIGHLIGHT_ICONS[i] ?? Check
          return (
            <motion.li
              key={line}
              initial={{ opacity: 0, y: reduce ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.04 }}
              className="flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold text-[#DDE3EE]"
            >
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-[#15244a]">
                <Icon className="size-4 text-[#5AA2FF]" aria-hidden="true" />
              </span>
              <span>{line}</span>
            </motion.li>
          )
        })}
      </ul>
    </div>
  )
}

/** Parcours d'abonnement existant. Renvoie le message à afficher, `null` si la redirection est lancée. */
export async function startLaunchCheckout(
  interval: BillingInterval,
  assign: (url: string) => void,
): Promise<string | null> {
  try {
    const result = await startSaasCheckoutAction("ENTERPRISE", interval)
    if (!result.ok) return result.error
    assign(result.url)
    return null
  } catch {
    return "Impossible de démarrer la souscription. Réessayez dans un instant."
  }
}

export function LaunchOfferCountdown({ label, remainingMs, reduce }: { label: string; remainingMs: number; reduce: boolean }) {
  const { days, hours, minutes } = splitCountdown(remainingMs)
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#1c2740] bg-[#0a0f1c] px-3.5 py-3">
      <p className="max-w-32 text-xs font-semibold text-[#8D97AC]">{label}</p>
      {/* Le temps restant diffère entre rendu serveur et navigateur. */}
      <div className="flex gap-1.5" suppressHydrationWarning>
        <CountdownUnit value={days} unit="Jours" reduce={reduce} />
        <CountdownUnit value={hours} unit="H" reduce={reduce} />
        <CountdownUnit value={minutes} unit="Min" reduce={reduce} />
      </div>
    </div>
  )
}

function CountdownUnit({ value, unit, reduce }: { value: number; unit: string; reduce: boolean }) {
  return (
    <div className="flex w-12 flex-col items-center overflow-hidden rounded-xl bg-[#121b30] py-1.5">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ y: reduce ? 0 : 10, opacity: reduce ? 1 : 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: reduce ? 0 : -10, opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="text-lg font-extrabold leading-none tabular-nums"
          suppressHydrationWarning
        >
          {String(value).padStart(2, "0")}
        </motion.span>
      </AnimatePresence>
      <span className="mt-1 text-xs font-bold uppercase tracking-wider text-[#8D97AC]">{unit}</span>
    </div>
  )
}

/** Bascule Mensuel / Annuel, cartes « Avant » / « Ensuite » et ligne d'économie : tout suit la périodicité. */
export function LaunchOfferPlans({
  offer,
  interval,
  onIntervalChange,
  reduce,
}: {
  offer: LaunchOfferView
  interval: BillingInterval
  onIntervalChange: (value: BillingInterval) => void
  reduce: boolean
}) {
  const yearly = interval === "year"
  const period = yearly ? "/ an" : "/ mois"
  const saving = yearly ? offer.annualSavingLabel : offer.yearlySavingLabel
  return (
    <>
      {offer.yearlyAvailable ? (
        <div
          role="radiogroup"
          aria-label="Périodicité"
          className="relative grid shrink-0 grid-cols-2 rounded-2xl border border-[#1b2438] bg-[#0f1626] p-1 text-[13.5px]"
        >
          <motion.span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-[#1c2a47] shadow-[0_2px_8px_#0006]"
            initial={false}
            animate={{ x: yearly ? "100%" : 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
          />
          {(["month", "year"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={interval === value}
              onClick={() => onIntervalChange(value)}
              className={`relative z-10 rounded-xl px-1 py-2 font-bold transition-colors ${
                interval === value ? "text-[#F2F5FB]" : "text-[#8D97AC]"
              }`}
            >
              {value === "month" ? "Mensuel" : "Annuel"}
              {value === "year" && offer.yearlyNote ? (
                <span className="font-extrabold text-[#7CF0B5]"> · {offer.yearlyNote}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid shrink-0 grid-cols-2 gap-2.5">
        <Card delay={0.05} reduce={reduce} highlighted title={`Avant le ${offer.deadlineDayLabel}`}>
          <motion.p
            key={interval}
            initial={{ opacity: reduce ? 1 : 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
            className="text-3xl font-extrabold tracking-tight tabular-nums"
          >
            {yearly ? offer.yearlyLabel : offer.monthlyLabel}
            <span className="text-[13px] font-semibold tracking-normal text-[#AEB7C8]"> {period}</span>
          </motion.p>
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#DCE8FF]">
            <Lock className="size-3" aria-hidden="true" />
            Garanti à vie
          </p>
        </Card>
        <Card delay={0.11} reduce={reduce} title="Ensuite">
          <p className="text-3xl font-extrabold tracking-tight text-[#69748b] tabular-nums">
            {yearly ? offer.regularYearlyLabel : offer.regularMonthlyLabel}
            <span className="text-[13px] font-semibold tracking-normal"> {period}</span>
          </p>
          <p className="text-xs font-semibold text-[#8D97AC]">Pour les nouvelles inscriptions</p>
        </Card>
      </div>

      {saving ? (
        <div className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-[#7CF0B5]/20 bg-[#7CF0B5]/5 px-3.5 py-3 text-[13.5px] font-semibold leading-snug text-[#C9F7DF]">
          <CircleCheck className="size-5 shrink-0 text-[#7CF0B5]" aria-hidden="true" />
          <p>
            Soit <strong className="font-extrabold text-[#7CF0B5]">{`${saving} économisés par an`}</strong>,{" "}
            {offer.condition}.
          </p>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-[#8D97AC]">
          {offer.guarantee}, {offer.condition}.
        </p>
      )}
    </>
  )
}

/** Date limite et bouton fixes en bas ; le bouton d'achat est réservé au propriétaire. */
export function LaunchOfferFooter({
  offer,
  interval,
  isOwner,
  pending,
  error,
  onSubscribe,
}: {
  offer: LaunchOfferView
  interval: BillingInterval
  isOwner: boolean
  pending: boolean
  error: string | null
  onSubscribe: () => void
}) {
  const price = interval === "year" ? `${offer.yearlyLabel} / an` : `${offer.monthlyLabel} / mois`
  return (
    <div className="flex flex-col gap-2 px-5 pb-4 pt-3">
      <p className="flex items-center justify-center gap-1.5 text-[12.5px] font-bold text-[#F5C451]">
        <Clock className="size-3.5" aria-hidden="true" />
        Jusqu&apos;au {offer.deadlineLabel}
      </p>
      {isOwner ? (
        <motion.button
          type="button"
          onClick={onSubscribe}
          disabled={pending}
          whileTap={{ scale: 0.98 }}
          className={`inline-flex items-center justify-center gap-2 disabled:opacity-70 ${CTA_CLASS}`}
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          {pending ? "Redirection vers Stripe…" : `M'abonner à ${price}`}
        </motion.button>
      ) : (
        <p className="text-center text-sm text-[#8D97AC]">Le propriétaire peut souscrire.</p>
      )}
      <p className="text-center text-xs text-[#8D97AC]">{offer.taxNote}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function Card({
  title,
  delay,
  reduce,
  highlighted,
  children,
}: {
  title: string
  delay: number
  reduce: boolean
  highlighted?: boolean
  children: React.ReactNode
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: reduce ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className={`flex flex-col gap-2 rounded-[20px] border p-3.5 ${
        highlighted
          ? "border-[#3b74f0] bg-gradient-to-b from-[#163a8f] via-[#0f1f45] to-[#0d1322] shadow-[0_0_40px_#1f6bff33]"
          : "border-[#1b2438] bg-[#0d1322]"
      }`}
    >
      <p
        className={`text-xs font-extrabold uppercase tracking-[0.11em] ${highlighted ? "text-[#BFD5FF]" : "text-[#8D97AC]"}`}
      >
        {title}
      </p>
      {children}
    </motion.div>
  )
}
