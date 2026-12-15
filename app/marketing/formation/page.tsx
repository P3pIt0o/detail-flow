import type { Metadata } from "next"
import Link from "next/link"
import { KitList } from "@/components/formation/kits"
import { FormationShell, SegmentedBar } from "@/components/formation/shell"
import { DrawnCheck, PathArt } from "@/components/formation/illustrations"
import { getCompanyMemberContext } from "@/lib/admin"
import { loadFlowProposal } from "@/lib/formation/flow-import"
import { COMING_SOON, PATHS, STEPS, TOOLS, libraryItems, stepsOfPath } from "@/lib/formation/content"
import { buildDossier, completedPaths, homeHeadline, isPathUnlocked, nextStep, pathProgress, stepNumber } from "@/lib/formation/progress"
import { stepPath } from "@/lib/formation/seo"
import { getFormationUser } from "@/lib/formation/session"
import { getAnswers, listDoneSteps } from "@/lib/formation/store"

export const metadata: Metadata = {
  title: "Formation DetailFlow — le centre de formation gratuit des detailers",
  description: "Deux parcours prêts (Démarrer et Lancer), deux autres bientôt, des calculateurs et des checklists pour ton activité de detailing. Gratuit, sans abonnement.",
  alternates: { canonical: "/formation" },
}

/** Retour du bouton « Confirmer mon inscription au Ticket » de l'e-mail. */
const TICKET: Record<string, string> = {
  confirme: "Inscription au Ticket confirmée.",
  connu: "Cette adresse était déjà dans notre liste : rien n'a été modifié.",
  bloque: "Cette adresse est désinscrite du Ticket ou ne reçoit plus nos e-mails : tu n'as pas été inscrit.",
  pays: "Le Ticket n'est pas encore envoyé dans ton pays : tu n'as pas été inscrit.",
  expire: "Ce lien de confirmation n'est plus valable : tu n'as pas été inscrit au Ticket.",
  erreur: "L'inscription au Ticket n'a pas pu être enregistrée. Réessaie avec le même bouton dans quelques minutes.",
}

function TicketNotice({ etat }: { etat?: string }) {
  const text = etat && Object.hasOwn(TICKET, etat) ? TICKET[etat] : null
  return text ? <p role="status" className="fm-card mb-4 p-4 text-[16px] font-semibold">{text}</p> : null
}

export default async function FormationHome({ searchParams }: { searchParams?: Promise<{ ticket?: string; error?: string }> } = {}) {
  const user = await getFormationUser()
  const sp = await searchParams
  const ticket = sp?.ticket
  // `?error=` : retour de Better Auth quand le lien de connexion est expiré ou déjà utilisé.
  if (!user) return <Public ticket={ticket} linkFailed={!!sp?.error} />
  const [done, answers] = await Promise.all([listDoneSteps(user.id), getAnswers(user.id)])
  const next = nextStep(done)
  const num = next ? stepNumber(next.key) : null
  const dossier = buildDossier(answers, done)
  const badges = completedPaths(done)
  const first = user.name.split(" ")[0]
  const demarrer = pathProgress("demarrer", done)
  const parcours2 = PATHS[1]
  const won = answers["premier-client"] === "oui"
  // Proposition de Flow : seulement pour un membre d'entreprise, entreprise lue dans la session.
  // `getCompanyMemberContext` renvoie null (ni 404 ni redirection) sans espace ou si l'entreprise est archivée.
  const ctx = await getCompanyMemberContext()
  const proposal = ctx ? await loadFlowProposal(user.id, ctx.tenant.id) : null
  return (
    <FormationShell active="accueil" signedIn done={done}>
      <TicketNotice etat={ticket} />
      <p className="fm-muted text-sm">Bonjour {first}</p>
      <h1 className="mt-1 text-[28px] font-extrabold leading-tight tracking-tight lg:text-4xl"><span className="fm-reflet">{homeHeadline(done, won)}</span></h1>
      {badges.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {badges.map((title) => (
            <li key={title} className="fm-card fm-reflet px-3 py-1.5 text-sm font-semibold" style={{ color: "var(--fm-ok)" }}>Parcours {title} terminé</li>
          ))}
        </ul>
      ) : null}
      {proposal ? (
        <Link href="/formation/reprise" className="fm-link fm-muted mt-2 inline-flex min-h-12 items-center text-sm underline">
          {proposal.line}
        </Link>
      ) : null}
      {/* Téléphone : dossier juste après la prochaine étape. Ordinateur : colonne de droite. */}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1.4fr_1fr] lg:grid-rows-[auto_auto_1fr]">
          {next && num ? (
            <section className="fm-hero p-5 sm:p-6" aria-labelledby="next-title">
              <p className="text-sm font-semibold" style={{ color: "var(--fm-blue)" }}>Parcours en cours · {next.minutes} min de lecture</p>
              <h2 id="next-title" className="mt-1 text-xl font-bold">{next.title}</h2>
              <p className="mt-2 text-[16px] leading-relaxed"><span className="font-semibold">Ce que tu sauras faire : </span>{next.sauras}</p>
              <div className="mt-4">
                <SegmentedBar done={pathProgress(next.path, done).done} total={num.total} label="Progression du parcours" />
              </div>
              <div className="mt-5 hidden min-[900px]:block">
                <Link href={stepPath(next.key)} className="fm-btn">Continuer l&apos;étape {num.n}</Link>
              </div>
            </section>
          ) : (
            <section className="fm-card p-5">
              <h2 className="text-xl font-bold">Les parcours rédigés sont terminés</h2>
              <p className="fm-muted mt-2 text-[16px]">Les prochaines étapes arrivent. En attendant, reprends tes outils et la bibliothèque.</p>
            </section>
          )}

          <aside className="fm-card h-fit scroll-mt-20 p-5 lg:col-start-2 lg:row-start-1 lg:row-span-3" id="dossier" aria-labelledby="dossier-title">
            <h2 id="dossier-title" className="text-lg font-bold">Ton dossier d&apos;entreprise</h2>
            <p className="fm-muted mt-1 text-sm">{demarrer.done} sur {demarrer.total} étapes de départ faites</p>
            <ul className="fm-cascade mt-3 divide-y fm-line">
              {dossier.map((l) => (
                <li key={l.id} className="flex min-h-12 items-center justify-between gap-3 py-2 text-[15px]">
                  <span className="font-semibold">{l.label}</span>
                  {l.done ? (
                    <span style={{ color: "var(--fm-ok)" }}>{l.value ?? "Fait"} <DrawnCheck /></span>
                  ) : (
                    <span className="flex items-center gap-2">
                      {l.value ? <span className="fm-muted text-sm">{l.value}</span> : null}
                      <Link href={stepPath(l.stepKey)} className="fm-link fm-muted inline-flex min-h-12 items-center rounded border border-dashed px-3 text-sm" style={{ borderColor: "var(--fm-line)" }}>
                        étape {l.stepNumber}
                      </Link>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="fm-muted mt-3 text-sm">Tes réponses sont gardées sur ton compte.</p>
          </aside>

          <section aria-labelledby="parcours-title" className="lg:col-start-1">
            <h2 id="parcours-title" className="mb-3 text-lg font-bold">Tes quatre parcours</h2>
            <ul className="fm-cascade grid gap-3 sm:grid-cols-2">
              {PATHS.map((p) => {
                const prog = pathProgress(p.id, done)
                const open = isPathUnlocked(p.id, done)
                const prev = PATHS[p.number - 2]
                return (
                  <li key={p.id} className="fm-card p-4" style={open ? undefined : { opacity: 0.85 }}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="fm-muted text-sm">Parcours {p.number}</p>
                      <PathArt id={p.id} />
                    </div>
                    <p className="text-lg font-bold">{p.title}</p>
                    {prog.total > 0 ? <p className="fm-muted mt-1 text-sm">{prog.done} sur {prog.total} étapes</p> : <p className="fm-muted mt-1 text-sm">{p.upcoming?.length ?? 0} étapes à venir</p>}
                    {!open && prev ? <p className="mt-2 text-sm font-semibold">S&apos;ouvre à la fin de « {prev.title} »</p> : null}
                  </li>
                )
              })}
            </ul>
            <Link href="/formation/parcours" className="fm-link mt-3 inline-flex min-h-12 items-center text-[15px] font-semibold underline">Voir tous les parcours</Link>
          </section>

          <nav aria-label="Ressources" className="lg:col-start-1">
            <ul className="grid gap-3 sm:grid-cols-2">
              {[
                { href: "/formation/parcours", title: parcours2 ? `Parcours ${parcours2.number} · ${parcours2.title}` : "Parcours", detail: parcours2 ? `${pathProgress(parcours2.id, done).done} sur ${pathProgress(parcours2.id, done).total} étapes` : "", color: "#5aa2ff" },
                { href: "/formation/outils", title: "Tes outils", detail: `${TOOLS.filter((t) => t.ready).length} outils prêts`, color: "#4ade80" },
                { href: "/formation/bibliotheque", title: "Bibliothèque", detail: `${libraryItems().length} conseils`, color: "#f5b942" },
              ].map((r) => (
                <li key={r.href}>
                  <Link href={r.href} className="fm-link fm-tile" style={{ borderLeftColor: r.color }}>
                    <span className="text-[16px] font-bold">{r.title}</span>
                    <span className="fm-muted text-sm">{r.detail}</span>
                  </Link>
                </li>
              ))}
              {COMING_SOON.map((title) => (
                <li key={title} className="fm-tile" style={{ borderLeftColor: "#9fb0ce" }}>
                  <span className="text-[16px] font-bold">{title}</span>
                  <span className="fm-muted text-sm">Bientôt</span>
                </li>
              ))}
            </ul>
          </nav>
      </div>
      {/* Téléphone : « Continuer » toujours au même endroit, en bas. */}
      {next ? (
        <div className="fm-sticky-cta mt-6 py-3 min-[900px]:hidden" style={{ background: "linear-gradient(transparent, var(--fm-bg) 30%)" }}>
          <Link href={stepPath(next.key)} className="fm-btn w-full">Continuer{num ? ` l'étape ${num.n}` : ""}</Link>
        </div>
      ) : null}
    </FormationShell>
  )
}

function Public({ ticket, linkFailed }: { ticket?: string; linkFailed: boolean }) {
  const ready = TOOLS.filter((t) => t.ready)
  return (
    <FormationShell active={null} signedIn={false}>
      <TicketNotice etat={ticket} />
      {linkFailed ? (
        <p role="alert" className="fm-card mb-4 p-4 text-[16px] font-semibold">
          Ce lien de connexion est expiré ou a déjà servi.{" "}
          <Link href="/formation/connexion" className="fm-link inline-flex min-h-12 items-center underline">Demander un nouveau lien</Link>
        </p>
      ) : null}
      <p className="fm-muted text-sm">Formation DetailFlow · gratuite</p>
      <h1 className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight lg:text-5xl">Lance et développe ton activité de detailing, étape par étape.</h1>
      <p className="fm-muted mt-3 max-w-2xl text-[17px] leading-relaxed">
        Deux parcours prêts (Démarrer et Lancer), deux autres bientôt, des calculateurs et des checklists, écrits pour les detailers. Gratuit, sans abonnement : tu crées ton accès avec ton prénom et ton e-mail.
      </p>
      <Link href="/formation/connexion" className="fm-btn mt-6 w-full sm:w-auto">Commencer gratuitement</Link>
      <p className="mt-2">
        <Link href="/formation/connexion" className="fm-link fm-muted inline-flex min-h-12 items-center text-[16px] underline">J&apos;ai déjà un compte DetailFlow</Link>
      </p>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="pub-parcours">
          <h2 id="pub-parcours" className="text-lg font-bold">Le parcours</h2>
          <ul className="mt-3 divide-y fm-line border-y fm-line">
            {STEPS.map((s, i) => (
              <li key={s.key}>
                <Link href={stepPath(s.key)} className="fm-link flex min-h-12 items-center gap-3 py-2 text-[16px]">
                  <span className="fm-muted w-6 text-sm">{i + 1}</span>
                  {s.title}
                </Link>
              </li>
            ))}
          </ul>
          {PATHS.filter((p) => stepsOfPath(p.id).length === 0).map((p) => (
            <p key={p.id} className="fm-muted mt-3 text-sm">Parcours {p.number} · {p.title} : bientôt</p>
          ))}
        </section>
        <section aria-labelledby="pub-outils">
          <h2 id="pub-outils" className="text-lg font-bold">Tes outils</h2>
          <ul className="mt-3 divide-y fm-line border-y fm-line">
            {TOOLS.map((t) => (
              <li key={t.id} className="flex min-h-12 items-center justify-between gap-3 py-2 text-[16px]">
                <span>{t.title}</span>
                <span className="fm-muted text-sm">{t.ready ? "Prêt" : "Bientôt"}</span>
              </li>
            ))}
          </ul>
          <p className="fm-muted mt-3 text-sm">{ready.length} outils prêts à l&apos;ouverture.</p>
        </section>
      </div>

      <section aria-labelledby="pub-documents" className="mt-10">
        <h2 id="pub-documents" className="text-lg font-bold">Documents à imprimer</h2>
        <p className="fm-muted mt-1 text-[16px]">Version vierge, sans compte. Inscris-toi pour les avoir à ton nom.</p>
        <KitList signedIn={false} />
      </section>
    </FormationShell>
  )
}
