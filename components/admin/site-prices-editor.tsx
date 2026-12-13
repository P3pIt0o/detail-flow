"use client"

import { useState, useTransition } from "react"
import { saveSitePrice } from "@/app/admin/(dashboard)/prix-site/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { MAX_NOTE, PRICE_KINDS, amountText, type PriceKind, type PriceLine, type SitePrice, type SitePrices } from "@/lib/custom-sites/prices"

const FIELD = "h-11 rounded-lg"
const KIND_LABEL: Record<PriceKind, string> = { exact: "Prix exact", a_partir_de: "À partir de", sur_devis: "Sur devis" }
const COLUMNS = "md:grid md:grid-cols-[minmax(0,1fr)_8rem_10rem_minmax(0,1fr)_13rem] md:items-end md:gap-3"

function Row({ line, initial }: { line: PriceLine; initial: SitePrice }) {
  const [amount, setAmount] = useState(initial.priceCents == null ? "" : amountText(initial.priceCents))
  const [kind, setKind] = useState<PriceKind>(initial.priceKind)
  const [note, setNote] = useState(initial.note)
  // La note d'origine suit les prix : on reprend celle du serveur quand elle change.
  const [serverNote, setServerNote] = useState(initial.note)
  if (serverNote !== initial.note) {
    setServerNote(initial.note)
    // Sans écraser une saisie en cours, pas encore enregistrée.
    if (note === serverNote) setNote(initial.note)
  }
  const [status, setStatus] = useState<"idle" | "saved" | { error: string }>("idle")
  const [pending, start] = useTransition()
  const error = typeof status === "object" ? status.error : null
  const quote = kind === "sur_devis"
  const kinds = line.kinds ?? PRICE_KINDS.filter((k) => !(line.noQuote && k === "sur_devis"))
  const edit = <T,>(set: (v: T) => void, value: T) => {
    set(value)
    setStatus("idle")
  }

  return (
    <form
      className="border-b border-border py-3"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const res = await saveSitePrice({ cle: line.key, priceKind: kind, amount, note }).catch(() => ({
            ok: false as const,
            error: "Enregistrement impossible. Vérifiez votre connexion et réessayez.",
          }))
          setStatus(res.ok ? "saved" : { error: res.error })
        })
      }}
    >
      <div className={`flex flex-col gap-2 ${COLUMNS}`}>
        <p className="self-center text-sm font-medium">{line.label}</p>
        <label className="text-sm text-muted-foreground">
          <span className="md:sr-only">Montant (€)</span>
          <Input
            className={`${FIELD} text-right tabular-nums text-foreground`}
            inputMode="decimal"
            value={quote ? "" : amount}
            disabled={quote}
            aria-invalid={Boolean(error)}
            onChange={(e) => edit(setAmount, e.target.value)}
          />
        </label>
        {kinds.length > 1 ? (
          <label className="text-sm text-muted-foreground">
            <span className="md:sr-only">Type de prix</span>
            <select
              className={`${FIELD} block w-full border border-input bg-background px-2 text-sm text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50`}
              value={kind}
              onChange={(e) => edit(setKind, e.target.value as PriceKind)}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="hidden md:block" />
        )}
        {line.noNote ? (
          <span className="hidden md:block" />
        ) : (
          <label className="text-sm text-muted-foreground">
            <span className="md:sr-only">Note (facultative)</span>
            <Input className={`${FIELD} text-foreground`} maxLength={MAX_NOTE} value={note} onChange={(e) => edit(setNote, e.target.value)} />
          </label>
        )}
        <div className="flex items-center gap-2">
          <Button type="submit" variant="secondary" className="h-11" disabled={pending}>
            Enregistrer
          </Button>
          {status === "saved" && <span className="text-sm text-emerald-700 dark:text-emerald-400">✓ Enregistré</span>}
        </div>
      </div>
      <p role="status" className={error ? "mt-1 text-sm text-destructive" : "sr-only"}>
        {error ?? (status === "saved" ? `${line.label} : prix enregistré` : "")}
      </p>
    </form>
  )
}

export function SitePricesEditor({ lines, prices }: { lines: PriceLine[]; prices: SitePrices }) {
  const pages = [...new Set(lines.map((l) => l.page))]
  return (
    <>
      {pages.map((page) => (
        <section key={page} className="mt-8">
          <h2 className="text-lg font-semibold">{page}</h2>
          {/* En-têtes de la version ordinateur ; chaque champ garde son libellé pour les lecteurs d'écran. */}
          <div aria-hidden="true" className={`hidden border-b border-border pt-2 pb-1 text-sm text-muted-foreground ${COLUMNS}`}>
            <span>Ligne</span>
            <span>Montant (€)</span>
            <span>Type</span>
            <span>Note</span>
          </div>
          {lines
            .filter((l) => l.page === page)
            .map((l) => (
              <Row key={l.key} line={l} initial={prices[l.key]} />
            ))}
        </section>
      ))}
    </>
  )
}
