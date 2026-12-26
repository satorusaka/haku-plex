import type { RuntimeContext, RuntimeSignIn } from 'haku-sdk/runtime'

type Settings = { address: string }
type Context = RuntimeContext<Settings>
type Pin = { id: number; code: string; expiresIn: number; authToken: string | null }

/** Asks plex.tv. It knows an app by an ID the app makes up, and lists it by its name on the account's devices. */
async function plex(ctx: Context, path: string, method = 'GET', signedIn = false) {
  let id = await ctx.store.get<string>('clientId')
  if (!id) await ctx.store.set('clientId', id = `haku-${crypto.randomUUID()}`)
  return ctx.fetch(`https://plex.tv/api/v2${path}`, {
    method, headers: { accept: 'application/json', 'x-plex-product': 'Haku', 'x-plex-client-identifier': id, ...(signedIn ? { 'x-plex-token': ctx.secret('oauth') } : {}) },
  })
}

/** Plex's code sign-in: a PIN that turns into a token once the Owner enters it at plex.tv/link. */
export const signIn: RuntimeSignIn<Settings> = {
  async start(ctx) {
    const response = await plex(ctx, '/pins', 'POST')
    if (!response.ok) throw new Error(`plex.tv answered ${response.status}.`)
    const { id, code, expiresIn } = await response.json<Pin>()
    return { code, url: 'https://plex.tv/link', completeUrl: `https://www.plex.tv/link/?pin=${code}`, expiresSeconds: expiresIn, pollSeconds: 3, state: id }
  },
  async poll(ctx, id: number) {
    const response = await plex(ctx, `/pins/${id}`)
    if (response.status === 404) return 'expired'
    // plex.tv may be busy for a moment. The code runs out by itself.
    if (!response.ok) return 'waiting'
    const { authToken } = await response.json<Pin>()
    return authToken ? { token: authToken } : 'waiting'
  },
  async end(ctx) { await plex(ctx, '/users/signout', 'DELETE', true) },
}

/** Whether Plex says the token is over. Not when plex.tv can't be asked. */
export const signInIsOver = async (ctx: Context) => (await plex(ctx, '/user', 'GET', true).catch(() => undefined))?.status === 401
