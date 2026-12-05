"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ChevronRight, Mail, MessageCircle } from "lucide-react"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { cn } from "@/lib/utils"
import { getFlowPack } from "@/lib/flow/packs"
import {
  FLOW_HELP_LOG_KEY,
  FLOW_IDLE_MS,
  FLOW_SIGNAL_EVENT,
  buildSupportMessage,
  formatInternationalPhone,
  isTypingNow,
  localDay,
  markHelpShown,
  parseHelpLog,
  registerFieldError,
  registerVisit,
  screenKeyFromPath,
  shouldOfferHelp,
  supportLinks,
  type FlowHelpSignal,
  type SupportContacts,
  type Visit,
} from "@/lib/flow/help"
import { flowCreateFirstServiceAction, flowFillHoursAction } from "@/app/admin/(dashboard)/flow/actions"
import { FlowMark, FlowSheet } from "./flow-ui"

/** Dernière frappe (tout l'espace pro) : sert à ne jamais déranger pendant une saisie. */
let lastInputAt = 0

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null
  const tag = el?.tagName
  const fieldFocused = Boolean(el && (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable))
  return isTypingNow({ fieldFocused, lastInputAt, now: Date.now() })
}

function readLog() {
  try {
    return parseHelpLog(localStorage.getItem(FLOW_HELP_LOG_KEY))
  } catch {
    return {}
  }
}

type View = "help" | "hours" | "service" | "support"

/**
 * L125 — Bouton « ? » de Flow sur chaque écran de l'espace pro, et bulle
 * « Je peux vous aider ? » quand la personne semble bloquée (au plus une fois
 * par écran et par jour, jamais pendant une saisie, désactivable).
 */
export function FlowHelp({
  spontaneous,
  companyName,
  support,
}: {
  /** Aide spontanée activée dans les réglages de Flow. */
  spontaneous: boolean
  companyName: string
  support: SupportContacts
}) {
  const pack = getFlowPack()
  const router = useRouter()
  const pathname = usePathname()
  const tab = useSearchParams().get("tab")
  const screen = screenKeyFromPath(pathname, tab)
  const help = pack.help[screen]

  const [bubble, setBubble] = useState(false)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<View>("help")
  const [faq, setFaq] = useState<number | null>(null)
  const [tried, setTried] = useState<string[]>(["l'aide de Flow"])
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const [service, setService] = useState({ name: pack.firstService.name, duration: String(pack.firstService.durationMin), price: "" })

  const visits = useRef<Visit[]>([])
  const fieldErrors = useRef<Record<string, number>>({})
  const sheetOpen = useRef(false)
  sheetOpen.current = open

  const signal = useCallback(
    (s: FlowHelpSignal) => {
      if (sheetOpen.current) return
      const today = localDay(new Date())
      const log = readLog()
      if (!shouldOfferHelp({ signal: s, screen, enabled: spontaneous, typing: isTyping(), log, today })) return
      try {
        localStorage.setItem(FLOW_HELP_LOG_KEY, JSON.stringify(markHelpShown(log, screen, today)))
      } catch {
        /* appareil sans stockage : la bulle reste possible, sans mémoire */
      }
      setBubble(true)
    },
    [screen, spontaneous],
  )

  // Changement d'écran : on referme tout, on compte les va-et-vient.
  useEffect(() => {
    setBubble(false)
    setOpen(false)
    fieldErrors.current = {}
    const r = registerVisit(visits.current, { screen, at: Date.now() })
    visits.current = r.history
    if (r.triggered) signal("back_forth")
  }, [screen, signal])

  // Inactivité (45 s) — `shouldOfferHelp` ne la retient que sur un écran de réglage.
  useEffect(() => {
    let timer = setTimeout(() => signal("idle"), FLOW_IDLE_MS)
    const reset = (e: Event) => {
      if (e.type === "keydown" || e.type === "input") lastInputAt = Date.now()
      clearTimeout(timer)
      timer = setTimeout(() => signal("idle"), FLOW_IDLE_MS)
    }
    const events = ["pointerdown", "keydown", "scroll", "input"] as const
    for (const e of events) window.addEventListener(e, reset, { passive: true })
    return () => {
      clearTimeout(timer)
      for (const e of events) window.removeEventListener(e, reset)
    }
  }, [signal])

  // Champ signalé invalide à l'écran (aria-invalid ou validation du navigateur), recherche sans résultat.
  useEffect(() => {
    const onField = (field: string) => {
      const r = registerFieldError(fieldErrors.current, field)
      fieldErrors.current = r.counts
      if (r.triggered) signal("field_error")
    }
    const keyOf = (el: Element) => el.getAttribute("name") || el.id || ""
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        const el = rec.target as Element
        if (el.getAttribute("aria-invalid") === "true" && keyOf(el)) onField(keyOf(el))
      }
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-invalid"] })
    const onInvalid = (e: Event) => {
      const el = e.target as Element | null
      if (el && keyOf(el)) onField(keyOf(el))
    }
    const onSignal = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string }>).detail
      if (detail?.type === "empty_search") signal("empty_search")
    }
    document.addEventListener("invalid", onInvalid, true)
    window.addEventListener(FLOW_SIGNAL_EVENT, onSignal)
    return () => {
      observer.disconnect()
      document.removeEventListener("invalid", onInvalid, true)
      window.removeEventListener(FLOW_SIGNAL_EVENT, onSignal)
    }
  }, [signal])

  function openSheet() {
    setBubble(false)
    setView("help")
    setFaq(null)
    setResult(null)
    setOpen(true)
  }

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, okText: string, attempt: string) {
    setResult(null)
    setTried((t) => (t.includes(attempt) ? t : [...t, attempt]))
    startTransition(async () => {
      const res = await action()
      setResult(res.ok ? { ok: true, text: okText } : { ok: false, text: res.error })
      if (res.ok) router.refresh()
    })
  }

  const message = buildSupportMessage({ screenTitle: help.title, tried: tried.join(" et "), companyName })
  const links = supportLinks(support, message, `Aide — ${help.title}`)
  const contactLine = [formatInternationalPhone(support.whatsapp), links.emailUrl ? support.email.trim() : ""]
    .filter(Boolean)
    .join(" · ")
  const canDoIt = screen === "hours" || screen === "services"
  const row = "flex min-h-12 w-full items-center justify-between gap-3 border-b border-border py-2 text-left text-base text-foreground"

  return (
    <>
      {bubble ? (
        <div
          role="status"
          className="flow-in fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom))] right-4 z-40 flex w-64 flex-col gap-2 rounded-2xl rounded-br-sm border border-primary bg-card p-3 shadow-xl lg:bottom-20 lg:right-6"
        >
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <FlowMark />
            Je peux vous aider ?
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={openSheet} className={btnPrimary}>
              Oui
            </button>
            <button type="button" onClick={() => setBubble(false)} className={btnOutline}>
              Non merci
            </button>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={openSheet}
        aria-label={`Aide de Flow : ${help.title}`}
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex size-12 items-center justify-center rounded-full border border-primary bg-card text-xl font-extrabold text-primary shadow-lg transition-transform hover:scale-105 lg:bottom-6 lg:right-6"
      >
        ?
      </button>

      <FlowSheet open={open} onClose={() => setOpen(false)} label={`Flow — ${help.title}`}>
        {view === "help" ? (
          <div className="flex flex-col gap-3">
            <span className="inline-flex items-center gap-2 pr-10 font-bold text-foreground">
              <FlowMark />
              Flow — {help.title}
            </span>
            <p className="text-base text-foreground">{help.intro}</p>
            <ul>
              {help.faq.map((f, i) => (
                <li key={f.q}>
                  <button type="button" aria-expanded={faq === i} onClick={() => setFaq(faq === i ? null : i)} className={row}>
                    {f.q}
                    <ChevronRight className={cn("size-4 shrink-0 text-primary transition-transform", faq === i && "rotate-90")} aria-hidden="true" />
                  </button>
                  {faq === i ? <p className="flow-in py-2 text-sm text-muted-foreground">{f.a}</p> : null}
                </li>
              ))}
            </ul>
            {canDoIt ? (
              <button type="button" onClick={() => setView(screen === "hours" ? "hours" : "service")} className={btnPrimary}>
                Faites-le pour moi
              </button>
            ) : null}
            <button type="button" onClick={() => setView("support")} className="min-h-11 font-semibold text-primary">
              Ça ne m&apos;aide pas
            </button>
          </div>
        ) : null}

        {view === "hours" ? (
          <div className="flex flex-col gap-3">
            <p className="pr-10 text-lg font-semibold text-foreground">Je remplis vos horaires ainsi :</p>
            <p className="text-base text-foreground">
              Lundi à vendredi, 9 h – 18 h.
              <br />
              Samedi et dimanche fermés.
            </p>
            {result ? (
              <p role="status" className={cn("text-sm font-medium", result.ok ? "text-primary" : "text-destructive")}>
                {result.text}
              </p>
            ) : null}
            {result?.ok ? (
              <button type="button" onClick={() => setOpen(false)} className={btnPrimary}>
                Fermer
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(flowFillHoursAction, "C'est fait : vos horaires sont enregistrés.", "« Faites-le pour moi »")}
                  className={btnPrimary}
                >
                  {pending ? "Enregistrement…" : "Oui, enregistrer"}
                </button>
                <button type="button" onClick={() => setView("help")} className={btnOutline}>
                  Non, je le fais
                </button>
              </>
            )}
          </div>
        ) : null}

        {view === "service" ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              const cents = Math.round(Number(service.price.replace(",", ".")) * 100)
              run(
                () =>
                  flowCreateFirstServiceAction({
                    name: service.name,
                    durationMin: Number(service.duration),
                    basePriceCents: Number.isFinite(cents) ? cents : null,
                  }),
                "C'est fait : votre prestation est en ligne.",
                "« Faites-le pour moi »",
              )
            }}
          >
            <p className="pr-10 text-lg font-semibold text-foreground">Votre première prestation</p>
            <label className="flex flex-col gap-1 text-sm text-muted-foreground">
              Nom
              <input
                name="flow-service-name"
                required
                value={service.name}
                onChange={(e) => setService({ ...service, name: e.target.value })}
                className="h-12 rounded-xl border border-border bg-background px-3 text-base text-foreground"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-sm text-muted-foreground">
                Durée (minutes)
                <input
                  name="flow-service-duration"
                  required
                  inputMode="numeric"
                  value={service.duration}
                  onChange={(e) => setService({ ...service, duration: e.target.value.replace(/[^\d]/g, "") })}
                  className="h-12 rounded-xl border border-border bg-background px-3 text-base text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-muted-foreground">
                Votre prix (€)
                <input
                  name="flow-service-price"
                  required
                  inputMode="decimal"
                  placeholder="À vous de fixer"
                  value={service.price}
                  onChange={(e) => setService({ ...service, price: e.target.value })}
                  className="h-12 rounded-xl border border-border bg-background px-3 text-base text-foreground"
                />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">Le prix est toujours fixé par vous.</p>
            {result ? (
              <p role="status" className={cn("text-sm font-medium", result.ok ? "text-primary" : "text-destructive")}>
                {result.text}
              </p>
            ) : null}
            {result?.ok ? (
              <button type="button" onClick={() => setOpen(false)} className={btnPrimary}>
                Fermer
              </button>
            ) : (
              <>
                <button type="submit" disabled={pending} className={btnPrimary}>
                  {pending ? "Enregistrement…" : "Créer la prestation"}
                </button>
                <button type="button" onClick={() => setView("help")} className={btnOutline}>
                  Non, je le fais
                </button>
              </>
            )}
          </form>
        ) : null}

        {view === "support" ? (
          <div className="flex flex-col gap-3">
            <p className="pr-10 text-lg font-semibold text-foreground">Notre équipe peut vous répondre.</p>
            {links.whatsappUrl ? (
              <a href={links.whatsappUrl} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
                <MessageCircle className="size-5" aria-hidden="true" />
                Écrire sur WhatsApp
              </a>
            ) : null}
            {links.emailUrl ? (
              <a href={links.emailUrl} className={btnOutline}>
                <Mail className="size-5" aria-hidden="true" />
                Envoyer un e-mail
              </a>
            ) : null}
            {contactLine ? <p className="text-sm text-muted-foreground">{contactLine}</p> : null}
            <p className="text-sm text-muted-foreground">Message prérempli : « {message} »</p>
          </div>
        ) : null}
      </FlowSheet>
    </>
  )
}
