import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { TestServer } from './server.ts'

/** Claude Code, branché sur l'application sans passer par le réseau. `clients` : à fermer à la fin du test. */
export async function connectClaude(server: Pick<TestServer, 'app'>, clients: Client[], token: string, base = 'http://localhost') {
  const client = new Client({ name: 'essai', version: '1' })
  clients.push(client)
  const transport = new StreamableHTTPClientTransport(new URL('/api/mcp', base), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (url, init) => server.app.request(String(url), init as RequestInit),
  })
  await client.connect(transport)
  const ask = async (name: string, input: Record<string, unknown> = {}) => {
    const { content, isError } = await client.callTool({ name, arguments: input })
    const [first] = content as { type: string; text: string }[]
    return { isError: isError === true, text: first!.text, value: isError ? undefined : JSON.parse(first!.text) }
  }
  return { client, ask }
}
