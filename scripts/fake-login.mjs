// Stands in for Google and GitHub in development and tests: anyone can be anyone. Needs nothing installed.
//   node scripts/fake-login.mjs
// The backend uses it when started with SPRING_PROFILES_ACTIVE=fake-login.
import { createServer } from 'node:http'

const PORT = 9000

const escape = (text) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)

/** The profile in the shape each provider uses. The email doubles as the id, so the same one is the same person. */
const profiles = {
  google: (name, email) => ({ sub: email, name, email, email_verified: true }),
  github: (name, email) => ({ id: email, login: name, name, emails: [{ email, primary: true, verified: true }] })
}

function page(provider, query) {
  const cancel = back(query, { error: 'access_denied' })
  return `<!doctype html>
<html lang="en">
  <title>Fake login</title>
  <style>body { font: 16px system-ui; max-width: 20rem; margin: 4rem auto } input { display: block; margin: 0 0 1rem }</style>
  <h1>Not really ${provider === 'google' ? 'Google' : 'GitHub'}</h1>
  <form action="/${provider}/approve">
    <input type="hidden" name="redirect_uri" value="${escape(query.get('redirect_uri') ?? '')}">
    <input type="hidden" name="state" value="${escape(query.get('state') ?? '')}">
    <label>Name <input name="name" value="Ada" required></label>
    <label>Email <input name="email" type="email" value="ada@example.com" required></label>
    <button>Continue</button>
    <a href="${escape(cancel)}">Cancel</a>
  </form>
</html>`
}

/** Where the provider sends people when they are done. */
function back(query, result) {
  const url = new URL(query.get('redirect_uri'))
  for (const [name, value] of Object.entries({ ...result, state: query.get('state') }))
    url.searchParams.set(name, value)
  return url.href
}

async function answer(request, response) {
  const { pathname, searchParams: query } = new URL(request.url, `http://localhost:${PORT}`)
  const json = (value) => response.setHeader('Content-Type', 'application/json').end(JSON.stringify(value))
  // The code is the profile itself, and so is the token given for it, so there is nothing to remember.
  const profile = () => JSON.parse(Buffer.from(request.headers.authorization.split(' ')[1], 'base64url'))
  const [, provider, action] = pathname.split('/')

  if (pathname === '/') return response.end('Ready')
  if (pathname === '/token') {
    let form = ''
    for await (const chunk of request) form += chunk
    return json({ access_token: new URLSearchParams(form).get('code'), token_type: 'bearer' })
  }
  if (!Object.hasOwn(profiles, provider)) return response.writeHead(404).end()
  if (pathname === '/github/user/emails') return json(profile().emails)
  if (action === 'user') return json(profile())
  if (action === 'approve') {
    const code = Buffer.from(JSON.stringify(profiles[provider](query.get('name'), query.get('email'))))
    return response.writeHead(302, { Location: back(query, { code: code.toString('base64url') }) }).end()
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8').end(page(provider, query))
}

// Only reachable from this computer.
createServer((request, response) => {
  answer(request, response).catch((error) => response.writeHead(400).end(String(error)))
}).listen(PORT, '127.0.0.1', () => console.log(`Fake login on http://localhost:${PORT}`))
