// Livre d'une branche. Tout le texte vient de `data.json`, préparé par core/ : il est posé tel quel, jamais lu comme du code Typst.
#import "theme.typ": theme, backdrop, name, page-tint
#import "marks.typ": draw-marks
#let data = json("data.json")
#let doc = data.document
#let book = doc.book
#let images = data.images
#let body-size = data.sizes.body * 1pt
#let small-size = data.sizes.small * 1pt
#let is-decorative = name == "decorative"

#let (side, top-margin, bottom-margin) = (24mm, 22mm, 22mm)
#set document(title: doc.title, date: none)
#set page(paper: "a4", margin: (x: side, top: top-margin, bottom: bottom-margin), ..page-tint)
#set text(font: theme.fonts, size: body-size, fill: theme.ink, lang: "fr", hyphenate: false, number-type: "lining")
#set par(leading: 0.68em, spacing: 0.95em, justify: false)

#let soft(content) = text(fill: theme.soft, content)
#let small(content) = text(size: small-size, fill: theme.soft, content)
#let strong-text(content) = text(weight: 600, content)
#let accent(content) = text(fill: theme.accent, content)
#let has(one, key) = one.at(key, default: none) not in (none, "", ())
#let refs(numbers) = if numbers.len() > 0 { small("\u{a0}[" + numbers.map(str).join(", ") + "]") }

#let is-shown(key) = key != none and key in images
#let picture(key, ..size) = image(read(images.at(key), encoding: none), ..size)
#let portrait(key, side) = if is-shown(key) {
  box(width: side, height: side, radius: 50%, clip: true, stroke: 0.75pt + theme.border, picture(key, width: side, height: side, fit: "cover"))
}
// Petit filet au losange, pour séparer sans peser.
#let flourish(width: 46mm) = block(width: width, height: 3mm, {
  place(horizon + left, line(length: 43%, stroke: 0.75pt + theme.border))
  place(horizon + right, line(length: 43%, stroke: 0.75pt + theme.border))
  place(center + horizon, rotate(45deg, rect(width: 1.7mm, height: 1.7mm, fill: theme.accent, stroke: none)))
})

// Renvois : la page d'une personne n'est connue qu'une fois le livre composé.
#let target(key) = label(key)
#let page-of(key) = context { counter(page).at(target(key)).first() }
#let see(key) = link(target(key), accent([page\u{a0}#page-of(key)]))
#let anchor(key) = if key != "" [#metadata(none)#target(key)]

#let footer = context {
  set text(size: small-size, fill: theme.soft)
  align(center)[#counter(page).display()]
}

#show heading: set text(weight: 600)
#show heading.where(level: 1): it => block(above: 0mm, below: 7mm, width: 100%, sticky: true, align(if is-decorative { center } else { left }, {
  text(size: 2.4 * body-size, it.body)
}))
#show heading.where(level: 2): it => block(above: 1.6em, below: 0.7em, sticky: true, text(size: 1.05 * body-size, fill: theme.accent, it.body))

// Couverture
#page(..backdrop, footer: none, margin: (x: 30mm, y: 30mm), align(center, {
  let shown = book.portraits.filter(is-shown)
  v(1fr)
  if shown.len() > 0 {
    portrait(shown.first(), 54mm)
    if shown.len() > 1 {
      v(5mm, weak: true)
      let others = shown.slice(1)
      let size = calc.min(24mm, (150mm - 4mm * others.len()) / others.len())
      grid(columns: others.len(), column-gutter: 4mm, ..others.map(key => portrait(key, size)))
    }
    v(14mm)
  }
  // Un titre long garde ses mots entiers.
  let size = if doc.title.len() > 70 { 2.6 } else if doc.title.len() > 40 { 3.2 } else { 3.9 }
  {
    set text(size: size * body-size, weight: 600)
    par(leading: 0.5em, doc.title)
  }
  v(7mm)
  flourish()
  v(7mm)
  text(size: 1.25 * body-size, fill: theme.soft, doc.subtitle)
  v(1.4fr)
  small[#data.tree \ #data.day]
}))

#set page(footer: footer)

#if book.preface.len() > 0 {
  v(18mm)
  align(center, flourish())
  v(10mm)
  pad(x: 10mm, { set text(size: 1.2 * body-size); for one in book.preface { par(leading: 0.8em, spacing: 1.2em, one) } })
  pagebreak()
}

// Sommaire et chiffres
#[
  = Sommaire
  #let entry(title, detail, key) = block(spacing: 1em, link(target(key), grid(
    columns: (auto, 1fr, auto), column-gutter: 2mm, align: bottom,
    { strong-text(title); if detail != "" { linebreak(); small(detail) } },
    box(width: 100%, repeat(gap: 1.5mm, soft("."))),
    accent[#page-of(key)],
  )))
  #if "drawing" in book { entry("D’un seul regard", "", "dessin") }
  #for (rank, chapter) in book.chapters.enumerate() { entry(chapter.title, chapter.detail, "chapitre-" + str(rank)) }
  #if doc.sources.len() > 0 { entry("Les actes et les sources", "", "sources") }
  #entry("Index des personnes", "", "index")

  #v(9mm)
  #block(breakable: false, width: 100%, grid(
    columns: (1fr,) * book.figures.len(), column-gutter: 4mm,
    ..book.figures.map(one => align(center, { text(size: 2 * body-size, weight: 600, fill: theme.accent, one.value); v(1.5mm, weak: true); small(one.label) })),
  ))
  #v(5mm)
  #for one in book.highlights { block(spacing: 1em, breakable: false, { strong-text(one.label); linebreak(); one.items.join(", ") }) }
  #if has(book, "numbering") { block(above: 1.6em, breakable: false, { strong-text("Les numéros"); linebreak(); soft(book.numbering) }) }
  #if doc.sources.len() > 0 { block(spacing: 1em, breakable: false, { strong-text("Les sources"); linebreak(); soft("Un nombre entre crochets, comme [3], renvoie à la liste des actes et des sources, en fin de livre.") }) }
  #if has(doc, "remark") { block(above: 1.6em, fill: theme.tint, inset: 3mm, radius: 1.5mm, width: 100%, small(doc.remark)) }
]

#if "drawing" in book {
  pagebreak()
  anchor("dessin")
  // Le dessin occupe la feuille entière : ses places se comptent depuis le coin, pas depuis la marge.
  place(top + left, dx: -side, dy: -top-margin, box(width: 210mm, height: 297mm, draw-marks(book.drawing.pages.first())))
}

// Récit
#let sentences(list) = for (rank, one) in list.enumerate() { if rank > 0 [ ]; one.text; refs(one.refs) }
#let quote-block(content) = block(inset: (left: 4mm, y: 0.5mm), stroke: (left: 1.5pt + theme.border), content)
#let note-list(list) = for note in list {
  quote-block({
    if has(note, "label") { small(note.label + " : ") }
    // Une note garde ses retours à la ligne.
    note.text
    refs(note.refs)
  })
}
#let identity(tale, size) = {
  text(size: size, weight: 600, tale.name)
  let line = (
    if has(tale, "number") { accent("n°\u{a0}" + tale.number) },
    if has(tale, "life") { soft(tale.life) },
  ).filter(one => one != none)
  if line.len() > 0 { linebreak(); line.join(soft(", ")) }
}
#let cited(one) = {
  if has(one, "role") { soft(one.role + " : ") }
  one.name
  if has(one, "life") { soft(" (" + one.life + ")") }
  if has(one, "to") { [, ]; see(one.to) }
}
#let tale-body(tale) = {
  if has(tale, "sameAs") { block(soft[Son histoire est déjà racontée, #see(tale.sameAs).]) } else {
    if tale.otherNames.len() > 0 { block(soft(tale.otherNames.join(", "))) }
    if tale.story.len() > 0 { par(sentences(tale.story)) }
    for union in tale.unions {
      block({ soft(union.title); if union.children.len() > 0 { soft(" : "); union.children.map(one => { one.name; if has(one, "life") { soft(" (" + one.life + ")") } }).join(", ") } })
    }
    if tale.parents.len() > 0 { block(tale.parents.map(cited).join(linebreak())) }
    if tale.links.len() > 0 { block(soft(tale.links.join(". ") + ".")) }
    note-list(tale.notes)
  }
}
#let tale-block(tale, name-size: 1.3, portrait-size: 26mm) = {
  anchor(tale.key)
  let key = tale.at("portrait", default: none)
  let title = { if has(tale, "role") { small(tale.role); linebreak() }; identity(tale, name-size * body-size) }
  block(above: 1.5em, below: 0.9em, sticky: tale.story.len() + tale.notes.len() > 0 or has(tale, "sameAs"), if is-shown(key) {
    grid(columns: (portrait-size, 1fr), column-gutter: 5mm, align: horizon, portrait(key, portrait-size), title)
  } else { title })
  tale-body(tale)
}

#let child-line(rank, child) = grid(
  columns: (7mm, 1fr),
  // À côté d'un portrait, le numéro se met à la hauteur du nom.
  if is-shown(child.at("tale", default: (:)).at("portrait", default: none)) { v(5.2mm) } + soft(str(rank + 1) + "."),
  if has(child, "tale") {
    let tale = child.tale
    anchor(tale.key)
    let key = tale.at("portrait", default: none)
    let title = { strong-text(child.name); if has(child, "life") { soft(" " + child.life) }; if child.role.contains(",") { soft(", " + child.role) } }
    if is-shown(key) { grid(columns: (14mm, 1fr), column-gutter: 3mm, align: horizon, portrait(key, 14mm), title); v(1mm) } else { title }
    if not has(tale, "sameAs") and tale.story.len() > 0 { block(above: 0.6em, sentences(tale.story)) }
    if not has(tale, "sameAs") { tale-body(tale + (story: ())) } else { block(above: 0.6em, soft[Son histoire est déjà racontée, #see(tale.sameAs).]) }
  } else {
    strong-text(child.name)
    if has(child, "life") { soft(" " + child.life) }
    if child.role.contains(",") { soft(", " + child.role) }
    if has(child, "to") { [, ]; see(child.to) }
  },
)

#let gallery(list) = {
  let shown = list.filter(one => is-shown(one.key))
  if shown.len() == 0 { return }
  // Une photo seule prend ses aises, plusieurs se partagent la largeur.
  let count = calc.min(shown.len(), 3)
  let height = (78mm, 62mm, 48mm).at(count - 1)
  v(3mm)
  grid(columns: (1fr,) * count, gutter: 5mm, ..shown.map(one => block(breakable: false, width: 100%, align(center, {
    // Le cadre suit la photo, pas sa case.
    box(stroke: 0.75pt + theme.border, inset: 1.2mm, fill: if name == "ink" { none } else { white }, context {
      let natural = measure(picture(one.key))
      let room = (162mm - 5mm * (count - 1)) / count - 3mm
      let scale = calc.min(room / natural.width, height / natural.height)
      picture(one.key, width: natural.width * scale, height: natural.height * scale)
    })
    v(1.5mm, weak: true)
    small(one.caption)
  }))))
}

#let entry-block(entry) = {
  let heads = entry.heads
  for tale in heads { tale-block(tale, name-size: 1.5) }
  for one in entry.warnings { block(fill: theme.tint, inset: 2.5mm, radius: 1.5mm, small(one)) }
  for couple in entry.couples {
    if has(couple, "title") { heading(level: 2, couple.title) }
    if has(couple, "partner") { tale-block(couple.partner, name-size: 1.2, portrait-size: 20mm) }
    if couple.story.len() > 0 { block(above: 1.2em, sentences(couple.story)) }
    note-list(couple.notes)
    if couple.children.len() > 0 {
      heading(level: 2, if couple.children.len() > 1 [Enfants] else [Enfant])
      for (rank, child) in couple.children.enumerate() { block(spacing: 0.9em, child-line(rank, child)) }
    }
  }
  gallery(entry.photos)
}

#for (rank, chapter) in book.chapters.enumerate() {
  pagebreak(weak: true)
  anchor("chapitre-" + str(rank))
  heading(level: 1, chapter.title)
  if chapter.detail != "" { block(above: 0mm, below: 4mm, width: 100%, align(if is-decorative { center } else { left }, soft(chapter.detail))) }
  if is-decorative { align(center, flourish()) } else { line(length: 100%, stroke: 1.5pt + theme.accent) }
  for (index, entry) in chapter.entries.enumerate() {
    if index > 0 { block(above: 9mm, below: 7mm, sticky: true, width: 100%, align(center, flourish(width: 30mm))) }
    entry-block(entry)
  }
}

#if doc.sources.len() > 0 {
  pagebreak(weak: true)
  anchor("sources")
  heading(level: 1)[Les actes et les sources]
  for source in doc.sources {
    let pictures = source.at("pictures", default: ()).filter(is-shown)
    block(above: 1.3em, below: 0.7em, sticky: pictures.len() > 0 or has(source, "texts"), grid(columns: (11mm, 1fr), accent([[#source.number]]), {
      strong-text(source.title)
      if source.detail != "" { soft(", " + source.detail) }
      if has(source, "link") { linebreak(); small(source.link) }
      if "sameAs" in source { linebreak(); small("Image ou texte donné plus haut, au numéro " + str(source.sameAs) + ".") }
      if source.at("hasPdf", default: false) { linebreak(); small("Cet acte est gardé en PDF : il se lit dans l’appli.") }
    }))
    for one in source.at("texts", default: ()) { pad(left: 11mm, quote-block(one)) }
    for key in pictures {
      block(breakable: false, above: 1em, below: 1.4em, width: 100%, align(center, context {
        let natural = measure(picture(key))
        // Assez grand pour se lire, sans jamais remplir plus d'une page.
        let scale = calc.min(162mm / natural.width, 215mm / natural.height)
        picture(key, width: natural.width * scale, height: natural.height * scale)
      }))
    }
  }
}

#pagebreak(weak: true)
#anchor("index")
= Index des personnes
#columns(2, gutter: 9mm, for group in book.index {
  block(above: 1.3em, below: 0.6em, sticky: true, strong-text(group.surname))
  for one in group.people {
    block(spacing: 0.55em, grid(columns: (1fr, auto), column-gutter: 3mm, { one.name; if has(one, "life") { small(" " + one.life) } }, link(target(one.to), accent[#page-of(one.to)])))
  }
})
