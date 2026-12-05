"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import type { TrackedProduct } from "@/lib/flow/store"
import { CONTAINER_CHOICES_ML, DEFAULT_ALERT_JOBS, DILUTION_CHOICES } from "@/lib/flow/products"
import { PACK_TEXTS, SUGGESTED_PRODUCTS } from "@/lib/flow/packs/detailing/products"
import { CONSO_TEXTS } from "@/lib/flow/packs/detailing/conso"
import { rebuyProductAction, saveProductConsoAction, saveTrackedProductAction } from "@/app/admin/(dashboard)/produits/flow-actions"
import { btnOutline, btnPrimary } from "@/components/admin/booking-hub/styles"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"

type Service = { id: number; name: string }

type Draft = {
  id?: number
  name: string
  containerMl: number
  isConcentrate: boolean
  dilutionParts: number
  usagePerJobMl: number
  alertJobs: number
  serviceIds: number[]
  priceEuros: string
  purchaseDate: string
  quantity: number
}

const today = () => new Date().toLocaleDateString("en-CA")
const liters = (ml: number) => `${(ml / 1000).toLocaleString("fr-FR")} L`
const input = "min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base text-foreground"
const chip = (on: boolean) =>
  cn("min-h-12 rounded-xl border px-3 text-base font-semibold", on ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-foreground")

const euros = (s: string) => Math.round(Number.parseFloat(s.replace(",", ".")) * 100)

function emptyDraft(): Draft {
  const s = SUGGESTED_PRODUCTS[0]
  return {
    name: "",
    containerMl: s.containerMl,
    isConcentrate: s.isConcentrate,
    dilutionParts: s.dilutionParts ?? 10,
    usagePerJobMl: s.usagePerJobMl,
    alertJobs: DEFAULT_ALERT_JOBS,
    serviceIds: [],
    priceEuros: "",
    purchaseDate: today(),
    quantity: 1,
  }
}

// Fiche : 3 touches au plus. 3 écrans ; un produit proposé saute directement au dernier.
const STEPS = ["name", "product", "usage"] as const

/** Saisie guidée : un sujet par écran, valeurs préremplies, boutons en bas. */
function Wizard({ initial, services, onDone }: { initial: Draft; services: Service[]; onDone: () => void }) {
  const [d, setD] = useState(initial)
  const [i, setI] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  const step = STEPS[i]
  const last = i >= STEPS.length - 1
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const what = d.name.trim().toLowerCase() || "ce produit"

  function next() {
    setError(null)
    if (step === "name" && !d.name.trim()) return setError("Donnez un nom au produit.")
    if (step === "usage" && !(d.usagePerJobMl > 0)) return setError("Indiquez une quantité.")
    if (!last) return setI(i + 1)
    const priceCents = d.id == null ? euros(d.priceEuros || "0") : 0
    if (!Number.isFinite(priceCents) || priceCents < 0) return setError("Prix invalide.")
    start(async () => {
      const r = await saveTrackedProductAction({
        id: d.id,
        name: d.name,
        priceCents,
        purchaseDate: d.purchaseDate,
        quantity: d.quantity,
        containerMl: d.containerMl,
        isConcentrate: d.isConcentrate,
        dilutionParts: d.isConcentrate ? d.dilutionParts : null,
        usagePerJobMl: d.usagePerJobMl,
        alertJobs: d.alertJobs,
        serviceIds: d.serviceIds,
      })
      if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
      router.refresh()
      onDone()
    })
  }

  let title = ""
  let body: React.ReactNode = null
  if (step === "name") {
    title = "Quel produit voulez-vous suivre ?"
    body = (
      <>
        <input className={input} value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Nom du produit" aria-label="Nom du produit" autoFocus />
        {d.id == null ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {SUGGESTED_PRODUCTS.map((s) => (
              <button
                key={s.name}
                type="button"
                className={chip(d.name === s.name)}
                onClick={() => {
                  // Produit proposé : tout est prérempli, on passe directement au dernier écran.
                  set({ name: s.name, containerMl: s.containerMl, isConcentrate: s.isConcentrate, dilutionParts: s.dilutionParts ?? d.dilutionParts, usagePerJobMl: s.usagePerJobMl })
                  setError(null)
                  setI(STEPS.length - 1)
                }}
              >
                {s.name}
              </button>
            ))}
          </div>
        ) : null}
      </>
    )
  } else if (step === "product") {
    title = `Votre ${what}`
    body = (
      <div className="grid gap-4">
      <div>
      <p className="mb-2 text-sm text-muted-foreground">Le bidon fait combien ?</p>
      <div className="grid grid-cols-3 gap-2">
        {CONTAINER_CHOICES_ML.map((ml) => (
          <button key={ml} type="button" className={chip(d.containerMl === ml)} aria-pressed={d.containerMl === ml} onClick={() => set({ containerMl: ml })}>
            {liters(ml)}
          </button>
        ))}
        <input
          className={cn(input, "col-span-3")}
          inputMode="decimal"
          aria-label="Autre contenance en litres"
          value={CONTAINER_CHOICES_ML.includes(d.containerMl) ? "" : String(d.containerMl / 1000)}
          placeholder="Autre (litres)"
          onChange={(e) => {
            const ml = Math.round(Number.parseFloat(e.target.value.replace(",", ".")) * 1000)
            if (ml > 0) set({ containerMl: ml })
          }}
        />
      </div>
      </div>
      <div>
      <p className="mb-2 text-sm text-muted-foreground">Vous le diluez ?</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={chip(d.isConcentrate)} aria-pressed={d.isConcentrate} onClick={() => set({ isConcentrate: true })}>
          Oui, concentré
        </button>
        <button type="button" className={chip(!d.isConcentrate)} aria-pressed={!d.isConcentrate} onClick={() => set({ isConcentrate: false })}>
          Non, prêt à l&apos;emploi
        </button>
      </div>
      </div>
      {d.isConcentrate ? (
        <div>
          <p className="mb-2 text-sm text-muted-foreground">Vous diluez votre {what} à combien ?</p>
          <div className="grid grid-cols-3 gap-2">
            {DILUTION_CHOICES.map((n) => (
              <button key={n} type="button" className={chip(d.dilutionParts === n)} aria-pressed={d.dilutionParts === n} onClick={() => set({ dilutionParts: n })}>
                1:{n}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      </div>
    )
  } else {
    const all = d.serviceIds.length === 0
    title = d.id == null ? "Quantité et achat" : "Quantité par prestation"
    body = (
      <div className="grid gap-4">
      <div>
      <p className="mb-2 text-sm text-muted-foreground">
        {d.isConcentrate ? "Produit dilué utilisé par prestation" : "Produit utilisé par prestation"}
      </p>
      <label className="flex items-center gap-2 text-base text-foreground">
        <input
          className={input}
          inputMode="numeric"
          value={d.usagePerJobMl || ""}
          onChange={(e) => set({ usagePerJobMl: Number.parseInt(e.target.value.replace(/\D/g, ""), 10) || 0 })}
          aria-label="Quantité par prestation en ml"
        />
        ml
      </label>
      </div>
      {services.length > 0 ? (
      <div>
      <p className="mb-2 text-sm text-muted-foreground">Pour quelles prestations ?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip(all)} aria-pressed={all} onClick={() => set({ serviceIds: [] })}>
          Toutes
        </button>
        {services.map((s) => {
          const on = d.serviceIds.includes(s.id)
          return (
            <button
              key={s.id}
              type="button"
              className={chip(on)}
              aria-pressed={on}
              onClick={() => set({ serviceIds: on ? d.serviceIds.filter((x) => x !== s.id) : [...d.serviceIds, s.id] })}
            >
              {s.name}
            </button>
          )
        })}
      </div>
      </div>
      ) : null}
      {d.id == null ? (
      <div className="grid gap-3">
        <label className="text-sm text-muted-foreground">
          Prix d&apos;un bidon (€)
          <input className={input} inputMode="decimal" value={d.priceEuros} onChange={(e) => set({ priceEuros: e.target.value })} placeholder="0,00" />
        </label>
        <label className="text-sm text-muted-foreground">
          Nombre de bidons
          <input className={input} inputMode="numeric" value={d.quantity} onChange={(e) => set({ quantity: Math.max(1, Number.parseInt(e.target.value, 10) || 1) })} />
        </label>
        <label className="text-sm text-muted-foreground">
          Date d&apos;achat
          <input className={input} type="date" value={d.purchaseDate} onChange={(e) => set({ purchaseDate: e.target.value })} />
        </label>
      </div>
      ) : null}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-primary/40 bg-card p-4">
      <p className="text-xs text-muted-foreground">
        {i + 1} / {STEPS.length}
      </p>
      <h3 className="mt-1 text-lg font-semibold text-foreground text-balance">{title}</h3>
      <div className="mt-3">{body}</div>
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-5 grid gap-2">
        <button type="button" className={btnPrimary} onClick={next} disabled={pending}>
          {last ? "Enregistrer" : "Continuer"}
        </button>
        <button type="button" className={btnOutline} onClick={() => (i === 0 ? onDone() : setI(i - 1))} disabled={pending}>
          {i === 0 ? "Annuler" : "Retour"}
        </button>
      </div>
    </div>
  )
}

/** « J'en ai racheté » : prix et date préremplis, puis « Le bidon précédent est-il fini ? ». */
function Rebuy({ p, onDone }: { p: TrackedProduct; onDone: () => void }) {
  const [step, setStep] = useState<"purchase" | "finished">("purchase")
  const [priceEuros, setPrice] = useState((p.priceCents / 100).toFixed(2).replace(".", ","))
  const [quantity, setQuantity] = useState(1)
  const [purchaseDate, setDate] = useState(today())
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function save() {
    const priceCents = euros(priceEuros || "0")
    if (!Number.isFinite(priceCents) || priceCents < 0) return setError("Prix invalide.")
    start(async () => {
      const r = await rebuyProductAction({ productId: p.id, priceCents, purchaseDate, quantity, finished })
      if (!r.ok) return setError(r.error ?? "Enregistrement impossible.")
      router.refresh()
      onDone()
    })
  }

  return (
    <div className="mt-3 rounded-xl border border-border p-3">
      {step === "purchase" ? (
        <div className="grid gap-3">
          <label className="text-sm text-muted-foreground">
            Prix d&apos;un bidon (€)
            <input className={input} inputMode="decimal" value={priceEuros} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <label className="text-sm text-muted-foreground">
            Nombre de bidons
            <input className={input} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(Math.max(1, Number.parseInt(e.target.value, 10) || 1))} />
          </label>
          <label className="text-sm text-muted-foreground">
            Date d&apos;achat
            <input className={input} type="date" value={purchaseDate} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
      ) : (
        <>
          <h4 className="text-base font-semibold text-foreground">Le bidon précédent est-il fini ?</h4>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className={chip(finished)} aria-pressed={finished} onClick={() => setFinished(true)}>
              Oui
            </button>
            <button type="button" className={chip(!finished)} aria-pressed={!finished} onClick={() => setFinished(false)}>
              Non
            </button>
          </div>
        </>
      )}
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 grid gap-2">
        <button type="button" className={btnPrimary} disabled={pending} onClick={() => (step === "purchase" ? setStep("finished") : save())}>
          {step === "purchase" ? "Continuer" : "Enregistrer"}
        </button>
        <button type="button" className={btnOutline} disabled={pending} onClick={() => (step === "purchase" ? onDone() : setStep("purchase"))}>
          {step === "purchase" ? "Annuler" : "Retour"}
        </button>
      </div>
    </div>
  )
}

export type ConsoView = { dilutionFabricant: string | null; doseConseilleeMl: number | null; suggested: string | null; realMl?: number | null }

/** L142 — carte « Suivi des produits » : dilution utilisée, dilution et dose conseillées par le fabricant. */
function ConsoCard({ p, c }: { p: TrackedProduct; c: ConsoView | undefined }) {
  const [dilution, setDilution] = useState(c?.dilutionFabricant ?? c?.suggested ?? "")
  const [dose, setDose] = useState(c?.doseConseilleeMl ? String(c.doseConseilleeMl) : "")
  const [message, setMessage] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()

  function save() {
    const doseMl = Number.parseInt(dose.replace(/\D/g, ""), 10)
    start(async () => {
      const r = await saveProductConsoAction({ productId: p.id, dilutionFabricant: dilution, doseConseilleeMl: doseMl > 0 ? doseMl : null })
      setMessage(r.ok ? "Enregistré." : (r.error ?? "Enregistrement impossible."))
      if (r.ok) router.refresh()
    })
  }

  return (
    <details className="mt-3" open>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">{CONSO_TEXTS.cardTitle}</summary>
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          {p.name} · {liters(p.containerMl)} · {formatPrice(p.priceCents)} · votre dilution : {p.isConcentrate && p.dilutionParts ? `1:${p.dilutionParts}` : "prêt à l'emploi"}
        </p>
        <p className="text-sm text-muted-foreground">
          Consommation réelle sur 3 semaines :{" "}
          {c?.realMl != null ? `environ ${Math.round(c.realMl)} ml de produit pur par ${PACK_TEXTS.jobWord}${p.isConcentrate && p.dilutionParts ? `, soit environ ${Math.round(c.realMl * (1 + p.dilutionParts))} ml dilué` : ""}` : "pas encore assez de données (2 achats et 5 prestations)"}
        </p>
        <label className="text-sm text-muted-foreground">
          Dilution conseillée par le fabricant
          {!dilution && !c?.suggested ? <span className="block text-foreground">{CONSO_TEXTS.labelOnPackage}</span> : null}
          <input className={input} value={dilution} onChange={(e) => setDilution(e.target.value)} placeholder={c?.suggested ?? CONSO_TEXTS.labelOnPackage} maxLength={60} />
        </label>
        <label className="text-sm text-muted-foreground">
          Dose conseillée par {PACK_TEXTS.jobWord} (ml de produit dilué)
          <input className={input} inputMode="numeric" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="à compléter" />
        </label>
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
        <button type="button" className={btnOutline} disabled={pending} onClick={save}>
          Enregistrer
        </button>
      </div>
    </details>
  )
}

/** L131 — suivi des produits Flow, au-dessus du tableau des achats (inchangé). */
export function ProductTracking({ products, services, conso = {} }: { products: TrackedProduct[]; services: Service[]; conso?: Record<number, ConsoView> }) {
  const [editing, setEditing] = useState<Draft | null>(null)
  const [rebuying, setRebuying] = useState<number | null>(null)

  if (editing) return <Wizard initial={editing} services={services} onDone={() => setEditing(null)} />

  return (
    <section aria-labelledby="flow-products-title" className="flex flex-col gap-3">
      <h2 id="flow-products-title" className="text-base font-semibold text-foreground">
        Suivi des produits
      </h2>
      {products.length === 0 ? (
        <div className="rounded-2xl border border-primary/40 bg-card p-4">
          <p className="text-base text-foreground">{PACK_TEXTS.invite}</p>
          <button type="button" className={cn(btnPrimary, "mt-3 w-full sm:w-auto")} onClick={() => setEditing(emptyDraft())}>
            Ajouter un produit à suivre
          </button>
        </div>
      ) : (
        <>
          {products.map((p) => (
            <div key={p.id} className={cn("rounded-2xl border bg-card p-4", p.low ? "border-destructive/50" : "border-border")}>
              <p className="text-base font-semibold text-foreground">{p.name}</p>
              <p className="text-base text-foreground">
                Environ {p.remainingJobs} {p.remainingJobs > 1 ? `${PACK_TEXTS.jobsWord} restantes` : `${PACK_TEXTS.jobWord} restante`}
                {p.low ? " : pensez à commander." : ""}
              </p>
              {p.costPerJobCents != null ? (
                <p className="text-sm text-muted-foreground">
                  {formatPrice(p.costPerJobCents)} de produit par {PACK_TEXTS.jobWord}
                </p>
              ) : null}
              <ConsoCard p={p} c={conso[p.id]} />
              {rebuying === p.id ? (
                <Rebuy p={p} onDone={() => setRebuying(null)} />
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:flex">
                  <button type="button" className={btnOutline} onClick={() => setRebuying(p.id)}>
                    J&apos;en ai racheté
                  </button>
                  <button
                    type="button"
                    className={btnOutline}
                    onClick={() =>
                      setEditing({
                        ...emptyDraft(),
                        id: p.id,
                        name: p.name,
                        containerMl: p.containerMl,
                        isConcentrate: p.isConcentrate,
                        dilutionParts: p.dilutionParts ?? 10,
                        usagePerJobMl: p.usagePerJobMl,
                        alertJobs: p.alertJobs,
                        serviceIds: p.serviceIds ?? [],
                      })
                    }
                  >
                    Modifier
                  </button>
                </div>
              )}
            </div>
          ))}
          <button type="button" className={cn(btnPrimary, "w-full sm:w-auto")} onClick={() => setEditing(emptyDraft())}>
            + Ajouter un produit à suivre
          </button>
        </>
      )}
    </section>
  )
}
