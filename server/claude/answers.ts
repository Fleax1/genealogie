/** Erreur à montrer à Claude. Les autres ne lui disent rien de plus que leur existence. */
export class ToolError extends Error {}

export function answer(read: () => unknown) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(read()) }] }
  } catch (error) {
    return refusal(error)
  }
}
export function refusal(error: unknown) {
  if (!(error instanceof ToolError)) console.error(`Question de Claude sans réponse : ${error instanceof Error ? error.name : 'erreur'}`)
  const text = error instanceof ToolError ? error.message : 'L’application n’a pas pu répondre. Réessaie dans un moment.'
  return { content: [{ type: 'text' as const, text }], isError: true }
}
