/**
 * Famille fictive : Jean, fils de Luc Naissant et d'Anne Fictif, est adopté par Paul Adoptant, le second mari de sa mère.
 * « couple » : il entre dans la famille de Paul et d'Anne, où seul Paul adopte. « alone » : Paul a sa propre famille avec lui.
 * « before » : rien n'est encore dit de l'adoption.
 */
export function adoption(kind: 'couple' | 'alone' | 'before'): string[] {
  const home = kind === 'alone' ? '@F3@' : '@F2@'
  const isAdopted = kind !== 'before'
  return [
    '0 @I1@ INDI', '1 NAME Luc /Naissant/', '1 SEX M', '1 BIRT', '2 DATE 1800', '1 DEAT', '2 DATE 1829', '1 FAMS @F1@',
    '0 @I2@ INDI', '1 NAME Anne /Fictif/', '1 SEX F', '1 BIRT', '2 DATE 1802', '1 DEAT', '2 DATE 1870', '1 FAMS @F1@', '1 FAMS @F2@',
    '0 @I3@ INDI', '1 NAME Paul /Adoptant/', '1 SEX M', '1 BIRT', '2 DATE 1801', '1 DEAT', '2 DATE 1871', '1 FAMS @F2@', ...(kind === 'alone' ? ['1 FAMS @F3@'] : []),
    '0 @I4@ INDI', '1 NAME Jean /Naissant/', '2 GIVN Jean', '2 SURN Naissant', ...(isAdopted ? ['2 TYPE BIRTH', '1 NAME Jean /Adoptant/', '2 GIVN Jean', '2 SURN Adoptant', '2 TYPE OTHER', '3 PHRASE Nom d’adoption', '2 SOUR @S1@'] : []),
    '1 SEX M', '1 BIRT', '2 DATE 1825', '1 DEAT', '2 DATE 1890',
    ...(isAdopted ? ['1 ADOP', '2 TYPE simple', '2 DATE 3 MAY 1835', '2 PLAC Testigny', `2 FAMC ${home}`, '3 ADOP HUSB', '2 SOUR @S1@', '3 QUAY 3', '2 NOTE Jugement fictif'] : []),
    '1 FAMC @F1@', '2 PEDI BIRTH', ...(isAdopted ? [`1 FAMC ${home}`, '2 PEDI ADOPTED'] : []),
    '0 @I5@ INDI', '1 NAME Rose /Naissant/', '1 SEX F', '1 BIRT', '2 DATE 1827', '1 DEAT', '2 DATE 1891', '1 FAMC @F1@',
    '0 @I6@ INDI', '1 NAME Zoé /Adoptant/', '1 SEX F', '1 BIRT', '2 DATE 1833', '1 DEAT', '2 DATE 1899', '1 FAMC @F2@',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I4@', '1 CHIL @I5@', '1 MARR', '2 DATE 1824',
    '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I2@', ...(kind === 'couple' ? ['1 CHIL @I4@'] : []), '1 CHIL @I6@', '1 MARR', '2 DATE 1832',
    ...(kind === 'alone' ? ['0 @F3@ FAM', '1 HUSB @I3@', '1 CHIL @I4@'] : []),
    '0 @S1@ SOUR', '1 TITL Jugement fictif',
  ]
}
