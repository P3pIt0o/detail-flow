"use client"

import { startTransition, useActionState, useState } from "react"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import {
  retireWeeklyNewsAction,
  saveWeeklyNewsAction,
  unpublishBlogPostAction,
  type NewsletterActionState,
} from "@/app/super-admin/nouveautes/actions"

/* L187 — Cartes « L'actu de la semaine » et « Blog DetailFlow » (Super-admin › Nouveautés). */

export type PlatformContentData = {
  migrationApplied: boolean
  blogConfigured: boolean
  /** Slug de l'entreprise de la plateforme : son éditeur d'articles est ouvert sous ce tenant. */
  blogTenant: string | null
  currentWeek: string
  nextWeek: string
  /** Le ticket de la semaine en cours est déjà parti : la carte montre l'actu du suivant. */
  currentTicketGone?: boolean
  /** Actus récentes (la plus récente d'abord). */
  weekly: {
    id: number
    week: string
    title: string
    summary: string
    sourceName: string
    sourceUrl: string
    tool: { name: string; text: string; url: string } | null
    status: string
  }[]
  /** Articles de la plateforme (programmés et publiés). */
  posts: { id: number; title: string; slug: string; status: string; dateLabel: string }[]
}

const card = "rounded-xl border border-border bg-card p-5"
const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
const STATUS_LABEL: Record<string, string> = { prete: "Prête", retiree: "Retirée", envoyee: "Envoyée", draft: "Brouillon", scheduled: "Programmé", published: "Publié" }

function Feedback({ state }: { state: NewsletterActionState }) {
  if (!state) return null
  return (
    <p role="status" className={`mt-2 text-sm ${state.ok ? "text-emerald-600" : "text-destructive"}`}>
      {state.ok ? state.message : state.error}
    </p>
  )
}

function RetireButton({ id, label }: { id: number; label: string }) {
  const [state, action, pending] = useActionState(retireWeeklyNewsAction, null)
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium disabled:opacity-50">
        {label}
      </button>
      <Feedback state={state} />
    </form>
  )
}

export function WeeklyNewsForm({
  currentWeek,
  nextWeek,
  weekly,
  initialWeek,
}: Pick<PlatformContentData, "currentWeek" | "nextWeek" | "weekly"> & { initialWeek?: string }) {
  const [state, action, pending] = useActionState(saveWeeklyNewsAction, null)
  const [week, setWeek] = useState(initialWeek ?? currentWeek)
  // Prérempli avec l'actu prête de la semaine choisie.
  const ready = weekly.find((n) => n.week === week && n.status === "prete")
  return (
    <form
      action={action}
      // Envoi manuel : la saisie reste après un refus.
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        startTransition(() => action(data))
      }}
      className="mt-4 flex flex-col gap-3"
    >
      <label className="flex flex-col gap-1 text-sm">
        Semaine
        <select name="week" className={field} value={week} onChange={(e) => setWeek(e.target.value)}>
          <option value={currentWeek}>En cours ({currentWeek})</option>
          <option value={nextWeek}>Suivante ({nextWeek})</option>
        </select>
      </label>
      <div key={week} className="flex flex-col gap-3">
        <input name="title" required maxLength={140} defaultValue={ready?.title} placeholder="Titre" className={field} aria-label="Titre de l'actu" />
        <textarea name="summary" required maxLength={600} rows={3} defaultValue={ready?.summary} placeholder="Résumé (2 à 3 phrases, écrit par nous)" className={field} aria-label="Résumé" />
        <div className="grid gap-3 sm:grid-cols-2">
          <input name="sourceName" required maxLength={80} defaultValue={ready?.sourceName} placeholder="Nom de la source" className={field} aria-label="Nom de la source" />
          <input name="sourceUrl" required defaultValue={ready?.sourceUrl} placeholder="https://…" className={field} aria-label="Lien de l'article" />
        </div>
        <details className="text-sm" open={Boolean(ready?.tool)}>
          <summary className="cursor-pointer">Nouvel outil (facultatif)</summary>
          <div className="mt-2 flex flex-col gap-3">
            <input name="toolName" maxLength={80} defaultValue={ready?.tool?.name} placeholder="Nom de l'outil" className={field} aria-label="Nom de l'outil" />
            <input name="toolText" maxLength={200} defaultValue={ready?.tool?.text} placeholder="Une phrase" className={field} aria-label="Phrase sur l'outil" />
            <input name="toolUrl" defaultValue={ready?.tool?.url} placeholder="https://…" className={field} aria-label="Lien de l'outil" />
          </div>
        </details>
      </div>
      <div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Enregistrer l&apos;actu
        </button>
      </div>
      <Feedback state={state} />
    </form>
  )
}

function UnpublishButton({ id, scheduled }: { id: number; scheduled: boolean }) {
  const [state, action, pending] = useActionState(unpublishBlogPostAction, null)
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="text-sm underline underline-offset-2 disabled:opacity-50">
        {scheduled ? "Annuler la programmation" : "Dépublier"}
      </button>
      <Feedback state={state} />
    </form>
  )
}

type Post = PlatformContentData["posts"][number]

function PostActions({ post, blogTenant }: { post: Post; blogTenant: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {post.status === "published" ? (
        <Link href={`/blog/${post.slug}`} className="underline underline-offset-2">
          Voir
        </Link>
      ) : null}
      {blogTenant ? (
        <Link href={`/admin/blog/${post.id}?tenant=${encodeURIComponent(blogTenant)}`} className="underline underline-offset-2">
          Voir / modifier
        </Link>
      ) : null}
      {post.status !== "draft" ? <UnpublishButton id={post.id} scheduled={post.status === "scheduled"} /> : null}
    </div>
  )
}

/** Tableau sur ordinateur, liste sur mobile. */
function PostList({ posts, blogTenant }: Pick<PlatformContentData, "posts" | "blogTenant">) {
  return (
    <>
      <table className="mt-3 hidden w-full text-left text-sm sm:table">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">Date</th>
            <th scope="col" className="py-2 pr-3 font-medium">Titre</th>
            <th scope="col" className="py-2 pr-3 font-medium">Statut</th>
            <th scope="col" className="py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {posts.map((p) => (
            <tr key={p.id} className="border-t border-border/60">
              <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">{p.dateLabel}</td>
              <td className="py-2 pr-3 font-medium">{p.title}</td>
              <td className="py-2 pr-3">{STATUS_LABEL[p.status] ?? p.status}</td>
              <td className="py-2">
                <PostActions post={p} blogTenant={blogTenant} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-3 flex flex-col gap-3 sm:hidden">
        {posts.map((p) => (
          <li key={p.id} className="border-t border-border/60 pt-3 text-sm first:border-t-0 first:pt-0">
            <p className="font-medium">{p.title}</p>
            <p className="mb-1 text-muted-foreground">
              {p.dateLabel} · {STATUS_LABEL[p.status] ?? p.status}
            </p>
            <PostActions post={p} blogTenant={blogTenant} />
          </li>
        ))}
      </ul>
    </>
  )
}

export function PlatformContentCards({ data }: { data: PlatformContentData }) {
  const [editing, setEditing] = useState(false)
  if (!data.migrationApplied) {
    return (
      <div className={card}>
        <h2 className="text-lg font-semibold">L&apos;actu et le blog</h2>
        <p className="mt-2 text-sm text-muted-foreground">Indisponible : la migration L187 n&apos;est pas encore appliquée.</p>
      </div>
    )
  }
  // Actu du prochain ticket à partir : la semaine suivante une fois celui de cette semaine parti.
  const sentThisWeek = data.weekly.some((n) => n.week === data.currentWeek && n.status === "envoyee")
  const gone = data.currentTicketGone || sentThisWeek
  const targetWeek = gone ? data.nextWeek : data.currentWeek
  const ready = data.weekly.find((n) => n.week === targetWeek && n.status === "prete")
  const sent = data.weekly.find((n) => n.week === data.currentWeek && n.status === "envoyee")
  return (
    <div className="flex flex-col gap-6">
      <section className={card} aria-labelledby="actu-titre">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="actu-titre" className="text-lg font-semibold">
            L&apos;actu de la semaine
          </h2>
          {ready ? <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">PRÊTE</span> : null}
        </div>
        {sent ? <p className="mt-3 text-sm text-muted-foreground">Envoyée dans le ticket de cette semaine : {sent.title}</p> : null}
        {ready ? (
          <div className="mt-3 text-sm">
            <p className="font-medium">{ready.title}</p>
            <p className="mt-1 text-muted-foreground">
              {ready.sourceName} ·{" "}
              <a href={ready.sourceUrl} rel="noopener noreferrer nofollow" target="_blank" className="underline underline-offset-2">
                Voir l&apos;article
              </a>
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            {gone ? "Aucune actu pour le prochain ticket, il partira sans ce bloc." : "Aucune actu cette semaine, le ticket part sans ce bloc."}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-start gap-3">
          <button
            type="button"
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium"
          >
            Changer
          </button>
          {ready ? <RetireButton key={ready.id} id={ready.id} label={gone ? "Retirer" : "Retirer cette semaine"} /> : null}
        </div>
        {editing ? <WeeklyNewsForm currentWeek={data.currentWeek} nextWeek={data.nextWeek} weekly={data.weekly} initialWeek={targetWeek} /> : null}
        {data.weekly.length ? (
          <details className="mt-5 text-sm text-muted-foreground">
            <summary className="cursor-pointer">Historique</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {data.weekly.map((n) => (
                <li key={n.id}>
                  {n.week} · {STATUS_LABEL[n.status] ?? n.status} · {n.title}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
      <section className={card} aria-labelledby="blog-titre">
        <h2 id="blog-titre" className="text-lg font-semibold">
          Blog DetailFlow
        </h2>
        {!data.blogConfigured ? (
          <p className="mt-3 text-sm text-muted-foreground">Blog non configuré : renseignez PLATFORM_BLOG_COMPANY_ID.</p>
        ) : data.posts.length ? (
          <PostList posts={data.posts} blogTenant={data.blogTenant} />
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">Aucun article programmé ou publié.</p>
        )}
      </section>
    </div>
  )
}
