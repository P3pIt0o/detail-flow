import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { guideSlugForTheme, slugOf, type FlowGuide } from "@/lib/flow/guide"
import { searchItems } from "@/lib/flow/tips/search"
import type { FlowTipsTexts } from "@/lib/flow/tips/model"

type Tip = { theme: string; titre: string; texte: string }
type Sheet = { id: string; nom: string } & Record<string, unknown>

export type PracticesData = {
  title: string
  intro: string
  tipPrefix: string
  manufacturer: string
  themes: Array<{ key: string; label: string; tips: string[] }>
  tips: Tip[]
  sheets: Sheet[]
  sheetLabels: Record<string, string>
  ads: { title: string; steps: string[]; note: string }
}

const card = "flex flex-col gap-2 rounded-2xl border border-border bg-card p-4"

/** Tout le texte d'une fiche (pour la recherche) : valeurs texte, listes et sous-objets. */
function flatText(v: unknown): string {
  if (typeof v === "string") return v
  if (Array.isArray(v)) return v.map(flatText).join(" ")
  if (v && typeof v === "object") return Object.values(v as Record<string, unknown>).map(flatText).join(" ")
  return ""
}

function Value({ v }: { v: unknown }) {
  if (typeof v === "string") return <p className="text-muted-foreground">{v}</p>
  if (Array.isArray(v)) {
    return (
      <ul className="list-disc pl-5 text-muted-foreground">
        {v.map((x, i) => (
          <li key={i}>{typeof x === "string" ? x : Object.values(x as Record<string, unknown>).filter((y) => typeof y === "string").join(" : ")}</li>
        ))}
      </ul>
    )
  }
  if (v && typeof v === "object") {
    return (
      <ul className="list-disc pl-5 text-muted-foreground">
        {Object.entries(v as Record<string, unknown>).map(([k, x]) => (
          <li key={k}>
            {k} : {Array.isArray(x) ? x.join(", ") : String(x)}
          </li>
        ))}
      </ul>
    )
  }
  return null
}

/** L129 — « Bonnes pratiques » : conseils du terrain par thème, fiches par prestation, guide publicité. */
export function PracticesView({
  data,
  theme,
  tenant,
  guide = null,
  q = "",
  tips: tipsInfo = null,
}: {
  data: PracticesData
  theme: string
  tenant: string | null
  /** L155 — recherche tolérante (`?q=`), faite côté serveur. */
  q?: string
  /** L155 — textes du pack et « Mes astuces gardées » ; null = pack sans astuces. */
  tips?: { texts: FlowTipsTexts; kept: Array<{ titre: string; texte: string }> } | null
  /** L143 — guide du pack : « Voir le guide » sous les conseils qui correspondent à un type. */
  guide?: FlowGuide | null
}) {
  const current = data.themes.find((t) => t.key === theme) ?? data.themes[0]
  const query = q.trim()
  const searching = query.length > 0
  const tips = searching
    ? searchItems(data.tips, query, (t) => `${t.titre} ${t.texte}`)
    : data.tips.filter((t) => current.tips.includes(t.theme))
  const sheets = searching ? searchItems(data.sheets, query, (s) => flatText(s)) : data.sheets
  const types = guide?.data ? (searching ? searchItems(guide.data.types_de_nettoyage, query, (t) => flatText(t)) : guide.data.types_de_nettoyage) : []
  const texts = tipsInfo?.texts ?? null
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{data.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{data.intro}</p>
      </header>
      {texts ? (
        <form method="get" action="/admin/flow/bonnes-pratiques" role="search" className="flex flex-wrap gap-2">
          {tenant ? <input type="hidden" name="tenant" value={tenant} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={query}
            maxLength={80}
            aria-label={texts.searchLabel}
            placeholder={texts.searchLabel}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-base text-foreground"
          />
          <button type="submit" className="flex min-h-11 items-center rounded-xl bg-primary px-4 font-semibold text-primary-foreground">
            {texts.searchButton}
          </button>
        </form>
      ) : null}
      {searching && tips.length + sheets.length + types.length === 0 ? <p className="text-muted-foreground">{texts?.noResult}</p> : null}
      {texts && guide?.data && types.length > 0 ? (
        <>
          <h2 className="mt-2 text-lg font-bold text-foreground">{texts.byType}</h2>
          <ul className="flex flex-col gap-2">
            {types.map((t) => (
              <li key={t.type}>
                <Link href={withTenant(`/admin/flow/guide?type=${slugOf(t.type)}`, tenant)} className={cn(card, "flex min-h-11 flex-col font-semibold text-foreground")}>
                  {t.type}
                  {t.outils.length > 0 ? <span className="text-sm font-normal text-muted-foreground">{t.outils.slice(0, 3).join(", ")}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <nav aria-label="Thèmes" className={cn("flex-wrap gap-2", searching ? "hidden" : "flex")}>
        {data.themes.map((t) => (
          <Link
            key={t.key}
            href={withTenant(`/admin/flow/bonnes-pratiques?theme=${t.key}`, tenant)}
            aria-current={t.key === current.key ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center rounded-full border px-4",
              t.key === current.key ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {current.key === "pub" && !searching ? (
        <section className={card}>
          <h2 className="font-bold text-foreground">{data.ads.title}</h2>
          <ol className="list-decimal pl-5 text-muted-foreground">
            {data.ads.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
          <p className="text-sm text-muted-foreground">{data.ads.note}</p>
        </section>
      ) : null}
      {tips.map((t) => {
        const slug = guide ? guideSlugForTheme(guide, t.theme) : null
        return (
          <section key={t.titre} className={card}>
            <h2 className="font-bold text-foreground">{t.titre}</h2>
            <p className="text-muted-foreground">
              {data.tipPrefix}
              {t.texte}
            </p>
            <p className="text-sm text-muted-foreground">{data.manufacturer}</p>
            {guide && slug ? (
              <Link
                href={withTenant(`/admin/flow/guide?type=${slug}`, tenant)}
                className="flex min-h-11 items-center text-sm font-semibold text-primary"
              >
                {guide.texts.seeGuide}
              </Link>
            ) : null}
          </section>
        )
      })}
      {sheets.length > 0 ? <h2 className="mt-2 text-lg font-bold text-foreground">Par prestation</h2> : null}
      {sheets.map((s) => (
        <details key={s.id} className={card}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-bold text-foreground">
            {s.nom}
            <ChevronRight className="size-4" aria-hidden="true" />
          </summary>
          {Object.entries(s)
            .filter(([k]) => data.sheetLabels[k])
            .map(([k, v]) => (
              <div key={k} className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold text-foreground">{data.sheetLabels[k]}</h3>
                <Value v={v} />
              </div>
            ))}
        </details>
      ))}
      {texts && !searching ? (
        <section aria-labelledby="kept-title" className={card}>
          <h2 id="kept-title" className="font-bold text-foreground">
            {texts.keptTitle}
            {tipsInfo && tipsInfo.kept.length > 0 ? (
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {(tipsInfo.kept.length === 1 ? texts.keptCountOne : texts.keptCount).replace("{n}", String(tipsInfo.kept.length))}
              </span>
            ) : null}
          </h2>
          {tipsInfo && tipsInfo.kept.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {tipsInfo.kept.map((t) => (
                <li key={t.titre}>
                  <p className="font-semibold text-foreground">{t.titre}</p>
                  <p className="text-muted-foreground">{t.texte}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">{texts.keptEmpty}</p>
          )}
        </section>
      ) : null}
    </div>
  )
}
