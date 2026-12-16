"use client"

import { useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { upload } from "@vercel/blob/client"
import { Bold, Heading2, ImagePlus, Link2, List, ListOrdered } from "lucide-react"
import { BlogBody } from "@/lib/blog/render"
import { useConfirm } from "@/components/ui/confirm-dialog"
import {
  BLOG_BODY_MAX,
  BLOG_CITIES_MAX,
  BLOG_COVER_ALT_MAX,
  BLOG_SUMMARY_MAX,
  BLOG_TITLE_MAX,
  blogImagePrefix,
  blogImageSrc,
  isSlugLocked,
  parisScheduledLabel,
} from "@/lib/blog/model"
import { createBlogPost, deleteBlogPost, publishBlogPost, unpublishBlogPost, updateBlogPost } from "@/app/admin/(dashboard)/blog/actions"

type Props = {
  companyId: number
  companySlug: string
  /** OWNER / ADMIN : publier, dépublier, supprimer. EMPLOYEE : brouillons seulement (refus aussi côté serveur). */
  canManage: boolean
  /** Prestations de CE tenant (lues côté serveur). */
  services: { id: number; name: string }[]
  post: {
    id: number
    slug: string
    title: string
    summary: string
    body: string
    coverImage: string | null
    coverAlt: string
    cities: string
    serviceId: number | null
    status: string
    publishedAt: Date | string | null
  } | null
  /** L187 : heure de publication d'un article programmé (lue à part). */
  scheduledFor?: Date | null
}

/** Éditeur Markdown restreint : barre d'outils + aperçu (à côté sur ordinateur, onglet sur téléphone). */
export function BlogEditor({ companyId, companySlug, canManage, services, post, scheduledFor }: Props) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [title, setTitle] = useState(post?.title ?? "")
  const [slug, setSlug] = useState(post?.slug ?? "")
  const [summary, setSummary] = useState(post?.summary ?? "")
  const [body, setBody] = useState(post?.body ?? "")
  const [cover, setCover] = useState<string | null>(post?.coverImage ?? null)
  const [coverAlt, setCoverAlt] = useState(post?.coverAlt ?? "")
  const [cities, setCities] = useState(post?.cities ?? "")
  const [serviceId, setServiceId] = useState<string>(post?.serviceId ? String(post.serviceId) : "")
  const [tab, setTab] = useState<"edit" | "preview">("edit")
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const [ask, confirmDialog] = useConfirm()
  const published = post?.status === "published"
  const scheduled = post?.status === "scheduled"
  const slugLocked = scheduled || isSlugLocked(post?.publishedAt)
  // EMPLOYEE face à un article publié ou programmé : lecture seule (le serveur refuse aussi).
  const readOnly = (published || scheduled) && !canManage

  function wrap(before: string, after = "") {
    const el = area.current
    if (!el) return
    const { selectionStart: s, selectionEnd: e } = el
    setBody(body.slice(0, s) + before + body.slice(s, e) + after + body.slice(e))
    requestAnimationFrame(() => el.focus())
  }

  async function uploadImage(file: File): Promise<string | null> {
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"
      const r = await upload(`${blogImagePrefix(companyId)}${Date.now()}.${ext}`, file, {
        access: "private",
        handleUploadUrl: "/api/blog-upload",
      })
      return r.pathname
    } catch {
      setMsg({ ok: false, text: "Échec du téléversement de l'image (JPEG, PNG ou WebP, 6 Mo maximum)." })
      return null
    }
  }

  function save(then?: "publish" | "unpublish") {
    setMsg(null)
    start(async () => {
      const input = {
        title,
        slug: slugLocked && post ? post.slug : slug,
        summary,
        body,
        coverImage: cover,
        coverAlt,
        cities,
        serviceId: serviceId || null,
      }
      const saved = post ? await updateBlogPost(post.id, input) : await createBlogPost(input)
      if (!saved.ok) return setMsg({ ok: false, text: saved.error })
      if (then) {
        const r = await (then === "publish" ? publishBlogPost(saved.id) : unpublishBlogPost(saved.id))
        // Article déjà créé : on bascule en édition pour qu'un second clic ne crée pas de doublon.
        if (!r.ok && !post) return router.replace(`/admin/blog/${saved.id}`)
        if (!r.ok) return setMsg({ ok: false, text: r.error })
      }
      if (!post) return router.replace(`/admin/blog/${saved.id}`)
      setMsg({ ok: true, text: then === "publish" ? "Article publié." : then === "unpublish" ? "Article repassé en brouillon." : "Enregistré." })
      router.refresh()
    })
  }

  // Sans enregistrement préalable : l'annulation reste possible quel que soit l'état de la saisie.
  function cancelSchedule(id: number) {
    setMsg(null)
    start(async () => {
      const r = await unpublishBlogPost(id)
      if (!r.ok) return setMsg({ ok: false, text: r.error })
      setMsg({ ok: true, text: "Programmation annulée." })
      router.refresh()
    })
  }

  const btn = "min-h-11 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
  const tool = "inline-flex size-10 items-center justify-center rounded-md border border-border hover:bg-muted"
  const input = "h-11 rounded-lg border border-border bg-background px-3 text-base font-normal"
  const hint = "font-normal text-muted-foreground"

  return (
    <div className="space-y-4">
      {scheduled && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3 text-sm">
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">PROGRAMMÉ</span>
          <p>
            {scheduledFor ? `Programmé le ${parisScheduledLabel(scheduledFor)}. ` : ""}Il sera publié automatiquement.
          </p>
        </div>
      )}
      <div className="grid gap-3">
        <label className="grid gap-1 text-sm font-medium">
          Titre
          <input value={title} maxLength={BLOG_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className={input} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Adresse de l&apos;article
          <input
            value={slug}
            maxLength={80}
            readOnly={slugLocked}
            aria-readonly={slugLocked}
            placeholder="generee-depuis-le-titre"
            onChange={(e) => !slugLocked && setSlug(e.target.value)}
            className={`${input} ${slugLocked ? "cursor-not-allowed bg-muted text-muted-foreground" : ""}`}
          />
          <span className={`text-xs ${hint}`}>
            /blog/{slug || "…"} · {scheduled ? "verrouillée : l'article est programmé." : slugLocked ? "verrouillée : l'article a déjà été publié." : "figée après la première publication."}
          </span>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          <span>
            Résumé <span className={hint}>(rempli automatiquement si vide)</span>
          </span>
          <textarea
            value={summary}
            maxLength={BLOG_SUMMARY_MAX}
            rows={2}
            onChange={(e) => setSummary(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-base font-normal"
          />
        </label>
        <div className="grid gap-2 text-sm">
          <span className="font-medium">Photo de couverture</span>
          {cover ? (
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- aperçu admin d'une image privée */}
              <img src={blogImageSrc(companySlug, cover)} alt={coverAlt} className="h-20 rounded-lg object-cover" />
              <button type="button" className="min-h-11 text-destructive underline" onClick={() => setCover(null)}>
                Retirer
              </button>
            </div>
          ) : (
            <label className="flex min-h-24 cursor-pointer items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-muted-foreground">
              Choisir une photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ""
                  const p = f ? await uploadImage(f) : null
                  if (p) setCover(p)
                }}
              />
            </label>
          )}
        </div>
        {cover && (
          <label className="grid gap-1 text-sm font-medium">
            <span>
              Description de la photo <span className={hint}>(obligatoire)</span>
            </span>
            <input
              value={coverAlt}
              maxLength={BLOG_COVER_ALT_MAX}
              required
              placeholder="Ex. : capot traité après lavage"
              onChange={(e) => setCoverAlt(e.target.value)}
              className={input}
            />
          </label>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Mise en forme">
        <button type="button" className={tool} aria-label="Titre de section" onClick={() => wrap("# ")}>
          <Heading2 className="size-4" />
        </button>
        <button type="button" className={tool} aria-label="Gras" onClick={() => wrap("**", "**")}>
          <Bold className="size-4" />
        </button>
        <button type="button" className={tool} aria-label="Liste à puces" onClick={() => wrap("\n- ")}>
          <List className="size-4" />
        </button>
        <button type="button" className={tool} aria-label="Liste numérotée" onClick={() => wrap("\n1. ")}>
          <ListOrdered className="size-4" />
        </button>
        <button type="button" className={tool} aria-label="Lien" onClick={() => wrap("[", "](https://)")}>
          <Link2 className="size-4" />
        </button>
        <label className={`${tool} cursor-pointer`} aria-label="Insérer une image">
          <ImagePlus className="size-4" />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              const p = f ? await uploadImage(f) : null
              if (p) setBody((b) => `${b}${b && !b.endsWith("\n") ? "\n\n" : ""}![Description de la photo](${p})\n\n`)
            }}
          />
        </label>
        <div className="ml-auto flex gap-1 lg:hidden" role="tablist">
          {(["edit", "preview"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`${btn} ${tab === t ? "bg-muted" : ""}`}
            >
              {t === "edit" ? "Rédaction" : "Aperçu"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <textarea
          ref={area}
          value={body}
          maxLength={BLOG_BODY_MAX}
          onChange={(e) => setBody(e.target.value)}
          rows={18}
          aria-label="Contenu de l'article"
          placeholder="Rédigez votre article. # Titre de section, **gras**, - liste, [lien](https://…)"
          className={`min-h-80 rounded-lg border border-border bg-background p-3 font-mono text-sm ${tab === "preview" ? "hidden lg:block" : ""}`}
        />
        <div className={`min-h-80 rounded-lg border border-border bg-card p-4 ${tab === "edit" ? "hidden lg:block" : ""}`} aria-label="Aperçu de l'article">
          <p className="mb-4 text-2xl font-bold">{title || "Titre de l'article"}</p>
          <BlogBody body={body} imageUrl={(p) => (p.startsWith(blogImagePrefix(companyId)) ? blogImageSrc(companySlug, p) : null)} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium">
          <span>
            Ville(s) <span className={hint}>(séparées par des virgules)</span>
          </span>
          <input
            value={cities}
            maxLength={BLOG_CITIES_MAX}
            placeholder="Ex. : Annecy, Seynod"
            onChange={(e) => setCities(e.target.value)}
            className={input}
          />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          <span>
            Prestation liée <span className={hint}>(facultatif : le bouton « Réserver » l&apos;ouvre directement)</span>
          </span>
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={input}>
            <option value="">Aucune</option>
            {services.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {readOnly ? (
          <p className="text-sm text-muted-foreground">Article {published ? "publié" : "programmé"} : seuls le propriétaire et les administrateurs peuvent le modifier.</p>
        ) : (
          <button type="button" className={btn} disabled={pending} onClick={() => save()}>
            {published || scheduled ? "Enregistrer" : "Enregistrer le brouillon"}
          </button>
        )}
        {scheduled && canManage && (
          <button type="button" className={btn} disabled={pending} onClick={() => cancelSchedule(post.id)}>
            Annuler la programmation
          </button>
        )}
        {!canManage ? null : published ? (
          <button type="button" className={btn} disabled={pending} onClick={() => save("unpublish")}>
            Dépublier
          </button>
        ) : (
          <button
            type="button"
            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"
            disabled={pending}
            onClick={() => save("publish")}
          >
            Publier
          </button>
        )}
        {post && canManage && (
          <button
            type="button"
            className={`${btn} text-destructive`}
            disabled={pending}
            onClick={async () => {
              if (!(await ask({ title: "Supprimer définitivement cet article ?" }))) return
              start(async () => {
                const r = await deleteBlogPost(post.id)
                if (!r.ok) return setMsg({ ok: false, text: r.error })
                router.replace("/admin/blog")
              })
            }}
          >
            Supprimer
          </button>
        )}
        {!canManage && !published && !scheduled && (
          <p className="text-xs text-muted-foreground">La publication est réservée au propriétaire et aux administrateurs.</p>
        )}
        {msg && (
          <p role="status" className={`text-sm ${msg.ok ? "text-emerald-600" : "text-destructive"}`}>
            {msg.text}
          </p>
        )}
      </div>
      {confirmDialog}
    </div>
  )
}
