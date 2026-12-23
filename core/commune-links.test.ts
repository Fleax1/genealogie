import { describe, expect, it } from 'vitest'
import { siteOf } from './archive-sites.ts'
import { communeLink } from './commune-links.ts'

/** Ce que l'adresse demande au site, déchiffré. */
const asked = (key: string, commune: string) => {
  const link = communeLink(key, commune)
  return link?.url && [...new URL(link.url).searchParams].filter(([name]) => /commune|GeographicName/.test(name)).map(([, value]) => value)
}

describe('lien direct vers les registres d’une commune', () => {
  it('écrit le nom comme le site de la commune l’écrit', () => {
    expect(asked('FR-27', 'Louviers')).toEqual(['Louviers (Eure, France)'])
    expect(asked('FR-68', 'Bergholtzzell')).toEqual(['Bergholtz-Zell'])
    expect(asked('FR-68', 'Chavannes-sur-l’Étang')).toEqual(["Chavannes-sur-l'Etang"])
    expect(asked('FR-974', 'Saint-Pierre')).toEqual(['SAINT-PIERRE'])
  })

  it('ne s’arrête pas à un article en plus ou en moins', () => {
    expect(asked('FR-974', 'Les Trois-Bassins')).toEqual(['TROIS-BASSINS'])
    expect(asked('FR-974', 'L’Étang-Salé')).toEqual(["L'ETANG-SALE"])
    expect(asked('FR-27', 'Barre-en-Ouche')).toEqual(['La Barre-en-Ouche (Eure, France)'])
    // Le site connaît les deux écritures : la bonne suffit.
    expect(asked('FR-27', 'Les Andelys')).toEqual(['Les Andelys (Eure, France)'])
  })

  it('demande ensemble les écritures d’une même commune, que le site range à part', () => {
    expect(asked('FR-68', 'Bréchaumont')).toEqual(['Brechaumont', 'Bréchaumont'])
    expect(asked('FR-27', 'Bourgtheroulde')).toEqual(['Bourgtheroulde (ancienne commune) (Eure, France)', 'Bourgtheroulde (Eure, France)'])
    expect(asked('FR-974', 'Saint-Denis')).toEqual(['SAINT-DENIS', 'SAINT-DENIS (HOPITAL)'])
    expect(asked('DZ', 'Boghari')).toEqual(['BOGHARI', 'BOGHARI CM', 'BOGHARI CPE'])
  })

  it('dit qu’une commune n’est pas dans la liste du site, sans inventer de lien', () => {
    expect(communeLink('FR-27', 'Mesnils-sur-Iton')).toEqual({ isUnlisted: true })
    expect(communeLink('FR-974', 'Villefictive')).toEqual({ isUnlisted: true })
  })

  it('suit la forme d’adresse de la Seine-Maritime', () => {
    expect(communeLink('FR-76', 'Rouen')!.url).toBe('https://www.archivesdepartementales76.net/archive/resultats/etatcivil/n:113?RECH_commune=Rouen&arcfacfull=RECH_S&type=etatcivil')
    expect(asked('FR-76', 'Saint-Étienne-du-Rouvray')).toEqual(['Saint-Étienne-du-Rouvray'])
    expect(asked('FR-76', 'Criquetot-l’Esneval')).toEqual(["Criquetot-l'Esneval"])
    // Ce site met l'article à la fin.
    for (const [name, written] of [['Le Havre', 'Havre (Le)'], ['La Mailleraye', 'Mailleraye (La)'], ['Les Loges', 'Loges (Les)']] as const) expect(asked('FR-76', name)).toEqual([written])
  })

  it('ne donne rien pour un site sans lien direct connu, ou sans commune', () => {
    expect(communeLink('FR-88', 'Épinal')).toBeUndefined()
    expect(communeLink('PL', 'Varsovie')).toBeUndefined()
    expect(communeLink('FR-76', '')).toBeUndefined()
  })

  it('reste sur le site officiel', () => {
    for (const [key, commune] of [['FR-27', 'Louviers'], ['FR-68', 'Colmar'], ['FR-76', 'Rouen'], ['FR-974', 'Saint-Pierre'], ['MG', 'Tananarive']] as const) {
      expect(new URL(communeLink(key, commune)!.url!).host, key).toBe(new URL(siteOf(key)!.registers!).host)
    }
  })
})
