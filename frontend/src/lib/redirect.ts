/** Reads `?redirect=`, ignoring anything that would leave this site. */
export function redirectSearch(search: Record<string, unknown>): { redirect?: string } {
  const { redirect } = search
  if (typeof redirect !== 'string' || !redirect.startsWith('/')) return {}
  // Browsers also treat "//evil.com" and "/\evil.com" as other sites, so let the URL parser decide.
  const { origin } = window.location
  return URL.canParse(redirect, origin) && new URL(redirect, origin).origin === origin ? { redirect } : {}
}

/** For the log in and sign up pages, where the server also says `?error=` when it didn't work. */
export function signInSearch(search: Record<string, unknown>): { redirect?: string; error?: string } {
  const { error } = search
  return { ...redirectSearch(search), ...(typeof error === 'string' && { error }) }
}
