/**
 * L178 — Mise en page unique des kits (A4, fond clair) avec @react-pdf/renderer. Runtime Node uniquement.
 */
import path from "node:path"
import { Fragment } from "react"
import { Document, Font, Image, Link, Page, StyleSheet, Text, View, renderToBuffer, type TextProps } from "@react-pdf/renderer"
import QRCode from "qrcode"
import { FOR_YOU, LEGAL_NOTE, renderText, type Block, type Kit, type KitProfile } from "./content"

export type { KitProfile }

const BLUE = "#1f6bff"
const INK = "#0b1220"
const MUTED = "#4b5563"
const LINE = "#d5dce6"
const FAMILY = "DetailFlowLato"

let registered = false
function registerFonts() {
  if (registered) return
  const assets = path.resolve(process.cwd(), "public/facturx-assets")
  Font.register({
    family: FAMILY,
    fonts: [
      { src: path.join(assets, "Lato-Regular.ttf"), fontWeight: 400 },
      { src: path.join(assets, "Lato-Bold.ttf"), fontWeight: 700 },
    ],
  })
  registered = true
}

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingHorizontal: 40, paddingBottom: 56, fontFamily: FAMILY, fontSize: 10.5, lineHeight: 1.45, color: INK, backgroundColor: "#ffffff" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 2, borderBottomColor: BLUE, paddingBottom: 8, marginBottom: 16 },
  logo: { width: 110, height: 40, objectFit: "contain", objectPositionX: 0 },
  company: { fontSize: 12, fontWeight: 700 },
  brand: { fontSize: 8, color: MUTED },
  title: { fontSize: 20, fontWeight: 700, lineHeight: 1.2, marginBottom: 4 },
  summary: { color: MUTED, marginBottom: 6 },
  h2: { fontSize: 13, fontWeight: 700, color: BLUE, marginTop: 12, marginBottom: 5 },
  p: { marginBottom: 5 },
  item: { flexDirection: "row", marginBottom: 3 },
  bullet: { width: 18 },
  box: { width: 10, height: 10, borderWidth: 1, borderColor: INK, marginRight: 8, marginTop: 2 },
  flex: { flex: 1 },
  url: { fontSize: 9, color: BLUE },
  code: { backgroundColor: "#f6f8fc", borderRadius: 4, padding: 10, marginBottom: 6 },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: LINE, marginBottom: 8 },
  row: { flexDirection: "row" },
  cell: { flex: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: LINE, padding: 4, minHeight: 22 },
  head: { fontWeight: 700, backgroundColor: "#f6f8fc" },
  card: { width: 240, alignSelf: "center", alignItems: "center", borderWidth: 1, borderColor: INK, borderRadius: 8, padding: 14, marginVertical: 8 },
  qr: { width: 120, height: 120, marginVertical: 8 },
  qrEmpty: { width: 120, height: 120, marginVertical: 8, borderWidth: 1, borderColor: LINE, justifyContent: "center", alignItems: "center", padding: 8 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: MUTED },
})

/** Aucune césure : les règles par défaut sont anglaises, et un tiret fausserait une adresse web recopiée. */
const noHyphen = (word: string) => [word]
const T = (props: TextProps & { children?: React.ReactNode }) => <Text hyphenationCallback={noHyphen} {...props} />

/** Lato n'a pas l'espace fine insécable des montants français. */
const clean = (text: string) => text.replace(/ /g, " ")

function Rich({ text }: { text: string }) {
  // Adresse sur sa propre ligne, en petit : la plus longue tient sans être coupée.
  return text.split(/(https:\/\/[^\s)]*[^\s).,;])/).map((part, i) => (i % 2 ? <Link key={i} src={part} style={s.url}>{`\n${part}`}</Link> : part))
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  // Tableau sans ligne dans le texte source = tableau à remplir.
  const body = rows.length ? rows : Array.from({ length: 10 }, () => head.map(() => ""))
  return (
    <View style={s.table}>
      {[head, ...body].map((row, i) => (
        <View key={i} style={s.row} wrap={false}>
          {row.map((cell, j) => (
            <T key={j} style={i === 0 ? [s.cell, s.head] : s.cell}>{cell}</T>
          ))}
        </View>
      ))}
    </View>
  )
}

function BlockView({ block, profile, qr }: { block: Block; profile: KitProfile | null; qr: string | null }) {
  const t = (text: string) => clean(renderText(text, profile))
  switch (block.type) {
    case "h2":
      // Consignes au detailer et page client d'annulation : toujours sur une page à part.
      return <T style={s.h2} minPresenceAhead={40} break={block.text === FOR_YOU || block.text.startsWith("Politique d'annulation")}>{t(block.text)}</T>
    case "p":
      return <T style={s.p}><Rich text={t(block.text)} /></T>
    case "code":
      return <View style={s.code}><T>{t(block.text)}</T></View>
    case "table":
      return <Table head={block.head.map(t)} rows={block.rows.map((r) => r.map(t))} />
    case "formules": {
      const formules = profile?.formules ?? []
      const rows = formules.length
        ? formules.map((f) => [f.nom, f.contenu, f.prix].map(clean))
        : [1, 2, 3].map(() => ["", "", "[TON PRIX]"])
      return <Table head={["Formule", "Ce qui est inclus", "Prix"]} rows={rows} />
    }
    case "qr":
      return (
        <View style={s.card} wrap={false}>
          <T style={s.company}>{profile?.fields.entreprise ?? "Nom de votre entreprise"}</T>
          <T>Votre avis nous aide beaucoup.</T>
          {qr ? <Image style={s.qr} src={qr} /> : <View style={s.qrEmpty}><T>Colle ici le QR code de ta fiche</T></View>}
          <T>Scannez ce code avec votre téléphone.</T>
        </View>
      )
    default:
      return (
        <View style={s.p}>
          {block.items.map((item, i) => (
            <View key={i} style={s.item} wrap={false}>
              {block.type === "check" ? <View style={s.box} /> : <T style={s.bullet}>{block.type === "ol" ? `${i + 1}.` : "•"}</T>}
              <T style={s.flex}><Rich text={t(item)} /></T>
            </View>
          ))}
        </View>
      )
  }
}

export async function renderKitPdf(kit: Kit, profile: KitProfile | null): Promise<Buffer> {
  registerFonts()
  const link = profile?.fields.avis
  // Lien trop long pour un QR code : la carte garde son emplacement à remplir.
  const qr = link ? await QRCode.toDataURL(link, { margin: 0, width: 360 }).catch(() => null) : null
  const forYou = kit.blocks.findIndex((b) => b.type === "h2" && b.text === FOR_YOU)
  return renderToBuffer(
    <Document title={kit.document ?? kit.titre} author={profile?.fields.entreprise ?? (kit.document ? undefined : "DetailFlow")} language="fr">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          {profile?.logo ? (
            <Image style={s.logo} src={profile.logo} />
          ) : (
            <T style={s.company}>{profile?.fields.entreprise ?? "Entreprise : ______________________"}</T>
          )}
          {kit.document ? null : <T style={s.brand}>Formation DetailFlow</T>}
        </View>
        <T style={s.title}>{kit.document ?? kit.titre}</T>
        {/* Document remis au client : le résumé passe sur la page des consignes. */}
        {forYou < 0 ? <T style={s.summary}>{kit.resume}</T> : null}
        {kit.blocks.map((block, i) => (
          <Fragment key={i}>
            <BlockView block={block} profile={profile} qr={qr} />
            {i === forYou ? <T style={s.summary}>{kit.resume}</T> : null}
          </Fragment>
        ))}
        <View style={s.footer} fixed>
          <T>{kit.juridique ? LEGAL_NOTE : ""}</T>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>,
  )
}
