"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Concours de Noël 2026 : effets de la page /concours (14/12, Clément : « neige, autres animations, codage en binaire »).
 * Tout s'arrête si la personne a demandé moins d'animations, et les canvas ne dessinent que lorsqu'ils sont visibles.
 */

function animationsReduites() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

type Flocon = { x: number; y: number; r: number; v: number; o: number; bin: boolean; ch: string; a: number; t: number }

/** Neige qui tombe, mêlée de 0 et de 1 bleus plus lents. */
export function ConcoursNeige({ densite = 1, className = "" }: { densite?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const c = cv.getContext("2d")
    if (!c) return
    const reduit = animationsReduites()
    let W = 0
    let H = 0
    let P: Flocon[] = []
    let visible = true
    let raf = 0
    const nouveau = (partout: boolean): Flocon => {
      const bin = Math.random() < 0.18
      return {
        x: Math.random() * W,
        y: partout ? Math.random() * H : -10,
        r: bin ? 0 : 0.8 + Math.random() * 2.2,
        v: bin ? 0.25 + Math.random() * 0.35 : 0.4 + Math.random() * 0.9,
        o: Math.random() * Math.PI * 2,
        bin,
        ch: Math.random() < 0.5 ? "0" : "1",
        a: bin ? 0.35 + Math.random() * 0.4 : 0.35 + Math.random() * 0.6,
        t: 0,
      }
    }
    const taille = () => {
      const r = cv.getBoundingClientRect()
      const k = window.devicePixelRatio || 1
      W = r.width
      H = r.height
      cv.width = W * k
      cv.height = H * k
      c.setTransform(k, 0, 0, k, 0, 0)
      P = Array.from({ length: Math.round(((W * H) / 9000) * densite) }, () => nouveau(true))
    }
    const dessiner = () => {
      c.clearRect(0, 0, W, H)
      for (const p of P) {
        if (!reduit) {
          p.y += p.v
          p.o += 0.012
          p.x += Math.sin(p.o) * 0.35
          p.t++
        }
        if (p.bin) {
          if (p.t % 40 === 0 && Math.random() < 0.3) p.ch = p.ch === "0" ? "1" : "0"
          c.font = "14px ui-monospace, monospace"
          c.fillStyle = `rgba(98,170,255,${p.a})`
          c.shadowColor = "rgba(61,155,255,.8)"
          c.shadowBlur = 8
          c.fillText(p.ch, p.x, p.y)
          c.shadowBlur = 0
        } else {
          c.beginPath()
          c.arc(p.x, p.y, p.r, 0, 7)
          c.fillStyle = `rgba(255,255,255,${p.a})`
          c.fill()
        }
        if (p.y > H + 10) Object.assign(p, nouveau(false))
      }
    }
    const boucle = () => {
      if (visible) dessiner()
      raf = requestAnimationFrame(boucle)
    }
    taille()
    const io = new IntersectionObserver((e) => (visible = e[0]?.isIntersecting ?? false))
    io.observe(cv)
    window.addEventListener("resize", taille)
    if (reduit) dessiner()
    else raf = requestAnimationFrame(boucle)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener("resize", taille)
    }
  }, [densite])
  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none absolute inset-0 h-full w-full ${className}`} />
}

type Point = { a: number; r: number; ch: string; f: number }

/** Grand flocon de neige dessiné en code binaire, qui se construit puis tourne lentement. */
export function ConcoursFlocon({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const c = cv.getContext("2d")
    if (!c) return
    const reduit = animationsReduites()
    let S = 0
    let pts: Point[] = []
    let raf = 0
    let visible = true
    const prep = () => {
      const k = window.devicePixelRatio || 1
      S = cv.getBoundingClientRect().width
      cv.width = cv.height = S * k
      c.setTransform(k, 0, 0, k, 0, 0)
      pts = []
      const R = S * 0.46
      const pas = S * 0.028
      const bit = () => (Math.random() < 0.5 ? "0" : "1")
      for (let b = 0; b < 6; b++) {
        const a = (b * Math.PI) / 3
        for (let r = pas * 1.5; r < R; r += pas) pts.push({ a, r, ch: bit(), f: Math.random() * 99 })
        for (const [r0, L] of [
          [R * 0.35, R * 0.22],
          [R * 0.58, R * 0.2],
          [R * 0.8, R * 0.12],
        ])
          for (const s of [-1, 1])
            for (let l = pas; l < L; l += pas) {
              const x = Math.cos(a) * r0 + Math.cos(a + (s * Math.PI) / 3) * l
              const y = Math.sin(a) * r0 + Math.sin(a + (s * Math.PI) / 3) * l
              pts.push({ a: Math.atan2(y, x), r: Math.hypot(x, y), ch: bit(), f: Math.random() * 99 })
            }
      }
    }
    const t0 = performance.now()
    const dessiner = (t: number) => {
      const e = (t - t0) / 1000
      const rot = reduit ? 0 : e * 0.05
      const part = reduit ? 1 : Math.min(1, e / 2.4)
      c.clearRect(0, 0, S, S)
      c.font = `${Math.round(S * 0.026)}px ui-monospace, monospace`
      c.textAlign = "center"
      c.textBaseline = "middle"
      c.shadowColor = "rgba(61,155,255,.9)"
      c.shadowBlur = 10
      pts.forEach((p, i) => {
        if (i / pts.length > part) return
        if (!reduit && Math.random() < 0.004) p.ch = p.ch === "0" ? "1" : "0"
        const al = 0.35 + 0.5 * (1 - p.r / (S * 0.46)) + 0.15 * Math.sin(e * 2 + p.f)
        c.fillStyle = `rgba(120,185,255,${al})`
        c.fillText(p.ch, S / 2 + Math.cos(p.a + rot) * p.r, S / 2 + Math.sin(p.a + rot) * p.r)
      })
      c.shadowBlur = 0
    }
    const boucle = (t: number) => {
      if (visible) dessiner(t)
      raf = requestAnimationFrame(boucle)
    }
    prep()
    const io = new IntersectionObserver((e) => (visible = e[0]?.isIntersecting ?? false))
    io.observe(cv)
    window.addEventListener("resize", prep)
    if (reduit) dessiner(t0)
    else raf = requestAnimationFrame(boucle)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener("resize", prep)
    }
  }, [])
  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none aspect-square ${className}`} />
}

/** « 2027 » qui s'affiche en binaire puis se transforme en vrai chiffre. */
export function ConcoursAnnee({ annee = "2027" }: { annee?: string }) {
  const [texte, setTexte] = useState(annee)
  useEffect(() => {
    if (animationsReduites()) return
    let k = 0
    const it = setInterval(() => {
      k++
      setTexte(
        [...annee].map((ch, i) => (k > 8 + i * 5 ? ch : Math.random() < 0.5 ? "0" : "1")).join(""),
      )
      if (k > 8 + annee.length * 5) clearInterval(it)
    }, 55)
    return () => clearInterval(it)
  }, [annee])
  return (
    <span className="inline-block tabular-nums text-primary [text-shadow:0_0_28px_rgb(61_155_255/0.55)]" aria-label={annee}>
      {texte}
    </span>
  )
}

/** Barre « Participer sur Instagram » fixée en bas du téléphone, dès que les boutons du haut ne sont plus visibles. */
export function ConcoursBarre({ cible, href }: { cible: string; href: string }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = document.getElementById(cible)
    if (!el) return
    const io = new IntersectionObserver((e) => setVisible(!(e[0]?.isIntersecting ?? true)))
    io.observe(el)
    return () => io.disconnect()
  }, [cible])
  return (
    <div
      className={`fixed inset-x-3 bottom-3 z-40 transition-transform duration-300 md:hidden ${visible ? "translate-y-0" : "translate-y-[140%]"}`}
    >
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={visible ? 0 : -1}
        className="flex h-[52px] items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground shadow-[0_10px_30px_rgb(61_155_255/0.35)]"
      >
        Participer sur Instagram
      </a>
    </div>
  )
}
