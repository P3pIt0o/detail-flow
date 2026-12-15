"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StickySaveBar } from "@/components/admin/settings/more-options"
import { saveDepositChoice } from "@/app/admin/(dashboard)/parametres/actions"
import { DEPOSIT_DELAYS, formatIban, isValidIban, type DepositChoice } from "@/lib/booking/deposit"
import { previewDeposit } from "@/lib/booking/v2"
import { formatPrice } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Prix d'exemple pour illustrer le montant choisi. */
const EXAMPLE_CENTS = 15000

const CHOICES: { value: DepositChoice; title: string; detail: string | null }[] = [
  { value: "card", title: "Par carte, au moment de réserver", detail: "Le client paie en ligne, la réservation se confirme toute seule." },
  { value: "transfer", title: "Par virement ou Wero, après la réservation", detail: "Les instructions sont écrites pour vous. Vous notez l'acompte reçu." },
  { value: "none", title: "Pas d'acompte", detail: null },
]

const SELECT_CLASS =
  "flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

type Props = {
  initialChoice: DepositChoice
  depositType: string
  depositValue: number
  iban: string
  holder: string
  wero: string
  delayHours: number
  /** Compte de paiement relié et capable d'encaisser. */
  connected: boolean
  /** L'acompte est réellement demandé par carte à la réservation. */
  collecting: boolean
  /** La totalité est aujourd'hui encaissée en ligne à la réservation. */
  fullPayment?: boolean
  /** Le client peut aujourd'hui choisir de payer la totalité en ligne (« au choix »). */
  offersFull?: boolean
  cardAllowed: boolean
  paymentsHref: string
  /** Ancien texte libre, encore envoyé aux clients tant qu'aucun IBAN n'est enregistré. */
  currentInstructions?: string
}

export function DepositSettings(props: Props) {
  const [choice, setChoice] = useState<DepositChoice>(props.initialChoice)
  const [type, setType] = useState<"percent" | "fixed">(props.depositType === "fixed" ? "fixed" : "percent")
  // Aucun montant prérempli : seul un montant déjà enregistré est repris.
  const [value, setValue] = useState(() => {
    if (props.depositType === "none" || props.depositValue <= 0) return ""
    return String(props.depositType === "fixed" ? props.depositValue / 100 : props.depositValue)
  })
  const [iban, setIban] = useState(props.iban ? formatIban(props.iban) : "")
  const [holder, setHolder] = useState(props.holder)
  const [wero, setWero] = useState(props.wero)
  const [delay, setDelay] = useState(props.delayHours)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const amount = Number.parseFloat(value.replace(",", ".")) || 0
  const stored = type === "fixed" ? Math.round(amount * 100) : Math.round(amount)
  const example = previewDeposit(EXAMPLE_CENTS, type, type === "percent" ? Math.min(stored, 100) : stored)
  const badIban = choice === "transfer" && iban.trim() !== "" && !isValidIban(iban)
  const cardBlocked = choice === "card" && (!props.cardAllowed || !props.connected)
  // Choix « carte » déjà enregistré ou repris, mais paiement en ligne coupé ailleurs.
  const cardInactive =
    choice === "card" && props.initialChoice === "card" && !cardBlocked && !props.collecting && !props.fullPayment
  const [confirmFull, setConfirmFull] = useState(false)
  // « Au choix » reste proposé avec « Par carte » : seuls les deux autres choix le retirent.
  const losesOption = Boolean(props.offersFull) && choice !== "card"
  const leavesFull = (Boolean(props.fullPayment) && choice !== "none" && !cardBlocked) || losesOption

  function save() {
    setMsg(null)
    startTransition(async () => {
      const r = await saveDepositChoice({
        choice,
        depositType: type,
        depositValue: stored,
        iban,
        holder,
        wero,
        delayHours: delay,
        confirmLeaveFull: leavesFull && confirmFull,
      })
      setMsg(r.ok ? { ok: true, text: "Paramètres enregistrés." } : { ok: false, text: r.error ?? "Erreur" })
    })
  }

  return (
    <div className="max-w-2xl space-y-6">
      <section id="reglage-acompte" className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="mb-3 text-lg font-semibold">Comment vos clients règlent-ils l&apos;acompte ?</legend>
          {CHOICES.map((c) => (
            <div
              key={c.value}
              className={cn(
                "rounded-xl border bg-card",
                choice === c.value ? "border-2 border-primary" : "border-border",
              )}
            >
              <label className="flex min-h-11 cursor-pointer items-start gap-3 p-3">
                <input
                  type="radio"
                  name="depositChoice"
                  value={c.value}
                  checked={choice === c.value}
                  onChange={() => {
                    setChoice(c.value)
                    setConfirmFull(false)
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="text-sm">
                  <span className="font-semibold text-foreground">{c.title}</span>
                  {c.value === "card" && (
                    <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-sm text-primary-foreground">
                      Recommandé
                    </span>
                  )}
                  {c.detail && <span className="block text-muted-foreground">{c.detail}</span>}
                </span>
              </label>

              {c.value === "card" && (cardBlocked || cardInactive) && (
                <div className="mx-3 mb-3 space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
                  {cardInactive ? (
                    <p>Le paiement en ligne n&rsquo;est pas actif : rien n&rsquo;est encaissé. Enregistrez pour l&rsquo;activer.</p>
                  ) : props.cardAllowed ? (
                    <>
                      <p>Reliez votre compte de paiement pour encaisser par carte.</p>
                      <Link
                        href={props.paymentsHref}
                        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground sm:w-auto"
                      >
                        Relier mon compte de paiement
                      </Link>
                    </>
                  ) : (
                    <p>Le paiement par carte n&apos;est pas compris dans votre formule.</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </fieldset>

        {((props.fullPayment && !cardBlocked) || losesOption) && (
          <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
            {!leavesFull ? (
              <p>Vos clients continuent de payer la totalité en ligne.</p>
            ) : (
              <>
                <p>
                  {losesOption
                    ? "Vos clients peuvent aujourd’hui payer la totalité en ligne."
                    : "Vos clients paient aujourd’hui la totalité en ligne."}{" "}
                  En enregistrant,{" "}
                  {choice === "card"
                    ? "ils ne paieront plus que l’acompte."
                    : choice === "transfer"
                      ? "le paiement en ligne à la réservation s’arrête : ils paieront l’acompte par virement ou Wero."
                      : "le paiement en ligne à la réservation s’arrête : ils ne pourront plus payer la totalité en ligne."}
                </p>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
                  <input
                    type="checkbox"
                    name="confirmLeaveFull"
                    checked={confirmFull}
                    onChange={(e) => setConfirmFull(e.target.checked)}
                    className="size-5 shrink-0 accent-primary"
                  />
                  Je confirme ce changement
                </label>
              </>
            )}
          </div>
        )}

        {choice === "transfer" && (
          <div className="space-y-4">
            {!props.iban && props.currentInstructions?.trim() && (
              <div className="space-y-1 rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="font-medium text-foreground">Vos instructions actuelles</p>
                <p className="whitespace-pre-line text-foreground">{props.currentInstructions.trim()}</p>
                <p className="text-muted-foreground">
                  Vos clients les reçoivent encore, tant que votre IBAN n&rsquo;est pas enregistré.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="depositIban">IBAN</Label>
              <Input
                id="depositIban"
                value={iban}
                onChange={(e) => setIban(e.target.value)}
                autoComplete="off"
                aria-invalid={badIban}
              />
              {badIban && <p className="text-sm text-destructive">Cet IBAN n&apos;est pas valide.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="depositHolder">Titulaire du compte</Label>
              <Input id="depositHolder" value={holder} maxLength={100} onChange={(e) => setHolder(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="depositWero">Numéro Wero (facultatif)</Label>
              <Input id="depositWero" type="tel" value={wero} maxLength={30} onChange={(e) => setWero(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="depositDelay">Délai pour payer</Label>
              <select id="depositDelay" value={delay} onChange={(e) => setDelay(Number(e.target.value))} className={SELECT_CLASS}>
                {DEPOSIT_DELAYS.map((h) => (
                  <option key={h} value={h}>
                    {h} heures
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {choice !== "none" && (
          <div className="space-y-2">
            <Label htmlFor="depositValue">Montant de l&apos;acompte</Label>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Type d'acompte"
                value={type}
                onChange={(e) => {
                  setType(e.target.value as "percent" | "fixed")
                  setValue("")
                }}
                className={SELECT_CLASS}
              >
                <option value="percent">Pourcentage (%)</option>
                <option value="fixed">Montant fixe (€)</option>
              </select>
              <Input
                id="depositValue"
                type="number"
                inputMode="decimal"
                step={type === "percent" ? "1" : "0.01"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            {stored > 0 && (
              <p className="text-sm text-muted-foreground">
                Exemple : pour {formatPrice(EXAMPLE_CENTS)}, le client paie {formatPrice(example)}.
              </p>
            )}
          </div>
        )}
      </section>

      <StickySaveBar>
        <Button onClick={save} disabled={pending} className="min-h-11 w-full sm:w-auto">
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
        {msg && (
          <span role="status" className={msg.ok ? "text-sm text-primary" : "text-sm text-destructive"}>
            {msg.text}
          </span>
        )}
      </StickySaveBar>
    </div>
  )
}
