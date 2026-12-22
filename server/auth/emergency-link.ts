// À lancer sur le serveur : affiche un lien à usage unique pour se connecter sans Google.
import { readConfig } from '../config.ts'
import { connect } from '../db/database.ts'
import { createEmergencyLink, EMERGENCY_MINUTES } from './emergency.ts'

const { access, dataDir } = readConfig(process.env)
if (access.mode === 'local') {
  console.error('Inutile ici : sans connexion Google, l’application s’ouvre directement.')
  process.exit(1)
}
const db = connect(dataDir, { busyTimeout: 60_000 })
const link = createEmergencyLink(db, access.publicUrl)
db.$client.close()
console.log(`Lien de secours, valable ${EMERGENCY_MINUTES} minutes et une seule fois :\n\n${link}\n`)
