import { describe, expect, it } from 'vitest'
import { isNoJob, jobsIn, labelOf } from './jobs.ts'

const keys = (text: string) => jobsIn(text).map(({ key }) => key)

describe('regroupement des métiers', () => {
  it.each([
    ['journalier', 'journalière'], ['Cultivateur', 'cultivatrice'], ['fileur', 'FILEUSE'], ['boulanger', 'boulangère'], ['couturier', 'Couturière'],
    ['épicier', 'Epicière'], ['marchand de vin', 'marchande de vin'], ['instituteur', 'institutrice'], ['employé de commerce', 'employée de commerce'],
    ['gardien', 'gardienne'], ['vigneron', 'vigneronne'], ['paysan', 'paysanne'], ['maître d’école', 'maîtresse d\'école'], ['ouvrier agricole', 'ouvrière agricole'],
    ['marchand fruitier', 'marchande fruitière'], ['journalier', 'Journaliers'], ['cultivateur', 'ancien cultivateur'], ['instituteur', 'ancienne institutrice'],
    ['cuisinier', 'Cuisinier, engagé au service de Paul Fictif'], ['domestique', 'domestique chez Paul Fictif'], ['tisserand', 'tisserand (à domicile)'],
    ['maçon', 'maçon à Testigny'], ['serveur', 'serveuse'], ['religieux', 'religieuse'], ['garçon de ferme', 'garçon de  ferme'],
  ])('« %s » et « %s » comptent ensemble', (one, other) => {
    expect(keys(other)).toEqual(keys(one))
    expect(keys(one)).toHaveLength(1)
  })

  it.each([
    ['cultivateur', 'laboureur'], ['employé', 'employé de commerce'], ['maçon', 'entrepreneur de maçonnerie'], ['garde', 'garde champêtre'],
    ['commis', 'commissaire'], ['marchand de vin', 'marchand de bois'], ['sage-femme', 'femme de chambre'],
  ])('« %s » et « %s » restent distincts', (one, other) => expect(keys(one)).not.toEqual(keys(other)))

  it('un mot au masculin qui finit par « s » reste entier', () => expect(keys('commis')).toEqual(['commis']))

  it('sépare plusieurs métiers écrits ensemble', () => {
    expect(keys('laboureur, marchand de bois')).toEqual(['laboureur', 'marchand de bois'])
    expect(keys('Cultivatrice et aubergiste')).toEqual(['cultivateur', 'aubergiste'])
    expect(keys('tisserand puis journalier ; maire')).toEqual(['tisserand', 'journalier', 'maire'])
    expect(keys('fileuse / fileur')).toEqual(['fileur'])
  })

  it('ne coupe pas « et » au milieu d’un même métier', () => {
    expect(keys('garde des eaux et forêts')).toEqual(['garde des eaux et forets'])
    expect(keys('marchand de vins et liqueurs')).toHaveLength(1)
  })

  it('reconnaît l’absence de métier', () => {
    for (const text of ['Sans profession', 'sans état', 'néant', 'Sans', 'sans prof.', 's.p.', 'aucune', 'sans emploi']) {
      expect([text, isNoJob(text), keys(text)]).toEqual([text, true, []])
    }
    expect(isNoJob('sans profession, cultivatrice')).toBe(false)
    expect(keys('sans profession, cultivatrice')).toEqual(['cultivateur'])
    expect(keys(' - ')).toEqual([])
  })
})

describe('nom affiché d’un métier', () => {
  const label = (...texts: string[]) => {
    const jobs = texts.flatMap(jobsIn)
    expect(new Set(jobs.map(({ key }) => key)).size).toBe(1)
    return labelOf(jobs)
  }
  it('est un mot du fichier, au masculin s’il s’y trouve', () => {
    expect(label('journalière', 'journalière', 'journalier')).toBe('Journalier')
    expect(label('lingère', 'Lingère')).toBe('Lingère')
  })
  it('préfère l’écriture la plus fréquente, puis celle qui a ses accents', () => {
    expect(label('epicier', 'Épicier')).toBe('Épicier')
    expect(label('CORDONNIER', 'cordonnier')).toBe('Cordonnier')
    expect(label('marchand de Bois', 'marchand de bois', 'marchand de bois')).toBe('Marchand de bois')
  })
})
