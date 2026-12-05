"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  SEO_DESCRIPTION_ADVISED,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_ADVISED,
  SEO_TITLE_MAX,
  type SeoSettings,
} from "@/lib/seo/settings"
import { saveSeoSettingsAction } from "@/app/admin/(dashboard)/referencement/actions"

type Props = {
  initial: SeoSettings
  /** Titre prérempli « Detailing à {ville} — {entreprise} ». */
  defaultTitle: string
  /** Adresse publique affichée dans l'aperçu Google. */
  siteUrl: string
  /** Sites sur mesure : titre et description non modifiables ici (D5). */
  editableTexts: boolean
  /** Propriétaire / administrateur (refus aussi côté serveur). */
  canManage: boolean
}

function Counter({ value, advised }: { value: number; advised: number }) {
  return (
    <span className={`block text-right text-xs ${value > advised ? "text-amber-600" : "text-muted-foreground"}`}>
      {value} / {advised}
    </span>
  )
}

/** Formulaire « Référencement » : aperçu du résultat Google mis à jour pendant la saisie. */
export function SeoSettingsForm({ initial, defaultTitle, siteUrl, editableTexts, canManage }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [title, setTitle] = useState(initial.homeTitle || defaultTitle)
  const [description, setDescription] = useState(initial.homeDescription)
  const [verification, setVerification] = useState(initial.googleSiteVerification)
  const [business, setBusiness] = useState(initial.googleBusinessUrl)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const disabled = !canManage || pending
  const input = "h-11 w-full rounded-lg border border-border bg-background px-3 text-base font-normal disabled:opacity-60"
  const label = "grid gap-1 text-sm font-medium"

  function submit() {
    setMsg(null)
    start(async () => {
      const r = await saveSeoSettingsAction({
        homeTitle: editableTexts && title.trim() !== defaultTitle ? title : editableTexts ? "" : initial.homeTitle,
        homeDescription: editableTexts ? description : initial.homeDescription,
        googleSiteVerification: verification,
        googleBusinessUrl: business,
      })
      if (!r.ok) return setMsg({ ok: false, text: r.error })
      setMsg({ ok: true, text: "Réglages enregistrés." })
      router.refresh()
    })
  }

  const preview = (
    <div className="rounded-xl bg-white p-4 font-[Arial,sans-serif] text-[13px] leading-snug text-[#4d5156] shadow-sm ring-1 ring-black/5">
      <p className="truncate">{siteUrl}</p>
      <p className="my-1 line-clamp-1 text-lg text-[#1a0dab]">{(editableTexts ? title : "") || defaultTitle}</p>
      <p className="line-clamp-2">{(editableTexts ? description : "") || "Description de votre page d'accueil sur Google."}</p>
    </div>
  )

  return (
    <section className="grid gap-6 lg:grid-cols-2" aria-label="Réglages Google">
      <div className="order-2 space-y-1 lg:order-1">
        {editableTexts ? (
          <>
            <label className={label}>
              Titre sur Google
              <input value={title} maxLength={SEO_TITLE_MAX} disabled={disabled} onChange={(e) => setTitle(e.target.value)} className={input} />
              <Counter value={title.length} advised={SEO_TITLE_ADVISED} />
            </label>
            <label className={label}>
              Description sur Google
              <textarea
                value={description}
                maxLength={SEO_DESCRIPTION_MAX}
                rows={3}
                disabled={disabled}
                placeholder="Ex. : Nettoyage et detailing automobile à Annecy. Réservez en ligne."
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base font-normal disabled:opacity-60"
              />
              <Counter value={description.length} advised={SEO_DESCRIPTION_ADVISED} />
            </label>
          </>
        ) : (
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            Votre site sur mesure a déjà son titre et sa description pour Google : ils ne se modifient pas ici.
          </p>
        )}
        <label className={label}>
          Code de validation Google Search Console
          <input
            value={verification}
            disabled={disabled}
            placeholder="Collez le code ou la balise fournie par Google"
            onChange={(e) => setVerification(e.target.value)}
            className={input}
          />
        </label>
        <label className={`${label} pt-3`}>
          Lien de votre fiche d&apos;établissement Google
          <input
            value={business}
            type="url"
            inputMode="url"
            disabled={disabled}
            placeholder="https://g.page/…"
            onChange={(e) => setBusiness(e.target.value)}
            className={input}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 pt-4">
          <button
            type="button"
            onClick={submit}
            disabled={disabled}
            className="min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            Enregistrer
          </button>
          {!canManage && <p className="text-xs text-muted-foreground">Réservé au propriétaire et aux administrateurs.</p>}
          {msg && (
            <p role="status" className={`text-sm ${msg.ok ? "text-emerald-600" : "text-destructive"}`}>
              {msg.text}
            </p>
          )}
        </div>
      </div>
      <div className="order-1 lg:order-2">
        <p className="mb-2 text-sm font-medium text-muted-foreground">Aperçu sur Google</p>
        {preview}
      </div>
    </section>
  )
}
