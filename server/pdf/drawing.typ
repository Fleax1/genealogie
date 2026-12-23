// Arbres dessinés. core/ a déjà tout mesuré et placé : ce modèle pose chaque élément à sa place, en millimètres.
// Le texte vient de `data.json` et n'est jamais lu comme du code Typst.
#import "theme.typ": theme, backdrop, name
#let data = json("data.json")
#let doc = data.document
#let images = data.images
#let drawing = doc.drawing

#set document(title: doc.title, date: none)
#set page(width: drawing.width * 1mm, height: drawing.height * 1mm, margin: 0mm, ..backdrop)
#set text(font: theme.fonts, fill: theme.ink, lang: "fr", hyphenate: false, number-type: "lining", top-edge: "baseline", bottom-edge: "baseline")

#let point((x, y)) = (x * 1mm, y * 1mm)
#let branch-of(mark) = theme.branches.at(mark.at("branch", default: ""), default: none)
#let colors = (title: theme.ink, strong: theme.ink, body: theme.ink, soft: theme.soft, accent: theme.accent)

#let draw-text(mark) = {
  let content = text(size: mark.size * 1pt, fill: colors.at(mark.role), weight: if mark.role in ("title", "strong") { 600 } else { 400 }, mark.text)
  let line = if "page" in mark { link((page: mark.page, x: 0pt, y: 0pt), content) } else { content }
  // La ligne est déjà mesurée : elle ne revient jamais à la ligne.
  let held = box(width: 5000mm, line)
  place(top + left, dx: mark.x * 1mm, dy: mark.y * 1mm, if "angle" in mark { rotate(mark.angle * 1deg, origin: top + left, held) } else { held })
}

#let draw-card(mark) = {
  let color = branch-of(mark)
  let is-center = mark.at("isCenter", default: false)
  let unit = mark.radius * 1mm
  let stroke = if is-center { unit * 0.4 + theme.accent } else { unit * 0.14 + theme.border }
  let fill = if is-center { theme.center } else if color != none and name != "ink" { theme.card.mix((color, 12%)) } else { theme.card }
  place(top + left, dx: mark.x * 1mm, dy: mark.y * 1mm, box(width: mark.width * 1mm, height: mark.height * 1mm, radius: unit, clip: true, fill: fill, {
    if color != none { place(top + left, rect(width: unit * 0.75, height: 100%, fill: color)) }
  }))
  place(top + left, dx: mark.x * 1mm, dy: mark.y * 1mm, rect(width: mark.width * 1mm, height: mark.height * 1mm, radius: unit, stroke: stroke))
}

#let draw-line(mark) = {
  let color = branch-of(mark)
  let points = mark.points
  let radius = mark.width * 6
  let steps = (curve.move(point(points.first())),)
  for index in range(1, points.len()) {
    let (x, y) = points.at(index)
    if index == points.len() - 1 { steps.push(curve.line(point((x, y)))); break }
    // Angle arrondi, sans dépasser la moitié du trait le plus court.
    let toward((a, b)) = {
      let length = calc.max(calc.abs(a - x) + calc.abs(b - y), 0.001)
      let cut = calc.min(radius, length / 2) / length
      (x + (a - x) * cut, y + (b - y) * cut)
    }
    steps.push(curve.line(point(toward(points.at(index - 1)))))
    steps.push(curve.quad(point((x, y)), point(toward(points.at(index + 1)))))
  }
  let paint = if color != none { color } else { theme.link }
  place(top + left, curve(stroke: (paint: paint, thickness: mark.width * 1mm, dash: if mark.at("isDashed", default: false) { "dashed" }), ..steps))
}

#let draw-shape(mark) = {
  let color = branch-of(mark)
  let is-unknown = mark.at("isUnknown", default: false)
  let fill = if is-unknown or name == "ink" { none } else if color != none { theme.card.mix((color, mark.strength * 100%)) } else { theme.card }
  let steps = mark.steps.map(step => if step.len() == 2 { curve.line(point(step)) } else { curve.cubic(point(step.slice(0, 2)), point(step.slice(2, 4)), point(step.slice(4, 6))) })
  place(top + left, curve(
    fill: fill, stroke: (paint: if is-unknown { theme.line } else { theme.border }, thickness: mark.width * 1mm, dash: if is-unknown { "dashed" }),
    curve.move(point(mark.start)), ..steps, curve.close(mode: "straight"),
  ))
}

#let draw-image(mark) = if mark.key in images {
  let side = mark.size * 1mm
  place(top + left, dx: mark.x * 1mm, dy: mark.y * 1mm, box(width: side, height: side, radius: 50%, clip: true, image(read(images.at(mark.key), encoding: none), width: side, height: side, fit: "cover")))
}

#let draw-swatch(mark) = place(top + left, dx: mark.x * 1mm, dy: mark.y * 1mm, rect(width: mark.size * 1mm, height: mark.size * 1mm, radius: mark.size * 0.25mm, fill: branch-of(mark)))

#let drawers = (text: draw-text, card: draw-card, line: draw-line, shape: draw-shape, image: draw-image, swatch: draw-swatch)
#for (index, marks) in drawing.pages.enumerate() {
  if index > 0 { pagebreak() }
  for mark in marks { (drawers.at(mark.kind))(mark) }
}
