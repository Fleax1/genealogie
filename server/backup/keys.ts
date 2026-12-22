import { Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption'

/** Vrai pour une clé publique age, utilisable pour chiffrer. */
export function isPublicKey(text: string): boolean {
  try {
    new Encrypter().addRecipient(text)
    return true
  } catch {
    return false
  }
}

export async function generateKeys(): Promise<{ privateKey: string; publicKey: string }> {
  const privateKey = await generateX25519Identity()
  return { privateKey, publicKey: await identityToRecipient(privateKey) }
}
