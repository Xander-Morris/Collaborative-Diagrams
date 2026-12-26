export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function csrfToken(): string | undefined {
  return document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
    ?.slice('XSRF-TOKEN='.length)
}

/** A file is sent as it is, and anything else as JSON. */
type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal }

export async function api<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const isFile = body instanceof Blob
  if (body !== undefined && !isFile) headers['Content-Type'] = 'application/json'
  const token = method === 'GET' ? undefined : csrfToken()
  if (token) headers['X-XSRF-TOKEN'] = decodeURIComponent(token)

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    signal,
    body: body === undefined || isFile ? body : JSON.stringify(body)
  })
  if (!response.ok) {
    // Errors are RFC 9457 problem documents, except when a proxy answers for the server.
    const problem: { detail?: string } | null = await response.json().catch(() => null)
    throw new ApiError(response.status, problem?.detail ?? `Request failed (${response.status})`)
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}
