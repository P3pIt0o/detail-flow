"use client"

import Link from "next/link"
import { useRef, useState, useTransition } from "react"
import { upload } from "@vercel/blob/client"
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, X } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  KIND_LABELS,
  MAX_CAROUSEL,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  POST_KINDS,
  SLOT_LABELS,
  type PlatformSlot,
  type PostKind,
} from "@/lib/platform-social/model"
import * as actions from "@/app/super-admin/reseaux/actions"

/** L182 — écran Super-admin › Réseaux. Dates déjà mises en forme par le serveur (fuseau Europe/Zurich). */

export type PlannerData = {
  available: boolean
  configured: boolean
  error: string | null
  pick: { slot: PlatformSlot; accounts: { id: string; username: string }[] } | null
  accounts: { slot: PlatformSlot; username: string | null }[]
  week: { label: string; previous: string; next: string; days: { key: string; label: string }[] }
  posts: {
    id: number
    slot: PlatformSlot
    kind: PostKind
    status: string
    caption: string
    day: string
    time: string
    when: string
    link: string | null
    failure: string | null
    canRetry: boolean
  }[]
  defaultDate: string
}

const TABS = [
  { key: "upcoming", label: "À venir", statuses: ["scheduled", "publishing"], empty: "Aucune publication à venir. Programmez-en une avec le formulaire « Programmer »." },
  { key: "published", label: "Publiées", statuses: ["published"], empty: "Aucune publication publiée pour le moment." },
  { key: "failed", label: "En échec", statuses: ["failed"], empty: "Aucune publication en échec." },
] as const

const STATUS: Record<string, { label: string; tone: string }> = {
  scheduled: { label: "À venir", tone: "text-foreground" },
  publishing: { label: "En cours", tone: "text-foreground" },
  published: { label: "Publié", tone: "text-success" },
  failed: { label: "En échec", tone: "text-destructive" },
}

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "video/mp4": "mp4", "video/quicktime": "mov" }
const accepted = (kind: PostKind) =>
  kind === "reel" ? "video/mp4,video/quicktime" : kind === "story" ? "image/jpeg,video/mp4,video/quicktime" : "image/jpeg"

const box = "rounded-xl border border-border bg-card p-4"
const label = "flex flex-col gap-1.5 text-sm font-medium text-muted-foreground"
const trigger = "w-full text-foreground data-[size=default]:h-11"

export function SocialPlanner({ data }: { data: PlannerData }) {
  const [pending, start] = useTransition()
  const [ask, confirmDialog] = useConfirm()
  const [notice, setNotice] = useState<string | null>(data.error)
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("upcoming")

  const run = (action: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      try {
        const r = await action()
        setNotice(r.ok ? null : r.error)
      } catch {
        setNotice("Action impossible. Vérifiez votre connexion puis réessayez.")
      }
    })

  const inTab = (statuses: readonly string[]) => data.posts.filter((p) => statuses.includes(p.status))
  const current = TABS.find((t) => t.key === tab)!
  // La requête rend les plus récentes d'abord ; « À venir » se lit dans l'ordre chronologique.
  const rows = tab === "upcoming" ? [...inTab(current.statuses)].reverse() : inTab(current.statuses)

  return (
    <div data-page="reseaux" className="flex flex-col gap-4">
      {confirmDialog}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Réseaux</h1>
        <p className="mt-1 text-sm text-muted-foreground">Publications Instagram de DetailFlow et GroomFlow.</p>
      </div>
      {/* Sur téléphone, le formulaire est sous le calendrier : ce lien évite de le chercher. */}
      <a href="#programmer" className={buttonVariants({ variant: "secondary", className: "min-h-11 lg:hidden" })}>
        Programmer une publication
      </a>

      {!data.available ? (
        <p className={box}>La base n&apos;est pas prête : appliquez la migration L182, puis rechargez la page.</p>
      ) : null}
      {!data.configured ? <p className={box}>La connexion Instagram n&apos;est pas configurée sur ce serveur.</p> : null}
      {notice ? (
        <p role="alert" className="rounded-xl border border-destructive/40 p-4 text-sm text-destructive">
          {notice}
        </p>
      ) : null}

      {data.pick ? (
        <div className={box}>
          <p className="font-semibold">Quel compte Instagram pour {SLOT_LABELS[data.pick.slot]} ?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {data.pick.accounts.map((a) => (
              <Button
                key={a.id}
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() => run(() => actions.chooseAccountAction(data.pick!.slot, a.id))}
              >
                @{a.username}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {data.accounts.map((a) => {
          const connect = `/api/platform-social/connect?slot=${a.slot}`
          return (
            <div key={a.slot} className={`${box} flex flex-wrap items-center justify-between gap-3`}>
              <div>
                <p className="font-semibold">{SLOT_LABELS[a.slot]}</p>
                <p className="text-sm text-muted-foreground">{a.username ? `@${a.username} · connecté` : "Aucun compte connecté"}</p>
              </div>
              {!a.username ? (
                <a href={connect} className={buttonVariants({ className: "min-h-11" })}>
                  Connecter Instagram
                </a>
              ) : (
                <div className="flex gap-2">
                  <a href={connect} className={buttonVariants({ variant: "ghost", className: "min-h-11" })}>
                    Reconnecter
                  </a>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={pending}
                    onClick={async () => {
                      const ok = await ask({
                        title: `Déconnecter ${SLOT_LABELS[a.slot]} ?`,
                        description: "Les publications à venir de ce compte seront annulées.",
                        confirmLabel: "Déconnecter",
                      })
                      if (ok) run(() => actions.disconnectAction(a.slot))
                    }}
                  >
                    Déconnecter
                  </Button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <section className={box} aria-label="Calendrier de la semaine">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">{data.week.label}</p>
          <div className="flex gap-2">
            <Link href={`?semaine=${data.week.previous}`} className={buttonVariants({ variant: "secondary", className: "min-h-11" })}>
              <ChevronLeft aria-hidden="true" /> Précédente
            </Link>
            <Link href={`?semaine=${data.week.next}`} className={buttonVariants({ variant: "secondary", className: "min-h-11" })}>
              Suivante <ChevronRight aria-hidden="true" />
            </Link>
          </div>
        </div>
        <ul className="mt-3 grid gap-2 lg:grid-cols-7">
          {data.week.days.map((d) => (
            <li key={d.key} className="min-h-11 rounded-lg border border-border p-2 text-sm lg:min-h-28">
              <p className="text-muted-foreground">{d.label}</p>
              {data.posts
                .filter((p) => p.day === d.key && p.status !== "cancelled")
                .reverse()
                .map((p) => (
                  <p
                    key={p.id}
                    className={`mt-1 rounded-md border-l-[3px] bg-secondary px-2 py-1 tabular-nums ${p.status === "published" ? "border-success" : p.status === "failed" ? "border-destructive" : "border-primary"}`}
                  >
                    {p.time} · {KIND_LABELS[p.kind]}
                    <span className={`block ${STATUS[p.status]?.tone ?? ""}`}>
                      {SLOT_LABELS[p.slot]}
                      {p.status === "published" || p.status === "failed" ? ` · ${STATUS[p.status].label}` : ""}
                    </span>
                  </p>
                ))}
            </li>
          ))}
        </ul>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[420px_1fr]">
        <ScheduleForm data={data} />

        <section className={box} aria-label="Publications">
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto font-semibold">Publications</p>
            {TABS.map((t) => (
              <Button
                key={t.key}
                variant={t.key === tab ? "default" : "secondary"}
                aria-pressed={t.key === tab}
                className="min-h-11"
                onClick={() => setTab(t.key)}
              >
                {t.label} ({inTab(t.statuses).length})
              </Button>
            ))}
          </div>
          {rows.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">{current.empty}</p> : null}
          <ul className="mt-2 divide-y divide-border">
            {rows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {KIND_LABELS[p.kind]} · {SLOT_LABELS[p.slot]}
                  </p>
                  <p className="text-sm text-muted-foreground tabular-nums">{p.when}</p>
                  {p.caption ? <p className="truncate text-sm text-muted-foreground">{p.caption}</p> : null}
                  {p.failure ? <p className="mt-1 text-sm text-destructive">{p.failure}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-medium ${STATUS[p.status]?.tone ?? ""}`}>{STATUS[p.status]?.label}</span>
                  {p.status === "scheduled" ? (
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      disabled={pending}
                      onClick={async () => {
                        const ok = await ask({ title: "Annuler cette publication ?", confirmLabel: "Annuler la publication" })
                        if (ok) run(() => actions.cancelAction(p.id))
                      }}
                    >
                      Annuler
                    </Button>
                  ) : null}
                  {p.canRetry ? (
                    <Button variant="secondary" className="min-h-11" disabled={pending} onClick={() => run(() => actions.retryAction(p.id))}>
                      Réessayer
                    </Button>
                  ) : null}
                  {p.link ? (
                    <a href={p.link} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", className: "min-h-11" })}>
                      Voir sur Instagram
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

function ScheduleForm({ data }: { data: PlannerData }) {
  const connected = data.accounts.filter((a) => a.username)
  const [slot, setSlot] = useState<PlatformSlot>(connected[0]?.slot ?? "detailflow")
  const [kind, setKind] = useState<PostKind>("image")
  const [files, setFiles] = useState<File[]>([])
  const [caption, setCaption] = useState("")
  const [tag, setTag] = useState("")
  const [date, setDate] = useState(data.defaultDate)
  const [time, setTime] = useState("18:30")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // Même clé pour la même saisie : un nouvel appui ne double pas ; une saisie modifiée en reçoit une neuve.
  const key = useRef<{ content: string; id: string } | null>(null)
  const sent = useRef<{ files: File[]; paths: string[] } | null>(null)
  const ready = data.accounts.some((a) => a.slot === slot && a.username)
  const accountLabel = (s: PlatformSlot) => {
    const username = data.accounts.find((a) => a.slot === s)?.username
    return username ? `${SLOT_LABELS[s]} (@${username})` : SLOT_LABELS[s]
  }

  const move = (i: number, step: -1 | 1) => {
    const next = [...files]
    ;[next[i], next[i + step]] = [next[i + step], next[i]]
    setFiles(next)
  }

  async function submit(form: HTMLFormElement) {
    const max = kind === "carousel" ? MAX_CAROUSEL : 1
    const bad = files.find((f) => !TYPES[f.type] || f.size > (f.type.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES))
    if (files.length === 0 || files.length > max || bad) {
      setMessage({ ok: false, text: bad ? `${bad.name} : format ou taille non accepté.` : `Choisissez ${max > 1 ? `2 à ${max} images` : "un fichier"}.` })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      if (sent.current?.files !== files) {
        const paths: string[] = []
        for (const [i, f] of files.entries()) {
          const blob = await upload(`flow-social/platform-${Date.now()}-${i}.${TYPES[f.type]}`, f, {
            access: "private",
            handleUploadUrl: "/api/platform-social/upload",
            contentType: f.type,
            multipart: f.type.startsWith("video/"),
          })
          paths.push(blob.pathname)
        }
        sent.current = { files, paths }
      }
      const input = { account: slot, type: kind, mediaPaths: sent.current.paths, caption, tag, date, time }
      const content = JSON.stringify(input)
      if (key.current?.content !== content) key.current = { content, id: crypto.randomUUID() }
      const r = await actions.scheduleAction({ ...input, idempotencyKey: key.current.id })
      if (!r.ok) {
        setMessage({ ok: false, text: r.error })
        return
      }
      key.current = null
      sent.current = null
      setFiles([])
      setCaption("")
      setTag("")
      form.reset()
      setMessage({ ok: true, text: "Programmée." })
    } catch {
      setMessage({ ok: false, text: "Envoi impossible. Vérifiez votre connexion puis réessayez." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      id="programmer"
      className={`${box} flex scroll-mt-20 flex-col gap-4`}
      onSubmit={(e) => {
        e.preventDefault()
        void submit(e.currentTarget)
      }}
    >
      <p className="font-semibold">Programmer</p>
      <div className={label}>
        Compte
        <Select value={slot} onValueChange={(v) => setSlot(v as PlatformSlot)}>
          <SelectTrigger aria-label="Compte" className={trigger}>
            <SelectValue>{accountLabel(slot)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {data.accounts.map((a) => (
              <SelectItem key={a.slot} value={a.slot} className="min-h-11">
                {accountLabel(a.slot)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className={label}>
        Type
        <Select
          value={kind}
          onValueChange={(v) => {
            setKind(v as PostKind)
            setFiles([])
          }}
        >
          <SelectTrigger aria-label="Type" className={trigger}>
            <SelectValue>{KIND_LABELS[kind]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {POST_KINDS.map((k) => (
              <SelectItem key={k} value={k} className="min-h-11">
                {KIND_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <label className={label}>
        Médias (image JPEG 8 Mo, vidéo MP4 ou MOV 100 Mo)
        <Input
          key={kind}
          type="file"
          className="min-h-11 py-2.5"
          accept={accepted(kind)}
          multiple={kind === "carousel"}
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
        />
      </label>
      {kind === "carousel" && files.length > 0 ? (
        <ol className="divide-y divide-border text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate">
                {i + 1}. {f.name}
              </span>
              <Button type="button" variant="ghost" className="size-11" disabled={i === 0} aria-label={`Monter ${f.name}`} onClick={() => move(i, -1)}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" className="size-11" disabled={i === files.length - 1} aria-label={`Descendre ${f.name}`} onClick={() => move(i, 1)}>
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button type="button" variant="ghost" className="size-11" aria-label={`Retirer ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      {kind !== "story" ? (
        <label className={label}>
          Légende
          <Textarea className="min-h-20 text-foreground" maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </label>
      ) : null}
      <label className={label}>
        Identifier un compte (facultatif)
        <Input className="min-h-11 text-foreground" placeholder="@nomducompte" value={tag} onChange={(e) => setTag(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          Date
          <Input type="date" required className="min-h-11 text-foreground" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className={label}>
          Heure (Zurich)
          <Input type="time" required className="min-h-11 text-foreground" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <p className="text-sm text-muted-foreground">La publication part au passage suivant : à l&apos;heure pile ou à la demie.</p>
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-success" : "text-destructive"}`}>
          {message.text}
        </p>
      ) : null}
      {!ready ? <p className="text-sm text-muted-foreground">Connectez le compte {SLOT_LABELS[slot]} pour programmer.</p> : null}
      <Button type="submit" className="min-h-11" disabled={busy || !ready}>
        {busy ? "Envoi en cours…" : "Programmer"}
      </Button>
    </form>
  )
}
