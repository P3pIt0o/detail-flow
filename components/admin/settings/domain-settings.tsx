"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { DnsRecord } from "@/lib/custom-domains/shared"
import { OFFRE_UNIQUE } from "@/lib/pricing/offer-mode"
import { ALL_IN_OFFER_NAME, LEGACY_COMMERCIAL_PLANS } from "@/lib/pricing/plans"
import {
  removeCustomDomainAction,
  saveCustomDomainAction,
  verifyCustomDomainAction,
} from "@/app/admin/(dashboard)/parametres/domaine/actions"

export type DomainView =
  | { kind: "unavailable" }
  | { kind: "locked" }
  | { kind: "empty" }
  | {
      kind: "pending" | "active"
      domain: string
      records: DnsRecord[]
      lastCheckError: string | null
      checked: boolean
      graceEndsAt: string | null
    }

const CHECK_LINES: Record<string, { txt: boolean; text: string }> = {
  txt_missing: { txt: false, text: "La preuve de propriété (ligne TXT) n'est pas encore visible." },
  dns_not_ready: { txt: true, text: "L'adresse ne pointe pas encore vers votre page : vérifiez la ligne CNAME." },
  taken: { txt: true, text: "Cette adresse est déjà utilisée par une autre page." },
  vercel_error: { txt: true, text: "La vérification est momentanément indisponible. Elle sera refaite automatiquement." },
}

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">Actif</span>
  ) : (
    <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">En attente</span>
  )
}

function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
    >
      {done ? "Copié" : "Copier"}
    </Button>
  )
}

function RecordBlock({ title, record }: { title: string; record: DnsRecord }) {
  return (
    <div className="space-y-1.5 rounded-lg bg-muted p-3 text-sm">
      <p className="font-semibold text-foreground">{title}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Type</span>
        <code className="break-all text-[0.8rem]">{record.type}</code>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Nom</span>
        <code className="ml-auto break-all text-[0.8rem]">{record.name}</code>
        <CopyButton value={record.name} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Valeur</span>
        <code className="ml-auto break-all text-[0.8rem]">{record.value}</code>
        <CopyButton value={record.value} />
      </div>
    </div>
  )
}

export function DomainSettings({ view, canVerify }: { view: DomainView; canVerify: boolean }) {
  const router = useRouter()
  const [domain, setDomain] = useState("")
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null)
  const [busy, setBusy] = useState<"save" | "verify" | "remove" | null>(null)
  const [, startTransition] = useTransition()
  const [ask, confirmDialog] = useConfirm()

  function run(kind: "save" | "verify" | "remove", fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) {
    setMsg(null)
    setBusy(kind)
    startTransition(async () => {
      const res = await fn()
      setBusy(null)
      if (!res.ok) setMsg({ type: "err", text: res.error ?? "Une erreur est survenue." })
      else if (res.message) setMsg({ type: "ok", text: res.message })
      router.refresh()
    })
  }

  async function remove() {
    const ok = await ask({
      title: "Retirer ce domaine ?",
      description: "Votre page restera disponible à son adresse DetailFlow.",
      confirmLabel: "Retirer le domaine",
    })
    if (!ok) return
    run("remove", removeCustomDomainAction)
  }

  const feedback = msg ? (
    <p role="status" className={msg.type === "ok" ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
      {msg.text}
    </p>
  ) : null

  if (view.kind === "unavailable") {
    return (
      <Card className="p-5">
        <p className="text-sm text-muted-foreground">Cet écran est momentanément indisponible. Réessayez plus tard.</p>
      </Card>
    )
  }

  if (view.kind === "locked") {
    return (
      <Card className="space-y-1 p-5">
        <p className="font-semibold text-foreground">Disponible avec la formule {OFFRE_UNIQUE ? ALL_IN_OFFER_NAME : LEGACY_COMMERCIAL_PLANS[2].name}</p>
        <p className="text-sm text-muted-foreground text-pretty">
          Affichez votre page de réservation à votre propre adresse, par exemple reservation.monentreprise.fr.
        </p>
      </Card>
    )
  }

  if (view.kind === "empty") {
    return (
      <Card className="space-y-3 p-5">
        <div>
          <Label htmlFor="custom-domain" className="text-base font-semibold">
            Quelle adresse voulez-vous utiliser ?
          </Label>
          <p className="text-sm text-muted-foreground text-pretty">
            Un sous-domaine d&apos;un nom que vous possédez déjà. Votre site et vos e-mails actuels ne changent pas.
          </p>
        </div>
        <Input
          id="custom-domain"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="reservation.monentreprise.fr"
          autoComplete="off"
          inputMode="url"
        />
        <div>
          <Button type="button" disabled={busy !== null || !domain.trim()} onClick={() => run("save", () => saveCustomDomainAction(domain))}>
            {busy === "save" ? "Enregistrement…" : "Continuer"}
          </Button>
        </div>
        {feedback}
      </Card>
    )
  }

  const active = view.kind === "active"
  const [cname, txt] = view.records
  const check = !active && view.checked && view.lastCheckError ? CHECK_LINES[view.lastCheckError] : null

  // Formule perdue (aperçu validé) : l'avertissement et la ligne du domaine, rien d'autre.
  if (view.graceEndsAt) {
    return (
      <div className="space-y-4">
        <Card className="space-y-1 border-amber-300 bg-amber-50 p-5">
          <p className="font-semibold text-foreground">Votre formule n&apos;inclut plus le domaine personnalisé</p>
          <p className="text-sm text-muted-foreground text-pretty">
            Il reste actif jusqu&apos;au {view.graceEndsAt}, puis sera détaché. Votre page DetailFlow et vos données sont conservées.
          </p>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <code className="break-all text-sm font-semibold">{view.domain}</code>
            <StatusBadge active={active} />
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <code className="break-all text-sm font-semibold">{view.domain}</code>
          <StatusBadge active={active} />
        </div>

        {active ? (
          <p className="text-sm text-muted-foreground text-pretty">
            Votre page de réservation est en ligne à cette adresse, en connexion sécurisée (HTTPS).
          </p>
        ) : check ? (
          // Résultat d'une vérification incomplète (aperçu validé) : le bilan ✓/✗ seul.
          <div className="rounded-lg bg-muted p-3 text-sm">
            {check.txt ? <p>✓ Preuve de propriété trouvée</p> : null}
            <p>✗ {check.text}</p>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground text-pretty">
              Chez le vendeur de votre nom de domaine (OVH, IONOS, Wix…), ouvrez la zone DNS et ajoutez ces deux lignes.
            </p>
            {cname ? <RecordBlock title="1. Diriger l'adresse vers votre page" record={cname} /> : null}
            {txt ? <RecordBlock title="2. Prouver que le domaine est à vous" record={txt} /> : null}
            <p className="text-sm text-muted-foreground text-pretty">
              La prise en compte peut prendre quelques heures. Vous pouvez fermer cette page : la vérification
              repasse toute seule toutes les 30 minutes.
            </p>
          </>
        )}

        <div className="flex flex-wrap gap-2">
          {active ? (
            <a
              href={`https://${view.domain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80"
            >
              Ouvrir ma page
            </a>
          ) : canVerify ? (
            <Button type="button" disabled={busy !== null} onClick={() => run("verify", verifyCustomDomainAction)}>
              {busy === "verify" ? "Vérification…" : "Vérifier maintenant"}
            </Button>
          ) : null}
          <Button type="button" variant="outline" disabled={busy !== null} onClick={remove}>
            {busy === "remove" ? "Retrait…" : "Retirer ce domaine"}
          </Button>
        </div>
        {feedback}
      </Card>
      {confirmDialog}
    </div>
  )
}
