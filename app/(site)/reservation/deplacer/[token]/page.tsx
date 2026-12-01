import { notFound } from "next/navigation"
import { resolveRequestTenant } from "@/lib/tenant"
import { formatDateLong } from "@/lib/format"
import { loadReschedule } from "@/lib/booking/reschedule"
import { chooseSlotAction } from "./actions"

export const dynamic = "force-dynamic"
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const }

function Message({ title, text }: { title: string; text: string }) {
  return (
    <section className="min-h-[70vh] bg-background pb-16 pt-24 md:pt-28">
      <div className="mx-auto max-w-lg px-4 text-center">
        <h1 className="text-balance font-serif text-2xl font-bold text-foreground">{title}</h1>
        <p className="mt-2 text-pretty text-muted-foreground">{text}</p>
      </div>
    </section>
  )
}

/** L137 — « Choisir un nouveau créneau » (alerte météo). L'affichage n'écrit jamais rien. */
export default async function ReschedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ fait?: string; refus?: string }>
}) {
  const { token } = await params
  const { fait, refus } = await searchParams
  const tenant = await resolveRequestTenant()
  if (!tenant) notFound()
  const view = await loadReschedule(tenant.id, token, new Date()).catch(() => null)

  if (!view) {
    return fait ? (
      <Message title="Votre rendez-vous est déplacé" text={`Un e-mail de confirmation vous est envoyé. ${tenant.name} est prévenu.`} />
    ) : (
      <Message title="Ce lien n'est plus valable" text={`Il a peut-être déjà été utilisé. Contactez directement ${tenant.name}.`} />
    )
  }

  return (
    <section className="min-h-[70vh] bg-background pb-16 pt-24 md:pt-28">
      <div className="mx-auto max-w-lg px-4">
        <h1 className="text-balance font-serif text-2xl font-bold text-foreground">
          {view.weather === "frost" ? "Du gel est annoncé pour votre rendez-vous" : "De la pluie est annoncée pour votre rendez-vous"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {tenant.name} vous propose de le déplacer. Rendez-vous actuel : {formatDateLong(view.oldDate)} à {view.oldTime}.
        </p>
        {refus ? (
          <p role="alert" className="mt-4 font-semibold text-destructive">
            Ce créneau n&apos;est plus disponible. Choisissez-en un autre.
          </p>
        ) : null}
        <form action={chooseSlotAction.bind(null, token)} className="mt-6 rounded-xl border border-border bg-card p-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold text-card-foreground">Choisissez un nouveau créneau</legend>
            {view.slots.map((s, i) => (
              <label key={`${s.date}${s.time}`} className="flex min-h-12 items-center gap-3 rounded-lg border border-border px-3 text-card-foreground">
                <input type="radio" name="creneau" value={i} required />
                <span>
                  {formatDateLong(s.date)} à {s.time}
                </span>
              </label>
            ))}
          </fieldset>
          <button type="submit" className="mt-4 min-h-12 w-full rounded-lg bg-primary px-5 font-semibold text-primary-foreground">
            Déplacer mon rendez-vous
          </button>
          <p className="mt-3 text-sm text-muted-foreground">Le prix ne change pas.</p>
        </form>
      </div>
    </section>
  )
}
