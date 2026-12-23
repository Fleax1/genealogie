// Couleurs, polices et décor de chaque thème. Partagé par les fiches et les arbres dessinés.
#let name = json("data.json").theme

#let themes = (
  sober: (
    fonts: ("Inter",), ink: rgb("#18181b"), soft: rgb("#52525b"), line: rgb("#d4d4d8"), tint: rgb("#f0fdfa"), accent: rgb("#0f766e"),
    paper: none, card: rgb("#fafafa"), border: rgb("#d4d4d8"), link: rgb("#a1a1aa"), center: rgb("#ccfbf1"),
    branches: ("father-father": rgb("#38bdf8"), "father-mother": rgb("#84cc16"), "mother-father": rgb("#f472b6"), "mother-mother": rgb("#fbbf24")),
  ),
  decorative: (
    fonts: ("Lora", "Inter"), ink: rgb("#33261a"), soft: rgb("#6b563f"), line: rgb("#d9c39a"), tint: rgb("#f6ead0"), accent: rgb("#8a4b1f"),
    paper: rgb("#fdf8ec"), card: rgb("#fffdf7"), border: rgb("#c9a867"), link: rgb("#b08d4f"), center: rgb("#f3dfb4"),
    branches: ("father-father": rgb("#5b8aa8"), "father-mother": rgb("#7f9a4a"), "mother-father": rgb("#b8677e"), "mother-mother": rgb("#d39a35")),
  ),
  // Économe en encre : aucun fond, des traits fins.
  ink: (
    fonts: ("Inter",), ink: black, soft: luma(25%), line: luma(60%), tint: none, accent: black,
    paper: none, card: none, border: luma(45%), link: luma(45%), center: none, branches: (:),
  ),
)
#let theme = themes.at(name)

// Double filet et coins arrondis vers l'intérieur, à la manière des anciens tableaux.
// `page.width` reste la largeur du papier debout, même sur une feuille tournée.
#let ornament = context {
  let (width, height) = if page.flipped { (page.height, page.width) } else { (page.width, page.height) }
  // Sur une affiche, le cadre grandit moins vite que la feuille : le texte garde ses marges.
  let edge = 210mm * calc.sqrt(calc.min(width, height) / 210mm)
  let (outer, gap, corner) = (edge * 0.018, edge * 0.007, edge * 0.028)
  let (w, h) = (width, height)
  let thick = edge * 0.0022
  let frame(inset, radius, width) = {
    let (l, t, r, b) = (inset, inset, w - inset, h - inset)
    let k = radius * 0.5523
    place(top + left, curve(
      stroke: width + theme.border,
      curve.move((l + radius, t)), curve.line((r - radius, t)),
      curve.cubic((r - radius, t + k), (r - k, t + radius), (r, t + radius)), curve.line((r, b - radius)),
      curve.cubic((r - k, b - radius), (r - radius, b - k), (r - radius, b)), curve.line((l + radius, b)),
      curve.cubic((l + radius, b - k), (l + k, b - radius), (l, b - radius)), curve.line((l, t + radius)),
      curve.cubic((l + k, t + radius), (l + radius, t + k), (l + radius, t)), curve.close(mode: "straight"),
    ))
  }
  frame(outer, corner, thick)
  frame(outer + gap, corner, thick * 0.4)
}
#let backdrop = if name == "decorative" { (fill: theme.paper, background: ornament) } else { (:) }

// Dans un livre, le cadre est pour la couverture : les autres pages gardent leur place pour le récit.
#let page-tint = if name == "decorative" { (fill: theme.paper) } else { (:) }

// Niveaux d'un graphique, du plus soutenu au plus clair. Les nombres sont toujours écrits à côté.
#let shades = if name == "ink" { (luma(25%), luma(60%), luma(85%), white) } else { (100%, 68%, 42%, 20%).map(part => color.mix((theme.accent, part), (theme.card, 100% - part))) }
