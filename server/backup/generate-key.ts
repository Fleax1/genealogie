// À lancer une fois, sur l'ordinateur du propriétaire : crée la paire de clés des sauvegardes.
import { generateKeys } from './keys.ts'

const { publicKey, privateKey } = await generateKeys()
console.log(`Clé PUBLIQUE, à saisir dans Coolify (BACKUP_PUBLIC_KEY) :

${publicKey}

Clé PRIVÉE, à enregistrer tout de suite dans ton gestionnaire de mots de passe, et nulle part ailleurs :

${privateKey}

Sans la clé privée, aucune sauvegarde ne peut être relue. Elle n’est enregistrée nulle part : ferme cette fenêtre après l’avoir copiée.`)
