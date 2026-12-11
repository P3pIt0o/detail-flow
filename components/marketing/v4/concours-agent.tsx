'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Concours de Noël (L999) : animation « Comment naît votre agent », même direction artistique que l'animation
 * de référence, sans dépendance externe (section collante en CSS + progression lue au défilement).
 * un fil vertical à gauche se remplit au défilement ; arrivés à hauteur du robot, les chiffres quittent le fil un par un
 * et filent à l'horizontale (sous les textes) construire le robot,
 * puis son contour se dessine d'un trait continu pendant que les chiffres s'effacent.
 */

const STEPS = [
  { title: 'On apprend à vous connaître', desc: "Un échange sur votre métier, vos clients et ce que vous voulez lui confier. Vous décidez de ce qu'il peut voir." },
  { title: 'Il apprend votre façon de travailler', desc: 'Vos prestations, vos prix, votre ton. Il parle comme vous.' },
  { title: 'Nous construisons votre écosystème', desc: 'Agenda, messagerie, réseaux, documents : reliés à votre agent, avec les seuls accès que vous lui donnez.' },
  { title: 'Votre agent est prêt', desc: 'Vous lui parlez comme à un collaborateur, dans une simple discussion.' },
]
const TOOLS = ['Agenda', 'Messagerie', 'Réseaux', 'Documents']

// Boîte de dessin du robot (mêmes coordonnées pour le placement des chiffres et le tracé SVG)
const BW = 440
const BH = 470

type Shape = { kind: 'rr'; x: number; y: number; w: number; h: number; r: number } | { kind: 'c'; x: number; y: number; r: number }
const S: Record<string, Shape> = {
  head: { kind: 'rr', x: 62, y: 28, w: 316, h: 226, r: 104 },
  visor: { kind: 'rr', x: 104, y: 84, w: 232, h: 124, r: 60 },
  earL: { kind: 'c', x: 56, y: 142, r: 34 },
  earR: { kind: 'c', x: 384, y: 142, r: 34 },
  neck: { kind: 'rr', x: 186, y: 254, w: 68, h: 26, r: 10 },
  body: { kind: 'rr', x: 92, y: 280, w: 256, h: 178, r: 74 },
  eyeL: { kind: 'rr', x: 150, y: 118, w: 54, h: 58, r: 27 },
  eyeR: { kind: 'rr', x: 236, y: 118, w: 54, h: 58, r: 27 },
  chest: { kind: 'rr', x: 196, y: 336, w: 48, h: 18, r: 9 },
}
const path2d = (s: Shape) => {
  const p = new Path2D()
  if (s.kind === 'rr') p.roundRect(s.x, s.y, s.w, s.h, s.r)
  else p.arc(s.x, s.y, s.r, 0, Math.PI * 2)
  return p
}

type Particle = { x: number; y: number; glow: boolean; k: number; oy: number; d: string }
type Bit = { off: number; sp: number; lane: number; r: number; d: string }

function robotTargets(): { bx: number; by: number; glow: boolean }[] {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return []
  const P = Object.fromEntries(Object.entries(S).map(([k, v]) => [k, path2d(v)]))
  const inP = (k: string, x: number, y: number) => ctx.isPointInPath(P[k], x, y)
  const out: { bx: number; by: number; glow: boolean }[] = []
  for (let y = 0; y < BH; y += 6)
    for (let x = 0; x < BW; x += 6) {
      const glow = inP('eyeL', x, y) || inP('eyeR', x, y)
      const shell =
        (inP('head', x, y) && !inP('visor', x, y)) ||
        inP('earL', x, y) ||
        inP('earR', x, y) ||
        inP('neck', x, y) ||
        inP('body', x, y)
      if (glow || shell) out.push({ bx: x, by: y, glow })
    }
  // du bas vers le haut, les yeux et le voyant en dernier
  return out.sort((a, b) => Number(a.glow) - Number(b.glow) || b.by - a.by || a.bx - b.bx)
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (x: number) => 1 - Math.pow(1 - x, 3)
const toolAngle = (i: number) => -Math.PI / 2 + i * (Math.PI / 2) + Math.PI / 4
// position d'une étiquette d'outil, gardée entière dans l'écran (téléphone compris)
const toolXY = (i: number, cx: number, cy: number, s: number, w: number) => {
  if (w && w < 640) {
    // téléphone : les quatre étiquettes en deux rangées sous le robot, sans le chevaucher ni sortir de l'écran
    return { x: w * (i % 2 ? 0.7 : 0.3) + 6, y: cy + (BH / 2) * s + (i < 2 ? 28 : 66) }
  }
  const r = 300 * s + (w < 1024 ? 24 : 80)
  const x = cx + Math.cos(toolAngle(i)) * r * 1.18
  return { x: w ? clamp(x, 64, w - 64) : x, y: cy + Math.sin(toolAngle(i)) * r * 0.92 }
}

export function ConcoursAgent() {
  const sectionRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const progress = useRef(0)
  const [step, setStep] = useState(0)
  const [ready, setReady] = useState(false)
  const [reduced, setReduced] = useState(false)
  const [geo, setGeo] = useState({ cx: 0, cy: 0, s: 1, w: 0, h: 0 })

  useEffect(() => {
    setReduced(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  }, [])

  // Épinglage + timeline liée au défilement
  useEffect(() => {
    if (reduced) {
      setStep(3)
      setReady(true)
      return
    }
    const section = sectionRef.current
    if (!section) return
    const outline = Array.from(section.querySelectorAll<SVGGeometryElement>('[data-outline]'))
    const visor = section.querySelector<SVGElement>('[data-visor]')
    const glow = section.querySelector<SVGElement>('[data-glow]')
    const io2 = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2)
    const TOTAL = 1.07
    let cible = 0
    let courant = 0
    let raf = 0
    let lastStep = -1
    let lastReady = false
    const lire = () => {
      const r = section.getBoundingClientRect()
      const course = section.offsetHeight - window.innerHeight
      cible = course > 0 ? clamp(-r.top / course) : 0
    }
    const appliquer = () => {
      courant += (cible - courant) * 0.14
      if (Math.abs(cible - courant) < 0.0005) courant = cible
      const p = courant
      progress.current = p
      const t = p * TOTAL
      if (visor) visor.style.opacity = String(clamp((t - 0.4) / 0.12))
      if (glow) glow.style.opacity = String(clamp((t - 0.88) / 0.06))
      outline.forEach((el, i) => {
        el.style.strokeDashoffset = String(1 - io2(clamp((t - 0.62 - i * 0.012) / 0.26)))
      })
      const st = p < 0.25 ? 0 : p < 0.48 ? 1 : p < 0.72 ? 2 : 3
      if (st !== lastStep) { lastStep = st; setStep(st) }
      const rd = p > 0.9
      if (rd !== lastReady) { lastReady = rd; setReady(rd) }
      raf = requestAnimationFrame(appliquer)
    }
    outline.forEach((el) => { el.style.strokeDasharray = '1'; el.style.strokeDashoffset = '1' })
    lire()
    window.addEventListener('scroll', lire, { passive: true })
    window.addEventListener('resize', lire)
    raf = requestAnimationFrame(appliquer)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', lire)
      window.removeEventListener('resize', lire)
    }
  }, [reduced])

  // Canvas : fil, flux de chiffres, chiffres de l'agent, liens vers les outils
  useEffect(() => {
    const canvas = canvasRef.current
    const c = canvas?.getContext('2d')
    if (!canvas || !c) return
    let W = 0
    let H = 0
    let cx = 0
    let cy = 0
    let s = 1
    let particles: Particle[] = []
    let stream: Bit[] = []
    let raf = 0
    let running = false
    const FS = 9
    const targets = robotTargets()

    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      W = canvas.clientWidth
      H = canvas.clientHeight
      canvas.width = W * dpr
      canvas.height = H * dpr
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      const mobile = W < 1024
      s = mobile ? Math.min((W - 60) / 560, (H * 0.36) / BH) : Math.min(H / 960, 0.95)
      cx = mobile ? W / 2 + 10 : W * 0.68
      cy = mobile ? H * 0.6 : H * 0.5
      particles = targets.map((t, i) => ({
        x: cx + (t.bx - BW / 2) * s,
        y: cy + (t.by - BH / 2) * s,
        glow: t.glow,
        k: i / targets.length,
        oy: (Math.random() - 0.5) * 30,
        d: Math.random() < 0.5 ? '0' : '1',
      }))
      stream = Array.from({ length: mobile ? 160 : 320 }, () => ({
        off: Math.random() * H * 1.5,
        sp: 0.7 + Math.random(),
        lane: (Math.random() - 0.5) * (mobile ? 10 : 18),
        r: Math.random(),
        d: '0',
      }))
      setGeo({ cx, cy, s, w: W, h: H })
    }
    // fil vertical à gauche (téléphone) ou entre le texte et le robot (ordinateur), légèrement ondulant
    const lineX = (y: number, t: number) => (W < 1024 ? 12 : W * 0.43) + Math.sin(y * 0.011 + t * 0.0016) * (W < 1024 ? 3 : 8)

    const draw = (t: number) => {
      const P = reduced ? 1 : progress.current
      c.clearRect(0, 0, W, H)
      const build = clamp((P - 0.16) / 0.56)
      const line = clamp((P - 0.62) / 0.26)

      const halo = c.createRadialGradient(cx, cy, 0, cx, cy, 420 * s + 120)
      halo.addColorStop(0, `rgba(75,151,243,${0.04 + P * 0.16})`)
      halo.addColorStop(1, 'rgba(75,151,243,0)')
      c.fillStyle = halo
      c.fillRect(0, 0, W, H)

      // le fil : il n'apparaît qu'au défilement et descend jusqu'en bas ; sa tête lumineuse suit le doigt
      const head = H * 0.96 * ease(clamp(P / 0.3))
      if (head > 1) {
        c.beginPath()
        for (let y = 0; y <= head; y += 8) {
          const x = lineX(y, t)
          if (y === 0) c.moveTo(x, y)
          else c.lineTo(x, y)
        }
        const grad = c.createLinearGradient(0, 0, 0, head)
        grad.addColorStop(0, 'rgba(75,151,243,0)')
        grad.addColorStop(1, 'rgba(120,190,255,0.95)')
        c.strokeStyle = grad
        c.lineWidth = 2
        c.shadowColor = '#4b97f3'
        c.shadowBlur = 12
        c.stroke()
        c.shadowBlur = 0
        const hx = lineX(head, t)
        const sg = c.createRadialGradient(hx, head, 0, hx, head, 40)
        sg.addColorStop(0, 'rgba(120,180,255,.45)')
        sg.addColorStop(1, 'rgba(120,180,255,0)')
        c.fillStyle = sg
        c.fillRect(hx - 40, head - 40, 80, 80)
        c.fillStyle = '#d6ecff'
        c.beginPath()
        c.arc(hx, head, 3.5, 0, 7)
        c.fill()
      }

      // des chiffres descendent le long du fil, au-dessus de la tête seulement
      c.font = `700 ${FS}px ui-monospace, SFMono-Regular, Menlo, monospace`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      for (const q of stream) {
        const y = ((q.off + t * (0.12 + P * 0.25) * q.sp) % (H + 60)) - 30
        if (y > head) continue
        if (Math.random() < 0.3) q.d = Math.random() < 0.5 ? '0' : '1'
        const vif = 0.3 + 0.7 * clamp(1 - (head - y) / (H * 0.6))
        c.fillStyle = `rgba(75,151,243,${(0.15 + 0.4 * q.r) * vif * (1 - line * 0.5)})`
        c.fillText(q.d, lineX(y, t) + q.lane, y)
      }

      // point de départ : le fil, à hauteur du robot (sous les textes)
      const dy = cy
      const dx = lineX(dy, t)

      // liens vers les outils (étape 3)
      const eco = ease(clamp((P - 0.48) / 0.22))
      if (eco > 0) {
        TOOLS.forEach((_, i) => {
          const { x: nx, y: ny } = toolXY(i, cx, cy, s, W)
          const local = clamp(eco * 1.4 - i * 0.12)
          if (local <= 0) return
          const reach = 1 - (235 * s) / Math.hypot(cx - nx, cy - ny)
          c.setLineDash([2, 5])
          c.strokeStyle = `rgba(75,151,243,${0.7 * local})`
          c.lineWidth = 1.4
          c.beginPath()
          c.moveTo(nx, ny)
          c.lineTo(nx + (cx - nx) * local * reach, ny + (cy - ny) * local * reach)
          c.stroke()
          c.setLineDash([])
        })
      }

      // les chiffres de l'agent s'allument à leur place, du bas vers le haut
      for (const p of particles) {
        const local = clamp((build - p.k * 0.95) / 0.05)
        if (local <= 0) continue
        if (local < 1 && Math.random() < 0.3) p.d = Math.random() < 0.5 ? '0' : '1'
        let a = local >= 1 ? (p.glow ? 0.95 : 0.62) : 0.2 + local * 0.5
        a *= 1 - line * (p.glow ? 0.4 : 0.72)
        c.fillStyle = p.glow && local >= 1 ? `rgba(130,235,255,${a})` : `rgba(110,175,255,${a})`
        c.fillText(p.d, p.x, p.y)
      }

      // messagers : des chiffres isolés, bien espacés, quittent le fil un par un et filent vers la zone en construction
      if (build > 0 && build < 1 && particles.length) {
        const N = 9
        c.font = `800 ${FS + 5}px ui-monospace, SFMono-Regular, Menlo, monospace`
        for (let i = 0; i < N; i++) {
          const cycle = t / 1100 + i / N
          const f = cycle % 1
          const n = Math.floor(cycle)
          const cible = particles[Math.min(particles.length - 1, Math.floor(build * particles.length) + ((n * 97 + i * 31) % 120))]
          const depY = dy + (((n * 53 + i * 17) % 9) - 4) * 9
          const depX = lineX(depY, t)
          const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2
          const x = depX + (cible.x - depX) * e
          const y = depY + (cible.y - depY) * e * e
          const a = Math.sin(Math.PI * Math.min(1, f * 1.15))
          c.shadowColor = '#78bfff'
          c.shadowBlur = 10
          c.fillStyle = `rgba(180,220,255,${0.9 * a})`
          c.fillText((n + i) % 2 ? '1' : '0', x, y)
          c.shadowBlur = 0
        }
        c.font = `700 ${FS}px ui-monospace, SFMono-Regular, Menlo, monospace`
      }
      if (running) raf = requestAnimationFrame(draw)
    }

    layout()
    window.addEventListener('resize', layout)
    if (reduced) {
      draw(0)
      return () => {
        window.removeEventListener('resize', layout)
      }
    }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !running) {
        running = true
        raf = requestAnimationFrame(draw)
      } else if (!e.isIntersecting) {
        running = false
        cancelAnimationFrame(raf)
      }
    })
    if (sectionRef.current) io.observe(sectionRef.current)
    return () => {
      running = false
      cancelAnimationFrame(raf)
      io.disconnect()
      window.removeEventListener('resize', layout)
    }
  }, [reduced])

  const outlineProps = {
    'data-outline': '',
    pathLength: 1,
    strokeDasharray: reduced ? undefined : 1,
    strokeDashoffset: reduced ? undefined : 1,
    fill: 'none',
    stroke: 'rgb(150 200 255)',
    strokeWidth: 2.6,
    strokeLinecap: 'round' as const,
  }
  const toolPos = (i: number) => {
    const { x, y } = toolXY(i, geo.cx, geo.cy, geo.s, geo.w)
    return { left: x, top: y }
  }

  return (
    <section ref={sectionRef} aria-labelledby="agent-build-title" className="relative" style={{ height: reduced ? undefined : '440svh' }}>
      <div ref={stageRef} className="sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvasRef} aria-hidden className="absolute inset-0 size-full" />

        {/* tracé continu du robot, visière et lumières */}
        <svg
          aria-hidden
          viewBox={`0 0 ${BW} ${BH}`}
          className="pointer-events-none absolute"
          style={{
            visibility: geo.w > 0 ? 'visible' : 'hidden',
            left: geo.cx - (BW / 2) * geo.s,
            top: geo.cy - (BH / 2) * geo.s,
            width: BW * geo.s,
            height: BH * geo.s,
            filter: 'drop-shadow(0 0 8px rgb(90 168 255 / 0.7))',
          }}
        >
          <rect data-visor="" style={{ opacity: reduced ? 1 : 0 }} x="104" y="84" width="232" height="124" rx="60" fill="rgb(8 12 20 / 0.88)" />
          <g data-glow="" fill="rgb(120 230 255)" style={{ opacity: reduced ? 1 : 0, filter: 'drop-shadow(0 0 12px rgb(111 227 255))' }}>
            <rect x="150" y="118" width="54" height="58" rx="27" />
            <rect x="236" y="118" width="54" height="58" rx="27" />
          </g>
          <rect {...outlineProps} x="92" y="280" width="256" height="178" rx="74" strokeWidth={3.2} />
          <rect {...outlineProps} x="186" y="254" width="68" height="26" rx="10" />
          <rect {...outlineProps} x="62" y="28" width="316" height="226" rx="104" strokeWidth={3.2} />
          <circle {...outlineProps} cx="56" cy="142" r="34" />
          <circle {...outlineProps} cx="384" cy="142" r="34" />
          <circle {...outlineProps} cx="56" cy="142" r="16" />
          <circle {...outlineProps} cx="384" cy="142" r="16" />
          <rect {...outlineProps} x="104" y="84" width="232" height="124" rx="60" />
          <rect {...outlineProps} x="150" y="118" width="54" height="58" rx="27" stroke="rgb(130 235 255)" />
          <rect {...outlineProps} x="236" y="118" width="54" height="58" rx="27" stroke="rgb(130 235 255)" />
        </svg>

        {/* les outils de l'écosystème */}
        {TOOLS.map((t, i) => (
          <span
            key={t}
            className={cn(
              'absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-[rgb(75_151_243/0.45)] bg-[rgb(10_20_38/0.75)] px-3 py-1.5 text-[12px] font-semibold text-blue-50 shadow-[0_0_24px_rgb(75_151_243/0.28)] backdrop-blur-md transition-[opacity,scale] duration-500 lg:px-3.5 lg:text-[13px]',
              step >= 2 || ready ? 'scale-100 opacity-100' : 'scale-75 opacity-0',
            )}
            style={{ ...toolPos(i), transitionDelay: step >= 2 ? `${i * 120}ms` : '0ms' }}
          >
            <span aria-hidden className={cn('size-1.5 rounded-full bg-emerald-400', ready && 'agent-dot')} />
            {t}
          </span>
        ))}

        {/* textes */}
        <div className="relative mx-auto h-full max-w-6xl px-5 pt-[max(9svh,112px)] lg:pt-[max(14svh,128px)]">
          <div className="max-w-md">
            <p className="text-[13px] font-bold text-primary">{ready ? 'Il travaille, vous gardez les commandes' : 'Un agent IA qui travaille à votre place'}</p>
            <h2 id="agent-build-title" className="mt-2 text-balance text-3xl font-extrabold leading-[1.05] tracking-tight md:text-5xl">
              Comment naît votre agent
            </h2>
            <ol className={cn('mt-6 transition-opacity duration-500 lg:mt-8', ready && 'max-lg:opacity-0')}>
              {STEPS.map((st, i) => {
                const state = i < step || (ready && i < 3) ? 'done' : i === step ? 'now' : 'todo'
                return (
                  <li
                    key={st.title}
                    className={cn(
                      'grid grid-cols-[26px_1fr] gap-3 py-2.5 pl-5 lg:border-l-2 lg:pl-3.5 transition-[opacity,border-color] duration-500',
                      state === 'todo' ? 'border-border opacity-40' : 'border-primary',
                      state === 'done' && 'opacity-75',
                      state !== 'now' && 'max-lg:hidden',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-6 items-center justify-center rounded-full text-xs font-extrabold',
                        state === 'done' && 'bg-primary text-primary-foreground',
                        state === 'now' && 'bg-primary/20 text-primary ring-1 ring-primary',
                        state === 'todo' && 'bg-secondary text-muted-foreground',
                      )}
                    >
                      {i + 1}
                    </span>
                    <div>
                      <h3 className="font-bold md:text-lg">{st.title}</h3>
                      {state === 'now' && <p className="mt-1 text-sm leading-relaxed text-muted-foreground md:text-[15px]">{st.desc}</p>}
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>

        {/* l'agent parle */}
        <div
          className={cn(
            'absolute max-w-[260px] rounded-2xl rounded-bl-md border border-border bg-white/[0.08] px-3.5 py-3 text-[14.5px] leading-snug backdrop-blur-md transition-all duration-500',
            ready ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
          )}
          style={geo.w < 1024 ? { left: 20, top: geo.h * 0.3 } : { left: geo.cx + 170 * geo.s, top: geo.cy - 330 * geo.s }}
          aria-hidden={!ready}
        >
          <span className="mb-1 block text-xs font-bold text-emerald-400">Votre agent · en ligne</span>
          Bonjour. Je m&apos;occupe des tâches répétitives, vous gardez la main. Par quoi on commence ?
        </div>

        {/* invitation à faire défiler, visible tant que la construction n'a pas commencé */}
        <div
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-[7svh] flex flex-col items-center gap-2 text-sm font-semibold text-blue-100/80 transition-opacity duration-500',
            step === 0 && !ready && !reduced ? 'opacity-100' : 'opacity-0',
          )}
        >
          Faites défiler : votre agent prend vie
          <span className="scroll-hint block h-9 w-[2px] rounded-full bg-gradient-to-b from-primary to-transparent" />
        </div>
      </div>
    </section>
  )
}
