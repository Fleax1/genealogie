// Statistiques, informations manquantes et feuille de route. Tout le texte vient de `data.json`, préparé par core/ : il est posé tel quel,
// jamais lu comme du code Typst.
#import "theme.typ": theme, backdrop, name, shades
#let data = json("data.json")
#let doc = data.document
#let body-size = data.sizes.body * 1pt
#let small-size = data.sizes.small * 1pt
#let is-a3 = data.paper == "a3"
#let is-table = doc.kind in ("missing", "roadmap")
// Un tableau large se lit mieux à l'horizontale.
#let is-wide = is-a3 or (doc.kind == "missing" and doc.columns.len() > 3)

#set document(title: doc.title, date: none)
#set page(
  paper: data.paper, flipped: is-wide, columns: if is-a3 and not is-table { 2 } else { 1 }, margin: (x: if is-table { 13mm } else { 18mm }, top: 18mm, bottom: 20mm), ..backdrop,
  footer-descent: 35%,
  footer: context {
    set text(size: small-size, fill: theme.soft)
    line(length: 100%, stroke: 0.5pt + theme.line)
    v(2mm, weak: true)
    grid(
      columns: (1fr, auto), column-gutter: 6mm,
      if counter(page).get().first() > 1 [#doc.title, #data.tree, #data.day] else [#data.tree, #data.day],
      [Page #counter(page).display() sur #counter(page).final().first()],
    )
  },
)
#set columns(gutter: 12mm)
#set text(font: theme.fonts, size: body-size, fill: theme.ink, lang: "fr", hyphenate: false, number-type: "lining")
#set par(leading: 0.55em, spacing: 0.7em, justify: false)
#show heading: set text(weight: 600)
#show heading.where(level: 1): set text(size: 2.2 * body-size)
#show heading.where(level: 1): set block(above: 0.8em, below: 0.6em)
#show heading.where(level: 2): it => block(above: 1.8em, below: 1em, sticky: true, width: 100%, {
  set text(size: 1.4 * body-size, fill: theme.accent)
  it.body
  v(0.35em, weak: true)
  line(length: 100%, stroke: 0.75pt + theme.line)
})
#show heading.where(level: 3): it => block(above: 0em, below: 0.6em, sticky: true, text(size: 1.05 * body-size, it.body))

#let soft(content) = text(fill: theme.soft, content)
#let small(content) = text(size: small-size, fill: theme.soft, content)
#let strong-text(content) = text(weight: 600, content)
#let has(one, key) = one.at(key, default: none) not in (none, "", ())
#let hair = 0.5pt + theme.line

#let masthead = {
  let content = block(width: 100%, below: 1.2em, {
    text(fill: theme.accent, weight: 600, doc.subtitle)
    [= #doc.title]
    for one in doc.details { block(spacing: 0.6em, one) }
    v(4mm, weak: true)
    line(length: 100%, stroke: 1.5pt + theme.accent)
  })
  if is-a3 and not is-table { place(top, scope: "parent", float: true, clearance: 6mm, content) } else { content }
}

// Couleur d'un niveau, du plus soutenu au plus clair. En noir et blanc, les clairs gardent un contour.
#let shade(rank, count) = if count <= 1 { shades.first() } else { shades.at(calc.min(int(calc.round(rank * (shades.len() - 1) / (count - 1))), shades.len() - 1)) }
#let outline = if name == "ink" { 0.5pt + theme.ink } else { none }
#let legend(levels) = if levels.len() > 1 {
  block(spacing: 0.8em, for (rank, level) in levels.enumerate() {
    box({ box(width: 2.6mm, height: 2.6mm, radius: 0.6mm, fill: shade(rank, levels.len()), stroke: outline); h(1.2mm); small(level) })
    h(4mm, weak: true)
    [ ]
  })
}
#let track(part, height: 2.2mm) = box(width: 100%, height: height, radius: height / 2, clip: true, fill: theme.tint, stroke: if name == "ink" { 0.4pt + theme.border }, box(width: part * 100%, height: 100%, fill: theme.accent))

#let small-flag = text(size: small-size, fill: theme.accent, [Petit effectif])

#let figures(list) = if list.len() > 0 {
  block(spacing: 1em, grid(columns: (auto,) * calc.min(list.len(), 3), column-gutter: 7mm, row-gutter: 3mm, ..list.enumerate().map(((rank, one)) => {
    small(one.label)
    linebreak()
    text(size: (if rank == 0 { 1.6 } else { 1.25 }) * body-size, weight: 600, one.value)
    if one.detail != "" { linebreak(); small(one.detail) }
  })))
  if list.any(one => one.at("isSmall", default: false)) { block(spacing: 0.7em, small-flag) }
}

#let columns-chart(chart) = {
  let highest = calc.max(1, ..chart.bars.map(one => one.total))
  let count = calc.max(1, chart.levels.len())
  legend(chart.levels)
  block(spacing: 0.8em, grid(
    columns: (1fr,) * chart.bars.len(), column-gutter: 1mm,
    ..chart.bars.map(one => align(bottom + center, box(height: 34mm, align(bottom, stack(
      dir: ttb, spacing: 0.8mm,
      if one.total > 0 { text(size: small-size, weight: 600, str(one.total)) },
      block(width: 80%, radius: (top: 0.8mm), clip: true, stroke: outline, stack(dir: ttb,
        ..one.parts.enumerate().rev().map(((rank, part)) => rect(width: 100%, height: 27mm * part / highest, fill: shade(rank, count), stroke: none)))),
    ))))),
    grid.hline(stroke: hair),
    ..chart.bars.enumerate().map(((rank, one)) => align(center, pad(top: 1mm, {
      // Trop serrées, les tranches ne sont nommées qu'une fois sur deux.
      if chart.bars.len() <= 9 or one.name.len() < 3 { small(one.name) } else if calc.even(rank) { box(width: 0mm, align(center, box(width: 20mm, align(center, small(one.name))))) }
    }))),
  ))
}

#let ranks-chart(chart) = layout(size => {
  let highest = calc.max(1, ..chart.rows.map(one => one.count))
  // La colonne des noms suit le plus long, sans prendre la place des barres.
  let names = calc.min(size.width * 45%, calc.max(..chart.rows.map(one => measure(one.label).width)) + 0.5mm)
  grid(
    columns: (names, 1fr, auto), column-gutter: 3mm, row-gutter: 2mm, align: (left + horizon, left + horizon, right + horizon),
    ..chart.rows.map(one => (one.label, box(width: calc.max(1, 100 * one.count / highest) * 1%, height: 3mm, radius: (right: 0.8mm), fill: theme.accent), strong-text(str(one.count)))).flatten(),
  )
  if has(chart, "more") { block(above: 0.8em, small(chart.more)) }
})

#let grid-chart(chart) = {
  set text(size: small-size)
  table(
    columns: (1.6fr,) + (1fr,) * chart.columns.len(), inset: (x: 1mm, y: 1.6mm), stroke: none, align: (x, y) => if x == 0 { left + horizon } else { center + horizon },
    table.header([], ..chart.columns.map(one => soft(one))),
    ..chart.rows.map(row => (table.cell(strong-text(row.label)), ..row.cells.map(cell => {
      if cell == none { table.cell(stroke: 0.4pt + theme.line, []) } else {
        // Sans couleur, seul le nombre parle.
        table.cell(fill: if name != "ink" { theme.card.mix((theme.accent, 6% + 34% * cell.heat)) }, stroke: 0.4pt + theme.line, cell.text)
      }
    }))).flatten(),
  )
}

#let stack-chart(chart) = {
  let count = chart.levels.len()
  legend(chart.levels)
  for row in chart.rows {
    let total = calc.max(1, row.parts.sum())
    let shown = row.parts.enumerate().filter(((_, part)) => part > 0)
    block(spacing: 1em, breakable: false, {
      grid(columns: (1fr, auto), row.label, if row.isSmall { text(size: small-size, fill: theme.accent, row.total) } else { small(row.total) })
      v(1.2mm, weak: true)
      box(width: 100%, height: 3.4mm, radius: 0.8mm, clip: true, stroke: outline, grid(
        columns: shown.map(((_, part)) => part * 1fr), rows: 3.4mm, ..shown.map(((rank, _)) => rect(width: 100%, height: 100%, fill: shade(rank, count), stroke: outline)),
      ))
      v(1.2mm, weak: true)
      small(shown.map(((rank, part)) => chart.levels.at(rank) + " : " + str(part) + " (" + str(calc.round(100 * part / total)) + " %)").join(", "))
    })
  }
}

#let shares-chart(chart) = for row in chart.rows {
  block(spacing: 1em, breakable: false, {
    grid(columns: (1fr, auto), column-gutter: 3mm, row.label, small(if row.known > 0 { str(row.count) + " sur " + str(row.known) } else { "aucun cas connu" }))
    v(1.2mm, weak: true)
    track(if row.known > 0 { row.count / row.known } else { 0 })
  })
}

#let draw-chart(chart) = (columns: columns-chart, ranks: ranks-chart, grid: grid-chart, stack: stack-chart, shares: shares-chart).at(chart.kind)(chart)

#let small-table(one) = block(above: 1.2em, {
  strong-text(text(size: small-size, one.title))
  v(1.5mm, weak: true)
  set text(size: small-size)
  let count = one.rows.first().len()
  table(
    columns: if count == 2 { (1fr, 1fr) } else { (1fr,) * count }, inset: (x: 0.5mm, y: 1.3mm), stroke: (x, y) => (bottom: hair), align: (x, y) => if x == 0 { left } else { right },
    ..if has(one, "head") { (table.header(..one.head.map(soft)),) },
    ..one.rows.flatten(),
  )
})

#let card(one) = {
  let title = {
    [=== #one.title]
    block(spacing: 0.9em, small(one.help))
  }
  let notes = {
    if has(one, "warning") { block(spacing: 1em, fill: theme.tint, inset: 2.5mm, radius: 1.2mm, width: 100%, small(one.warning)) }
  }
  let excluded = if has(one, "excluded") { block(above: 1em, small(one.excluded)) }
  let chart = one.at("chart", default: none)
  let is-long = one.tables.any(table => table.rows.len() > 12)
  let frame(content) = block(width: 100%, stroke: 0.6pt + theme.border, radius: 2mm, inset: 4mm, breakable: is-long, content)
  frame({
    title
    if one.isWide and one.tables.len() > 0 {
      if chart != none {
        figures(one.figures)
        notes
        grid(columns: (1fr, 1fr), column-gutter: 8mm, draw-chart(chart), for table in one.tables { small-table(table) })
      } else { figures(one.figures); notes; grid(columns: (1fr,) * one.tables.len(), column-gutter: 8mm, ..one.tables.map(small-table)) }
    } else {
      figures(one.figures)
      notes
      if chart != none { draw-chart(chart) }
      for table in one.tables { small-table(table) }
    }
    excluded
  })
}

// Les cadres étroits vont par deux, sauf en grand texte. Seul, un cadre prend toute la largeur.
#let cards(list) = {
  let waiting = ()
  let flush(pair) = if pair.len() > 0 { block(spacing: 5mm, grid(columns: (1fr,) * pair.len(), column-gutter: 5mm, ..pair.map(card))) }
  for one in list {
    if one.isWide or data.sizes.body > 10 {
      flush(waiting)
      waiting = ()
      block(spacing: 5mm, card(one))
    } else {
      waiting.push(one)
      if waiting.len() == 2 { flush(waiting); waiting = () }
    }
  }
  flush(waiting)
}

#let comparison(rows) = {
  let cell(figure) = if figure == none { soft[–] } else {
    strong-text(figure.value)
    if figure.detail != "" { linebreak(); if figure.at("isSmall", default: false) { text(size: small-size, fill: theme.accent, figure.detail + ", petit effectif") } else { small(figure.detail) } }
  }
  table(
    columns: (2fr, 1.2fr, 1.2fr), inset: (x: 1mm, y: 2mm), stroke: (x, y) => (bottom: hair), align: (x, y) => if x == 0 { left } else { right },
    table.header(soft[Mesure], strong-text[A], strong-text[B]),
    ..rows.map(row => (table.cell(breakable: false, row.label), ..row.values.map(one => table.cell(breakable: false, cell(one))))).flatten(),
  )
}

#masthead

#if doc.kind == "statistics" {
  for section in doc.themes {
    heading(level: 2, section.title)
    if "comparison" in section { comparison(section.comparison) }
    cards(section.cards)
    if has(section, "empty") { block(above: 1em, small(section.empty)) }
  }
}

// Une case à cocher au crayon, devant ce qui reste à trouver.
#let tick = box(width: 2.6mm, height: 2.6mm, radius: 0.5mm, stroke: 0.8pt + theme.accent, baseline: 0.3mm)

#if doc.kind == "roadmap" {
  for stop in doc.stops {
    // Seul sur la feuille, le dépôt est déjà dans le titre.
    if doc.stops.len() > 1 or stop.title != doc.title { heading(level: 2, { stop.title; h(2mm); small(stop.count) }) }
    if has(stop, "help") { block(spacing: 1em, small(stop.help)) }
    for commune in stop.communes {
      block(above: 1.4em, below: 0.6em, sticky: true, { strong-text(text(size: 1.15 * body-size, commune.title)); h(2mm); small(commune.count) })
      set text(size: small-size)
      table(
        columns: (auto, 1fr, 1.4fr) + if doc.hasTrees { (0.7fr,) } + (1.2fr,), inset: (x: 1.4mm, y: 2.4mm), stroke: (x, y) => (bottom: hair), align: left + top,
        fill: (x, y) => if y == 0 { theme.tint },
        table.header([], strong-text[Acte], strong-text[Pour qui], ..if doc.hasTrees { (strong-text[Arbre],) }, strong-text[Cote, vue, note]),
        ..commune.rows.map(one => (
          tick,
          table.cell(breakable: false, { strong-text(one.act); if has(one, "when") { linebreak(); text(fill: theme.accent, one.when) } }),
          table.cell(breakable: false, {
            one.people.map(who => { strong-text(who.name); if has(who, "life") { soft(" (" + who.life + ")") } }).join(linebreak())
            for line in one.lines { linebreak(); soft(line) }
          }),
          ..if doc.hasTrees { (one.tree,) },
          [],
        )).flatten(),
      )
    }
  }
}

#if doc.kind == "missing" {
  set text(size: small-size)
  let words = (missing: "À trouver", vague: "À préciser", ignored: "Ignoré", "none": "–")
  let gap(one) = {
    let is-sought = one.state in ("missing", "vague")
    if is-sought { tick; h(1.2mm); if has(one, "text") { one.text } else { strong-text(words.at(one.state)) } }
    else if one.state == "complete" { one.at("text", default: "Complet") }
    else { soft({ words.at(one.state); if has(one, "text") { ", " + one.text } }) }
    if has(one, "period") { linebreak(); text(fill: theme.accent, "Chercher " + one.period) }
    if has(one, "note") { linebreak(); soft(one.note) }
  }
  block(spacing: 1em, { tick; h(1.2mm); soft[à trouver ou à préciser. « Ignoré » : tu as choisi de ne plus chercher. « – » : rien à chercher.] })
  let count = doc.columns.len()
  table(
    columns: (1.5fr,) + (1fr,) * count, inset: (x: 1.4mm, y: 1.8mm), stroke: (x, y) => (bottom: hair), align: left + top,
    fill: (x, y) => if y == 0 { theme.tint },
    table.header(
      strong-text[Personne],
      ..doc.columns.map(one => { strong-text(one.label); linebreak(); soft(if one.count > 0 { str(one.count) + " à chercher" } else { "rien à chercher" }) }),
    ),
    ..doc.rows.map(row => (
      table.cell(breakable: false, {
        strong-text(row.name)
        if has(row, "life") { linebreak(); soft(row.life) }
        if has(row, "sosa") { linebreak(); text(fill: theme.accent, row.sosa.replace("Sosa ", "Sosa\u{a0}")) }
      }),
      ..row.cells.map(one => table.cell(breakable: false, gap(one))),
    )).flatten(),
  )
}
