import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { withTenant } from "@/lib/tenant-link"
import { guideSlugForTheme, type FlowGuide } from "@/lib/flow/guide"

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
}: {
  data: PracticesData
  theme: string
  tenant: string | null
  /** L143 — guide du pack : « Voir le guide » sous les conseils qui correspondent à un type. */
  guide?: FlowGuide | null
}) {
  const current = data.themes.find((t) => t.key === theme) ?? data.themes[0]
  const tips = data.tips.filter((t) => current.tips.includes(t.theme))
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{data.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{data.intro}</p>
      </header>
      <nav aria-label="Thèmes" className="flex flex-wrap gap-2">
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
      {current.key === "pub" ? (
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
        const slug = guide ? guideSlugForTheme(guide.data, t.theme) : null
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
      <h2 className="mt-2 text-lg font-bold text-foreground">Par prestation</h2>
      {data.sheets.map((s) => (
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
    </div>
  )
}
