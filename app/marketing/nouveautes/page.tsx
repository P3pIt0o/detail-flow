import type { Metadata } from "next"
import Link from "next/link"
import { Container, Eyebrow } from "@/components/marketing/v4/primitives"
import { formatNewsDate, listNews } from "@/lib/newsletter/news"

/** L109 — Page publique des nouveautés DetailFlow (liste datée, la plus récente en haut). */

export const metadata: Metadata = {
  title: "Nouveautés",
  description: "Ce qui est nouveau sur DetailFlow, le logiciel de réservation et de gestion pour le detailing automobile.",
  alternates: { canonical: "/nouveautes" },
}

export default function NouveautesPage() {
  const news = listNews()
  return (
    // `df-mkt` posé ici aussi : en maintenance, le layout marketing ne l'applique plus.
    <div className="df-mkt min-h-screen bg-background font-sans text-foreground antialiased">
      <Container className="max-w-3xl py-12 sm:py-16">
        <Eyebrow>Nouveautés</Eyebrow>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Ce qui est nouveau sur DetailFlow
        </h1>
        <ul className="mt-8 flex flex-col gap-4">
          {news.map((item) => (
            <li key={item.id} className="rounded-2xl border border-border bg-card p-5">
              <p className="font-mono text-xs text-muted-foreground">
                <time dateTime={item.date}>{formatNewsDate(item.date)}</time>
              </p>
              <h2 className="mt-1 text-base font-semibold text-foreground">{item.title}</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{item.body}</p>
              {item.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.image} alt="" loading="lazy" className="mt-3 w-full rounded-xl border border-border" />
              ) : null}
            </li>
          ))}
        </ul>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/demarrer"
            className="inline-flex min-h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
          >
            Créer mon compte
          </Link>
          <Link href="/admin/login" className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-sm">
            Me connecter
          </Link>
        </div>
      </Container>
    </div>
  )
}
