// Seules fonctions hors ECMAScript permises dans core/ : elles existent à
// l'identique dans le navigateur et dans Node.
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean })
  decode(input?: Uint8Array): string
}
declare function decodeURIComponent(encoded: string): string
declare function encodeURI(uri: string): string
