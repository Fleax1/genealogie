/** Mots français des valeurs GEDCOM affichées. Une valeur inconnue s'affiche telle quelle. */

const EVENTS: Record<string, string> = {
  ADOP: 'Adoption', ANUL: 'Annulation du mariage', BAPM: 'Baptême', BARM: 'Bar-mitsva', BASM: 'Bat-mitsva', BIRT: 'Naissance',
  BLES: 'Bénédiction', BURI: 'Inhumation', CAST: 'Caste', CENS: 'Recensement', CHR: 'Baptême', CHRA: 'Baptême à l’âge adulte',
  CONF: 'Confirmation', CREM: 'Crémation', DEAT: 'Décès', DIV: 'Divorce', DIVF: 'Demande de divorce', DSCR: 'Description physique',
  EDUC: 'Études', EMIG: 'Émigration', ENGA: 'Fiançailles', EVEN: 'Événement', FACT: 'Information', FCOM: 'Première communion',
  GRAD: 'Diplôme', IDNO: 'Numéro d’identité', IMMI: 'Immigration', MARB: 'Publication des bans', MARC: 'Contrat de mariage',
  MARL: 'Autorisation de mariage', MARR: 'Mariage', MARS: 'Convention matrimoniale', NATI: 'Nationalité ou origine',
  NATU: 'Naturalisation', NCHI: 'Nombre d’enfants', NMR: 'Nombre de mariages', OCCU: 'Profession', ORDN: 'Ordination',
  PROB: 'Homologation du testament', PROP: 'Biens', RELI: 'Religion', RESI: 'Résidence', RETI: 'Retraite',
  SSN: 'Numéro de sécurité sociale', TITL: 'Titre', WILL: 'Testament',
}
export const eventLabel = (tag: string) => EVENTS[tag] ?? tag

const ROLES: Record<string, string> = {
  CHIL: 'Enfant', CLERGY: 'Prêtre ou pasteur', FATH: 'Père', FRIEND: 'Ami ou amie', GODP: 'Parrain ou marraine', HUSB: 'Époux',
  MOTH: 'Mère', MULTIPLE: 'Plusieurs rôles', NGHBR: 'Voisin ou voisine', OFFICIATOR: 'Officiant', OTHER: 'Autre rôle', PARENT: 'Parent',
  SPOU: 'Conjoint', WIFE: 'Épouse', WITN: 'Témoin',
}
/** Le mot du fichier, « marraine » par exemple, est plus précis que le rôle de la norme. */
export function roleLabel(role: string, phrase?: string): string {
  if (phrase) return phrase.charAt(0).toUpperCase() + phrase.slice(1)
  return ROLES[role] ?? role
}

const NAME_TYPES: Record<string, string> = {
  AKA: 'Dit', BIRTH: 'Nom de naissance', IMMIGRANT: 'Nom d’immigration', MAIDEN: 'Nom de jeune fille', MARRIED: 'Nom marital',
  PROFESSIONAL: 'Nom de métier', ADOPTION: 'Nom d’adoption', OTHER: 'Autre nom',
}
/** `phrase` : le mot du fichier, pour une sorte que la norme n'a pas. */
export function nameTypeLabel(type: string | undefined, phrase?: string): string {
  if (type === 'OTHER' && phrase) return phrase.charAt(0).toUpperCase() + phrase.slice(1)
  return type === undefined ? 'Autre nom' : (NAME_TYPES[type] ?? type)
}

const QUALITIES: Record<string, string> = {
  0: 'Preuve peu fiable', 1: 'Preuve douteuse', 2: 'Preuve indirecte', 3: 'Preuve directe',
}
export const qualityLabel = (quality: string): string | undefined => QUALITIES[quality]
const CONFIDENCES: Record<string, string> = { 0: 'Hypothèse', 1: 'Douteux', 2: 'Déduction', 3: 'Prouvé' }
/** Le même niveau, en un mot, pour l'information que la source appuie. */
export const confidenceLabel = (quality: string): string | undefined => CONFIDENCES[quality]
/** « en vie » ou « décédé », comme le dit un acte. */
export const lifeLabel = (life: 'alive' | 'dead') => (life === 'alive' ? 'en vie' : 'décédé')

const PEDIGREES: Record<string, string> = {
  ADOPTED: 'par adoption', FOSTER: 'famille d’accueil', SEALING: 'par scellement', RECOGNIZED: 'filiation reconnue', CHALLENGED: 'filiation incertaine', OTHER: 'autre filiation',
}
/** Rien pour BIRTH : la norme précise qu'il ne garantit pas un lien biologique. */
export const pedigreeLabel = (pedigree: string | undefined): string | undefined =>
  pedigree === undefined || pedigree === 'BIRTH' ? undefined : (PEDIGREES[pedigree] ?? pedigree)

const ADOPTERS: Record<string, string> = { HUSB: 'par le père adoptif', WIFE: 'par la mère adoptive', BOTH: 'par les deux parents adoptifs' }
/** Qui adopte, quand on ne peut nommer personne. */
export const adoptersLabel = (by: string): string | undefined => ADOPTERS[by]

const SEX_LABELS: Record<string, string> = { M: 'Homme', F: 'Femme', X: 'Autre', U: 'Inconnu' }
export const sexLabel = (sex: string): string => SEX_LABELS[sex] ?? (sex === '' ? 'Non précisé' : sex)
