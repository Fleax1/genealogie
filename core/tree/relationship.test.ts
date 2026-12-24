import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily } from './compact.ts'
import {
  bloodLinks, canonicalDegree, civilDegree, formatCanonical, formatCivil, MAX_LINKS, relationshipBetween, relationshipLabel, relationshipSentence,
} from './relationship.ts'

/** Les identifiants pairs sont des hommes. Chaque personne s'appelle « P12 ». */
const treeOf = (families: CompactFamily[], sexes: Record<number, string> = {}, count = 120) =>
  indexTree({
    importedAt: 1,
    people: Array.from({ length: count }, (_, id) => ({ id, given: `P${id}`, surname: '', sex: sexes[id] ?? (id % 2 === 0 ? 'M' : 'F') })),
    families,
  })
let nextFamily = 1000
const family = (partners: number[], children: number[] = [], more: Partial<CompactFamily> = {}): CompactFamily => ({ id: nextFamily++, partners, children, ...more })

const say = (families: CompactFamily[], first: number, second: number, sexes?: Record<number, string>) => {
  const tree = treeOf(families, sexes)
  return relationshipSentence(tree, first, second, relationshipBetween(tree, first, second))
}
const label = (families: CompactFamily[], first: number, second: number, sexes?: Record<number, string>) => {
  const tree = treeOf(families, sexes)
  return relationshipLabel(tree, first, relationshipBetween(tree, first, second))
}

/**
 * Le couple 2 et 3 a deux enfants, 10 et 20. Leurs lignées descendent de mère en fils :
 * 10, 12, 14, 16, 18 d'un côté, 20, 22, 24, 26, 28 de l'autre.
 */
const lineages = [
  family([2, 3], [10, 20]), family([10, 41], [12]), family([12, 43], [14]), family([14, 45], [16]), family([16, 47], [18]),
  family([20, 51], [22]), family([22, 53], [24]), family([24, 55], [26]), family([26, 57], [28]),
]

describe('termes de parenté', () => {
  it('nomme la ligne directe dans les deux sens', () => {
    expect(['10', '12', '14', '16'].map((id) => label(lineages, 2, Number(id)))).toEqual(['Père', 'Grand-père', 'Arrière-grand-père', 'Arrière-arrière-grand-père'])
    expect(['10', '12', '14'].map((id) => label(lineages, Number(id), 3))).toEqual(['Fils', 'Petit-fils', 'Arrière-petit-fils'])
    expect(label(lineages, 3, 12)).toBe('Grand-mère')
  })

  it('nomme les frères, oncles et neveux', () => {
    expect(label(lineages, 10, 20)).toBe('Frère')
    expect([22, 24, 26].map((id) => label(lineages, 10, id))).toEqual(['Oncle', 'Grand-oncle', 'Arrière-grand-oncle'])
    expect([12, 14, 16].map((id) => label(lineages, id, 20))).toEqual(['Neveu', 'Petit-neveu', 'Arrière-petit-neveu'])
    expect([12, 14, 16].map((id) => label(lineages, id, 20, { 12: 'F', 14: 'F', 16: 'U' }))).toEqual(['Nièce', 'Petite-nièce', 'Arrière-petit-neveu ou arrière-petite-nièce'])
  })

  it('nomme les cousins, sans terme ambigu quand les générations diffèrent', () => {
    expect([[12, 22], [14, 24], [16, 26], [18, 28]].map(([a, b]) => label(lineages, a!, b!))).toEqual([
      'Cousin germain', 'Cousin issu de germain', 'Cousin issu d’issu de germain', 'Cousin éloigné',
    ])
    expect(label(lineages, 12, 24)).toBe('Oncle à la mode de Bretagne')
    expect(label(lineages, 24, 12)).toBe('Neveu à la mode de Bretagne')
    expect(label(lineages, 12, 26)).toBe('Grand-oncle à la mode de Bretagne')
    expect(label(lineages, 14, 26)).toBe('Cousin éloigné')
    expect(label(lineages, 12, 22, { 12: 'U' })).toBe('Cousin germain ou cousine germaine')
  })

  it('répond par une phrase', () => {
    expect(say(lineages, 14, 24)).toBe('P14 est le cousin issu de germain de P24, par P2 et P3.')
    expect(say(lineages, 10, 22)).toBe('P10 est l’oncle de P22, par P2 et P3.')
    expect(say(lineages, 2, 12)).toBe('P2 est le grand-père de P12.')
    expect(say(lineages, 12, 22, { 12: 'U' })).toBe('P12 est le cousin germain ou la cousine germaine de P22, par P2 et P3.')
    expect(say(lineages, 12, 12)).toBe('C’est la même personne.')
    expect(say(lineages, 12, 99)).toBe('Aucun lien connu entre P12 et P99, ni par le sang, ni par un mariage.')
  })
})

describe('degrés', () => {
  const degrees = (first: number, second: number) => {
    const link = bloodLinks(treeOf(lineages), first, second).links[0]!
    return [civilDegree(link), canonicalDegree(link), formatCivil(link), formatCanonical(link)]
  }
  it('compte les deux lignées en droit civil, la plus longue ou les deux en droit canonique', () => {
    expect(degrees(10, 2)).toEqual([1, [1], '1er degré', '1er degré'])
    expect(degrees(14, 2)).toEqual([3, [3], '3e degré', '3e degré'])
    expect(degrees(10, 20)).toEqual([2, [1], '2e degré', '1er degré'])
    expect(degrees(10, 22)).toEqual([3, [1, 2], '3e degré', 'du 1er au 2e degré'])
    expect(degrees(12, 22)).toEqual([4, [2], '4e degré', '2e degré'])
    expect(degrees(24, 12)).toEqual([5, [2, 3], '5e degré', 'du 2e au 3e degré'])
  })
})

describe('liens multiples', () => {
  it('liste chaque chemin une fois, du plus proche au plus lointain', () => {
    // 1 et 9 sont frère et sœur par la mère, et leurs pères sont cousins germains.
    const families = [family([4, 5], [6, 8]), family([6, 15], [16]), family([8, 17], [18]), family([16, 21], [1]), family([18, 21], [9])]
    const { links, isCut } = bloodLinks(treeOf(families), 1, 9)
    expect(isCut).toBe(false)
    expect(links).toEqual([
      { up: [1], down: [9], ancestors: [21], isHalf: true, kind: 'known' },
      { up: [1, 16, 6], down: [9, 18, 8], ancestors: [4, 5], isHalf: false, kind: 'known' },
    ])
  })

  it('distingue les doubles cousins germains', () => {
    // Deux frères ont épousé deux sœurs.
    const families = [family([2, 3], [10, 12]), family([4, 5], [11, 13]), family([10, 11], [20]), family([12, 13], [22])]
    expect(bloodLinks(treeOf(families), 20, 22).links.map(({ ancestors }) => ancestors)).toEqual([[2, 3], [4, 5]])
  })

  it('ne répète pas un lien au-dessus de l’ancêtre commun le plus proche', () => {
    const { links } = bloodLinks(treeOf([...lineages, family([60, 61], [2]), family([62, 63], [3])]), 12, 22)
    expect(links).toHaveLength(1)
  })

  it('donne les mêmes liens dans l’autre sens', () => {
    const tree = treeOf(lineages)
    expect(bloodLinks(tree, 24, 12).links).toEqual(bloodLinks(tree, 12, 24).links.map((link) => ({ ...link, up: link.down, down: link.up })))
  })

  it('signale un couple entre parents de sang', () => {
    const union = family([12, 22], [], { married: '1850' })
    expect(relationshipBetween(treeOf([...lineages, union], { 22: 'F' }), 12, 22)).toMatchObject({ type: 'blood', couple: union })
  })
})

describe('demi-parenté et parents inconnus', () => {
  const half = [family([2, 3], [10]), family([2, 5], [20]), family([10, 41], [12]), family([20, 43], [22])]
  it('indique les unions différentes', () => {
    expect(say(half, 10, 20)).toBe('P10 est le demi-frère de P20, par P2.')
    expect(say(half, 12, 22)).toBe('P12 est le cousin germain de P22 en demi-parenté, par P2.')
  })

  it('ne parle pas de demi-parenté pour une même union, même incomplète', () => {
    expect(say([family([2], [10, 20])], 10, 20)).toBe('P10 est le frère de P20, par P2.')
    expect(say([family([], [10, 20])], 10, 20)).toBe('P10 est le frère de P20, parents inconnus.')
  })

  it('reconnaît le même couple décrit deux fois', () => {
    const { links } = bloodLinks(treeOf([family([2, 3], [10]), family([3, 2], [20])]), 10, 20)
    expect(links).toMatchObject([{ isHalf: false, ancestors: [2, 3] }])
  })
})

describe('filiations peu sûres', () => {
  it('suit une adoption et le dit', () => {
    const adoption = [family([2, 3], [10], { pedigrees: { 10: 'ADOPTED' } })]
    expect(say(adoption, 2, 10)).toBe('P2 est le père de P10 par adoption.')
    expect(say(adoption, 10, 2)).toBe('P10 est le fils de P2 par adoption.')
  })

  it('ne dit pas la mère adoptive quand seul son mari adopte', () => {
    const alone = [family([2, 3], [10], { pedigrees: { 10: 'ADOPTED' }, adopters: { 10: [2] } })]
    expect(say(alone, 2, 10)).toBe('P2 est le père de P10 par adoption.')
    expect(say(alone, 3, 10)).toBe('P3 est la mère de P10.')
  })

  it('garde le lien de naissance à côté de l’adoption', () => {
    // 10 est adopté par son oncle 20.
    const families = [family([2, 3], [8, 20]), family([8, 9], [10], { pedigrees: { 10: 'BIRTH' } }), family([20, 21], [10], { pedigrees: { 10: 'ADOPTED' } })]
    expect(bloodLinks(treeOf(families), 10, 20).links.map(({ kind, up, down }) => [kind, up.length, down.length])).toEqual([['adoptive', 1, 0], ['known', 2, 1]])
  })

  it('signale un chemin quand le fichier donne plusieurs filiations possibles', () => {
    const families = [family([2, 3], [10]), family([4, 5], [10])]
    expect(bloodLinks(treeOf(families), 10, 2).links).toMatchObject([{ kind: 'possible' }])
    expect(bloodLinks(treeOf(families), 10, 4).links).toMatchObject([{ kind: 'possible' }])
  })

  it('préfère la filiation sûre à égalité de distance', () => {
    const families = [family([2, 3], [10], { pedigrees: { 10: 'ADOPTED' } }), family([2, 5], [10])]
    expect(bloodLinks(treeOf(families), 10, 2).links).toMatchObject([{ kind: 'known' }])
  })
})

describe('liens par mariage', () => {
  /** 2 et 3 ont 10 et 20. 10 a épousé 11, fille de 30 et 31, sœur de 13. */
  const inLaws = [family([2, 3], [10, 20]), family([10, 11], [12], { married: '1850' }), family([30, 31], [11, 13]), family([20, 21])]
  it('nomme les conjoints, mariés ou non', () => {
    expect(say(inLaws, 10, 11)).toBe('P10 est le mari de P11.')
    expect(say(inLaws, 11, 10)).toBe('P11 est la femme de P10.')
    expect(say(inLaws, 21, 20)).toBe('P21 est la conjointe de P20.')
  })

  it('nomme la belle-famille', () => {
    expect(say(inLaws, 10, 30)).toBe('P10 est le gendre de P30, comme mari de P11.')
    expect(say(inLaws, 31, 10)).toBe('P31 est la belle-mère de P10, mari de P11.')
    expect(say(inLaws, 13, 10)).toBe('P13 est la belle-sœur de P10, mari de P11.')
    expect(say(inLaws, 21, 10)).toBe('P21 est la belle-sœur de P10, comme conjointe de P20.')
    expect(say(inLaws, 21, 12)).toBe('P21 est la tante par alliance de P12, comme conjointe de P20.')
  })

  it('distingue beau-père par mariage et beau-fils', () => {
    const step = [family([2, 3], [10]), family([4, 3])]
    expect(label(step, 4, 10)).toBe('Beau-père')
    expect(label(step, 10, 4)).toBe('Beau-fils')
  })

  it('décrit un lien sans mot français par le couple qui le crée', () => {
    expect(label(inLaws, 20, 13)).toBeUndefined()
    expect(say(inLaws, 20, 13)).toBe('P20 et P13 sont liés par alliance : P10, frère de P20, et P11, sœur de P13, ont formé un couple.')
  })

  it('préfère un lien de sang, même lointain, et ne suit qu’un seul mariage', () => {
    expect(relationshipBetween(treeOf([...lineages, family([18, 101]), family([100, 101], [28])]), 18, 28).type).toBe('blood')
    expect(relationshipBetween(treeOf(inLaws), 21, 13).type).toBe('none')
  })
})

describe('arbres difficiles', () => {
  it('s’arrête sur une boucle', () => {
    const loop = [family([2, 3], [10]), family([10, 11], [2]), family([10, 13], [20])]
    expect(label(loop, 10, 20)).toBe('Père')
    expect(relationshipBetween(treeOf([family([2, 3], [2])]), 2, 3).type).toBe('blood')
  })

  it('reste borné quand les mêmes couples reviennent sans cesse', () => {
    const inbred = Array.from({ length: 50 }, (_, index) => family([2 * index + 2, 2 * index + 3], index === 0 ? [0, 1] : [2 * index, 2 * index + 1]))
    const start = performance.now()
    const { links, isCut } = bloodLinks(treeOf(inbred), 0, 1)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(links[0]).toMatchObject({ up: [0], down: [1], ancestors: [2, 3] })
    expect(links.length).toBeLessThanOrEqual(MAX_LINKS)
    expect(isCut).toBe(true)
  })

  it('ignore une personne absente de l’arbre', () => {
    expect(relationshipBetween(treeOf(lineages), 10, 5000).type).toBe('none')
  })
})
