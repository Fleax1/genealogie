// Seules fonctions hors ECMAScript permises dans core/ : elles existent à
// l'identique dans le navigateur et dans Node.
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean })
  decode(input?: Uint8Array): string
}
declare function decodeURIComponent(encoded: string): string
declare function encodeURI(uri: string): string
declare class URL {
  static parse(url: string): URL | null
  readonly href: string
}
declare class URLSearchParams {
  constructor(init?: string | Record<string, string>)
  get(name: string): string | null
  keys(): Iterable<string>
  toString(): string
}
