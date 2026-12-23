// Mise en page des documents à imprimer. Tout le texte vient de `data.json`, préparé par core/ : il est posé tel quel,
// jamais lu comme du code Typst.
#let data = json("data.json")
#let doc = data.document
#let images = data.images

// Thème sobre. Les lots suivants ajouteront les leurs.
#let theme = (ink: rgb("#18181b"), soft: rgb("#52525b"), line: rgb("#d4d4d8"), tint: rgb("#f0fdfa"), accent: rgb("#0f766e"))
#let body-size = data.sizes.body * 1pt
#let small-size = data.sizes.small * 1pt
#let is-wide = data.paper == "a3"

#set document(title: doc.title, date: none)
#set page(
  paper: data.paper,
  flipped: is-wide,
  // Une fiche familiale garde le couple côte à côte : elle occupe toute la largeur.
  columns: if is-wide and doc.kind != "family" { 2 } else { 1 },
  margin: (x: 18mm, top: 18mm, bottom: 20mm),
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
#set text(font: "Inter", size: body-size, fill: theme.ink, lang: "fr", hyphenate: false, number-type: "lining")
#set par(leading: 0.6em, spacing: 0.8em, justify: false)
#show heading: set text(weight: 600)
#show heading.where(level: 1): set text(size: 2.2 * body-size)
#show heading.where(level: 1): set block(above: 0.8em, below: 0.6em)
#show heading.where(level: 2): it => block(above: 1.6em, below: 0.8em, sticky: true, width: 100%, {
  set text(size: 1.2 * body-size, fill: theme.accent)
  it.body
  v(0.35em, weak: true)
  line(length: 100%, stroke: 0.75pt + theme.line)
})

#let soft(content) = text(fill: theme.soft, content)
#let small(content) = text(size: small-size, fill: theme.soft, content)
#let strong-text(content) = text(weight: 600, content)
#let has(one, key) = one.at(key, default: none) not in (none, "", ())
#let refs(numbers) = if numbers.len() > 0 { small(" [" + numbers.map(str).join(", ") + "]") }

#let is-shown(key) = key != none and key in images
#let picture(key, ..size) = image(read(images.at(key), encoding: none), ..size)
#let portrait(key, side) = if is-shown(key) {
  box(width: side, height: side, radius: 50%, clip: true, picture(key, width: side, height: side, fit: "cover"))
}

// Le mot et son premier numéro ne se séparent pas en fin de ligne.
#let sosa(label) = text(fill: theme.accent, label.replace("Sosa ", "Sosa\u{a0}"))

// Une personne citée : rôle, nom, vie et numéro.
#let person-line(one) = block(spacing: 0.7em, {
  if has(one, "role") { soft(one.role + " : ") }
  strong-text(one.name)
  if has(one, "life") { soft(" " + one.life) }
  if has(one, "sosa") { [, ]; sosa(one.sosa) }
})

#let note-block(content) = block(inset: (left: 3mm), stroke: (left: 1.5pt + theme.line), content)

#let fact-body(fact) = {
  strong-text(fact.label)
  if has(fact, "value") [ : #fact.value]
  refs(fact.refs)
  for one in fact.lines { linebreak(); soft(one) }
  for one in fact.notes { note-block(one) }
}
#let facts(list, date-width: 38mm) = {
  let is-dated = list.any(one => has(one, "date"))
  for fact in list {
    block(spacing: 1.1em, if is-dated {
      grid(columns: (date-width, 1fr), column-gutter: 5mm, text(fill: theme.accent, fact.at("date", default: "")), fact-body(fact))
    } else { fact-body(fact) })
  }
}

#let notes(list) = for note in list { block(spacing: 1em, { note.text; refs(note.refs) }) }

#let gallery(list, columns: 3) = {
  let shown = list.filter(one => is-shown(one.key))
  if shown.len() > 0 [
    == Photos
    #grid(columns: (1fr,) * columns, gutter: 5mm, ..shown.map(one => block(breakable: false, {
      block(width: 100%, height: 55mm, align(center + horizon, picture(one.key, width: 100%, height: 55mm, fit: "contain")))
      v(1.5mm, weak: true)
      small(one.caption)
    })))
  ]
}

#let source-list() = if doc.sources.len() > 0 [
  == Sources
  #for source in doc.sources {
    set text(size: small-size)
    block(spacing: 0.8em, grid(columns: (8mm, 1fr), soft([[#source.number]]), {
      source.title
      if source.detail != "" { soft(", " + source.detail) }
      if has(source, "link") { linebreak(); text(fill: theme.accent, source.link) }
    }))
  }
]

#let remark() = if has(doc, "remark") { block(above: 1.6em, fill: theme.tint, inset: 3mm, radius: 1.5mm, width: 100%, small(doc.remark)) }

// Titre du document, sur toute la largeur.
#let masthead(key: none, details: ()) = {
  let has-portrait = is-shown(key)
  let content = block(width: 100%, below: 1.2em, {
    grid(
      columns: if has-portrait { (30mm, 1fr) } else { (1fr,) }, column-gutter: 7mm, align: horizon,
      ..if has-portrait { (portrait(key, 30mm),) },
      {
        text(fill: theme.accent, weight: 600, doc.subtitle)
        [= #doc.title]
        for one in details { block(spacing: 0.5em, one) }
      },
    )
    v(4mm, weak: true)
    line(length: 100%, stroke: 1.5pt + theme.accent)
  })
  if is-wide and doc.kind != "family" { place(top, scope: "parent", float: true, clearance: 6mm, content) } else { content }
}

#let relations(sheet, heading-of: title => [== #title]) = {
  if sheet.parents.len() > 0 { heading-of("Parents"); for one in sheet.parents { person-line(one) } }
}
#let unions(sheet, title) = if sheet.unions.len() > 0 {
  title
  for union in sheet.unions {
    block(above: 1em, below: 0.7em, sticky: union.children.len() > 0, strong-text(union.title))
    if union.children.len() > 0 { note-block(for child in union.children { person-line(child) }) }
  }
}

#if doc.kind == "person" {
  let sheet = doc.sheet
  masthead(key: sheet.at("portrait", default: none), details: (
    if has(sheet, "life") { text(size: 1.2 * body-size, soft(sheet.life)) },
    if has(sheet, "sosa") { strong-text(sosa(sheet.sosa)) },
    ..sheet.otherNames.map(one => { soft(one.label + " : "); one.text }),
  ).filter(one => one != none))
  relations(sheet)
  if sheet.facts.len() > 0 [
    == Événements
    #facts(sheet.facts)
  ]
  unions(sheet, [== Unions et enfants])
  if sheet.siblings.len() > 0 [
    == Frères et sœurs
    #for one in sheet.siblings { person-line(one) }
  ]
  if sheet.links.len() > 0 [
    == Autres personnes liées
    #for one in sheet.links { block(spacing: 0.7em, one) }
  ]
  if sheet.notes.len() > 0 [
    == Notes
    #notes(sheet.notes)
  ]
  gallery(sheet.photos)
  source-list()
  remark()
}

#if doc.kind == "family" {
  masthead()
  if doc.facts.len() > 0 [
    == Union
    #facts(doc.facts)
  ]
  if doc.notes.len() > 0 { notes(doc.notes) }

  let part(title) = block(above: 1.3em, below: 0.7em, sticky: true, text(weight: 600, fill: theme.accent, title))
  let partner(sheet) = {
    let has-portrait = is-shown(sheet.at("portrait", default: none))
    block(below: 1em, sticky: true, grid(
      columns: if has-portrait { (18mm, 1fr) } else { (1fr,) }, column-gutter: 4mm, align: horizon,
      ..if has-portrait { (portrait(sheet.portrait, 18mm),) },
      {
        soft(sheet.role)
        linebreak()
        text(size: 1.3 * body-size, weight: 600, sheet.name)
        if has(sheet, "life") { linebreak(); soft(sheet.life) }
        if has(sheet, "sosa") { linebreak(); sosa(sheet.sosa) }
      },
    ))
    for one in sheet.otherNames { block(spacing: 0.7em, { soft(one.label + " : "); one.text }) }
    relations(sheet, heading-of: part)
    if sheet.facts.len() > 0 {
      part("Événements")
      // La colonne est étroite : la date passe au-dessus.
      for fact in sheet.facts { block(spacing: 1.1em, {
        if has(fact, "date") { text(fill: theme.accent, fact.date); linebreak() }
        fact-body(fact)
      }) }
    }
    unions(sheet, part("Autres unions"))
    if sheet.links.len() > 0 { part("Autres personnes liées"); for one in sheet.links { block(spacing: 0.7em, one) } }
    if sheet.notes.len() > 0 { part("Notes"); notes(sheet.notes) }
  }
  [== #if doc.partners.len() > 1 [Le couple] else [Parent connu]]
  grid(columns: (1fr,) * calc.max(1, doc.partners.len()), column-gutter: 10mm, ..doc.partners.map(partner))

  if doc.children.len() > 0 [
    == Enfants
    #grid(columns: (1fr,) * (if is-wide { 2 } else { 1 }), column-gutter: 10mm, row-gutter: 1.1em, ..doc.children.enumerate().map(((rank, child)) =>
      block(breakable: false, grid(columns: (8mm, 1fr), soft(str(rank + 1)), {
        person-line(child)
        for fact in child.facts { block(spacing: 0.6em, { soft(fact.label + " : "); fact.text }) }
      })))
    )
  ]
  gallery(doc.photos + doc.partners.map(one => one.photos).flatten(), columns: if is-wide { 5 } else { 3 })
  source-list()
  remark()
}

#if doc.kind == "ancestors" {
  masthead()
  // La colonne des numéros suit le plus long.
  let numbers = doc.generations.map(one => one.people.map(person => person.number)).flatten()
  let longest = numbers.fold("", (a, b) => if b.len() > a.len() { b } else { a })
  context {
    let width = calc.max(measure(strong-text(longest)).width, 8mm) + 3mm
    for generation in doc.generations {
      heading(level: 2, generation.title)
      if generation.count != "" { block(above: 0em, below: 1em, sticky: true, soft(generation.count)) }
      for one in generation.people {
        let key = one.at("portrait", default: none)
        let has-portrait = is-shown(key)
        block(spacing: 1.1em, breakable: false, grid(
          columns: if has-portrait { (width, 1fr, 14mm) } else { (width, 1fr) }, column-gutter: 3mm,
          text(weight: 600, fill: theme.accent, one.number),
          {
            strong-text(one.name)
            if has(one, "sameAs") { linebreak(); soft("Même personne que le numéro " + one.sameAs + ", donnée plus haut.") }
            for fact in one.facts { linebreak(); soft(fact.label + " : "); fact.text }
          },
          ..if has-portrait { (portrait(key, 14mm),) },
        ))
      }
    }
  }
}
