// Arbres dessinés. core/ a déjà tout mesuré et placé : ce modèle pose chaque élément à sa place, en millimètres.
// Le texte vient de `data.json` et n'est jamais lu comme du code Typst.
#import "theme.typ": theme, backdrop
#import "marks.typ": draw-marks
#let doc = json("data.json").document
#let drawing = doc.drawing

#set document(title: doc.title, date: none)
#set page(width: drawing.width * 1mm, height: drawing.height * 1mm, margin: 0mm, ..backdrop)
#set text(font: theme.fonts, fill: theme.ink, lang: "fr", hyphenate: false, number-type: "lining")

#for (index, marks) in drawing.pages.enumerate() {
  if index > 0 { pagebreak() }
  draw-marks(marks)
}
