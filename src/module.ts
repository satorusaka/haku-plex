import { defineRuntimeModule } from 'haku-sdk/runtime'
import type { RuntimeContext, RuntimeReport } from 'haku-sdk/runtime'
import { added as addedCapability, library as libraryCapability, most, unfinished as continueCapability, watching as watchingCapability } from './capabilities.ts'
import { signInIsOver } from './sign-in.ts'

export { signIn } from './sign-in.ts'

type Settings = { address: string }
type Context = RuntimeContext<Settings>
/** Plex counts playing time in milliseconds, and dates in seconds. */
type Media = {
  ratingKey: string; type: string; title?: string; year?: number; index?: number; duration?: number; viewOffset?: number
  thumb?: string; art?: string
  parentRatingKey?: string; parentTitle?: string; parentIndex?: number; parentThumb?: string
  grandparentRatingKey?: string; grandparentTitle?: string; grandparentThumb?: string; grandparentArt?: string
}
type Playing = Media & {
  sessionKey: string
  User?: { title?: string }
  Player?: { title?: string; product?: string; state?: string }
  TranscodeSession?: { videoDecision?: string; audioDecision?: string }
  /** What the player gets, so the converted size and bitrate (in kbps) while Plex converts. */
  Media?: { width?: number; height?: number; bitrate?: number }[]
}
type Container = { size?: number; totalSize?: number; Metadata?: Media[] }
type Section = { key: string; type: string }

const second = 1_000, minute = 60 * second, day = 24 * 60 * minute
/** How long an answer serves, so calls close together share one read. */
const fresh = { sessions: 10 * second, shelf: 2 * minute, library: 5 * minute, name: 5 * minute }

const serverKey = 'server'

const server = (ctx: Context) => (ctx.settings.address.includes('://') ? ctx.settings.address : `http://${ctx.settings.address}`).replace(/\/+$/, '')
const signedIn = (ctx: Context) => ({ 'x-plex-token': ctx.secret('oauth') })

/** Haku refuses a fifth request while four are on their way, so the rest wait here. */
const lanes = Array.from({ length: 4 }, () => Promise.resolve())
let lane = 0
function inTurn<T>(work: () => Promise<T>) {
  const mine = lane++ % lanes.length
  const done = lanes[mine]!.then(work)
  lanes[mine] = done.then(() => {}, () => {})
  return done
}

async function get<T = Container>(ctx: Context, path: string): Promise<T> {
  const response = await inTurn(() => ctx.fetch(`${server(ctx)}${path}`, { headers: { ...(ctx.oauth?.signedIn ? signedIn(ctx) : {}), accept: 'application/json' } }))
  if (response.status === 401) {
    // Ends the sign-in when it is over, and Studio asks for a new one. If it isn't, this server is someone else's.
    if (await signInIsOver(ctx)) await ctx.oauth!.renew()
    throw new Error('Your Plex account can’t open this server.')
  }
  const location = response.headers.location
  if (response.status >= 300 && response.status < 400 && location) {
    throw new Error(`This address forwards to another. Use ${new URL(location, server(ctx)).origin} instead.`)
  }
  const answer = response.ok ? await response.json<{ MediaContainer?: T }>().catch(() => undefined) : undefined
  if (answer?.MediaContainer) return answer.MediaContainer
  if (response.ok || response.status === 404) throw new Error('There’s no Plex at this address.')
  throw new Error(`Plex answered ${response.status}.`)
}

/** Keeps what a read found for a while, and forgets a read that failed. */
function remembered<T>(ms: number, read: (ctx: Context) => Promise<T>) {
  let kept: { at: number; value: Promise<T> } | undefined
  return {
    get(ctx: Context) {
      if (kept && ctx.now() - kept.at < ms) return kept.value
      const entry = kept = { at: ctx.now(), value: read(ctx) }
      entry.value.catch(() => { if (kept === entry) kept = undefined })
      return entry.value
    },
    forget: () => { kept = undefined },
  }
}

const isPaused = (session: Playing) => session.Player?.state === 'paused'
const personOf = (session: Playing) => cut(session.User?.title || 'Someone', 64)

const sessions = remembered(fresh.sessions, async ctx => ((await get(ctx, '/status/sessions')).Metadata as Playing[] | undefined ?? [])
  .sort((a, b) => Number(isPaused(a)) - Number(isPaused(b)) || personOf(a).localeCompare(personOf(b)) || a.sessionKey.localeCompare(b.sessionKey)))
const name = remembered(fresh.name, async ctx => cut((await get<{ friendlyName?: string }>(ctx, '/')).friendlyName || 'Plex', 64))
const unfinished = remembered(fresh.shelf, async ctx => {
  const { Hub = [] } = await get<{ Hub?: Container[] }>(ctx, `/hubs/continueWatching?count=${most.unfinished}`)
  return (Hub[0]?.Metadata ?? []).slice(0, most.unfinished)
})
/** Plex lists each new season and episode by itself, so a show's newest stands for it. */
const added = remembered(fresh.shelf, async ctx => {
  const { Metadata = [] } = await get(ctx, '/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=50')
  const seen = new Set<string>()
  return Metadata.filter(media => {
    const id = media.grandparentRatingKey ?? media.parentRatingKey ?? media.ratingKey
    return ['movie', 'show', 'season', 'episode'].includes(media.type) && !seen.has(id) && seen.add(id)
  }).slice(0, most.added)
})
/** Plex's own numbers for the kinds of things a library holds. */
const kinds = { movie: 1, show: 2, episode: 4, album: 9, song: 10 }
const library = remembered(fresh.library, async ctx => {
  const { Directory: sections = [] } = await get<{ Directory?: Section[] }>(ctx, '/library/sections')
  /** Asks for none of the things themselves, only for how many there are. */
  const count = async (type: string, kind: keyof typeof kinds, filter = '') => {
    const counts = await Promise.all(sections.filter(section => section.type === type).map(async ({ key }) =>
      (await get(ctx, `/library/sections/${key}/all?type=${kinds[kind]}${filter}&X-Plex-Container-Start=0&X-Plex-Container-Size=0`)).totalSize ?? 0))
    return counts.reduce((sum, some) => sum + some, 0)
  }
  const lately = `&addedAt%3E=${Math.floor((ctx.now() - 7 * day) / second)}`
  const [movies, shows, episodes, songs, ...week] = await Promise.all([
    count('movie', 'movie'), count('show', 'show'), count('show', 'episode'), count('artist', 'song'),
    count('movie', 'movie', lately), count('show', 'episode', lately), count('artist', 'album', lately),
  ])
  return { movies, shows, episodes, songs, week: week.reduce((sum, some) => sum + some, 0) }
})

/** Haku refuses control characters, and half an emoji, which a cut can leave behind. */
const cut = (words: string, length: number) => (words.length > length ? `${words.slice(0, length - 1).trimEnd()}…` : words).replace(/[\p{Cc}\p{Cs}]/gu, ' ')
/** Plex makes the picture smaller itself. It can't be asked with a header, so the token goes in the address. */
const image = (ctx: Context, path: string | undefined, width: number, height: number) =>
  path ? `${server(ctx)}/photo/:/transcode?width=${width}&height=${height}&minSize=1&upscale=0&url=${encodeURIComponent(path)}&X-Plex-Token=${ctx.secret('oauth')}` : null
const poster = (ctx: Context, media: Media) => image(ctx, (media.type === 'episode' ? media.grandparentThumb : media.thumb) ?? media.parentThumb ?? media.thumb, 200, 300)
/** An episode's own picture is a scene from it. A movie's is its poster, so its backdrop is the scene. */
const still = (ctx: Context, media: Media) => image(ctx, (media.type === 'episode' ? media.thumb : undefined) ?? media.art ?? media.grandparentArt ?? media.thumb ?? media.parentThumb, 512, 288)

const titleOf = (media: Media) => cut((media.type === 'episode' ? media.grandparentTitle : media.type === 'season' ? media.parentTitle : '') || media.title || 'Untitled', 120)
const episodeOf = ({ parentIndex: season, index: episode }: Media) => season !== undefined && episode !== undefined ? `S${season} E${episode}` : ''
const kindOf = (media: Media) => media.type === 'episode' ? episodeOf(media) || 'Episode' : media.type === 'season' ? cut(media.title || 'Season', 64) : media.type === 'show' ? 'Show' : media.type === 'movie' ? 'Movie' : ''
const listed = (...words: (string | undefined)[]) => words.filter(Boolean).join(' · ')

const percentOf = (position: number, length: number) => Math.min(100, Math.round(position / length * 100))
function leftOf(ms: number) {
  const minutes = Math.max(1, Math.round(ms / minute))
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return `${[hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ')} left`
}

const isConverting = ({ TranscodeSession: work }: Playing) => work?.videoDecision === 'transcode' || work?.audioDecision === 'transcode'
function howOf(session: Playing) {
  const { TranscodeSession: work } = session
  if (!isConverting(session)) return listed(session.type === 'episode' ? episodeOf(session) : '', work ? 'Direct stream' : 'Direct play')
  if (work?.videoDecision !== 'transcode') return 'Converting the sound'
  const { width = 0, height = 0, bitrate = 0 } = session.Media?.[0] ?? {}
  // A wide movie is less tall than the size it's known by.
  const size = Math.max(height, Math.round(width * 9 / 16))
  const to = [size ? `${size}p` : '', bitrate >= 1_000 ? `${Math.round(bitrate / 1_000)} Mbps` : bitrate ? `${bitrate} kbps` : ''].filter(Boolean).join(', ')
  return to ? `Converting to ${to}` : 'Converting'
}

function streamOf(ctx: Context, session: Playing) {
  // Live TV has no length, so no bar and no time left.
  const { duration: length, viewOffset: position = 0 } = session
  return {
    title: titleOf(session), person: personOf(session), device: cut(session.Player?.title || session.Player?.product || 'Unknown device', 64), poster: poster(ctx, session),
    percent: length ? percentOf(position, length) : null, left: length ? leftOf(length - position) : '', paused: isPaused(session), converting: isConverting(session), how: howOf(session),
  }
}

/** "Robin", "Robin and Sam", "Robin, Sam and 2 more". */
function peopleOf(names: string[]) {
  const people = [...new Set(names)]
  const last = people.length > 3 ? `${people.length - 2} more` : people.length > 1 ? people.at(-1)! : ''
  return cut([people.slice(0, people.length > 3 ? 2 : last ? -1 : undefined).join(', '), last].filter(Boolean).join(' and '), 160)
}

async function watchingReport(ctx: Context): Promise<RuntimeReport> {
  const [server, playing] = await Promise.all([name.get(ctx), sessions.get(ctx)])
  const items = playing.slice(0, most.streams).map(session => streamOf(ctx, session))
  const [first] = items
  return { key: serverKey, capability: watchingCapability.name, value: {
    server, count: playing.length, converting: playing.filter(isConverting).length, people: peopleOf(items.map(({ person }) => person)),
    more: playing.length > 1 ? `+${playing.length - 1}` : '', title: first?.title ?? '', detail: first ? cut(listed(first.person, first.paused ? 'Paused' : first.left), 120) : '',
    percent: first?.percent ?? null, still: playing[0] ? still(ctx, playing[0]) : null, items,
  } }
}

async function continueReport(ctx: Context): Promise<RuntimeReport> {
  const [server, media] = await Promise.all([name.get(ctx), unfinished.get(ctx)])
  const items = media.map(item => {
    const { duration: length, viewOffset: position } = item
    return {
      title: titleOf(item), detail: kindOf(item), still: still(ctx, item), left: position && length ? leftOf(length - position) : 'Next episode',
      percent: position && length ? percentOf(position, length) : 0,
    }
  })
  const [first] = items
  return { key: serverKey, capability: continueCapability.name, value: { server, count: items.length, title: first?.title ?? '', // The small tile has no room to say that it's a movie.
    detail: first ? media[0]!.type === 'movie' ? first.left : listed(first.detail, first.left) : '', percent: first?.percent ?? 0, still: first?.still ?? null, items } }
}

async function addedReport(ctx: Context): Promise<RuntimeReport> {
  const [server, media] = await Promise.all([name.get(ctx), added.get(ctx)])
  const year = ({ year }: Media) => year ? String(year) : ''
  const [first] = media
  return { key: serverKey, capability: addedCapability.name, value: {
    server, count: media.length, title: first ? titleOf(first) : '', detail: first ? listed(kindOf(first), first.type === 'movie' ? year(first) : '') : '', still: first ? still(ctx, first) : null,
    items: media.map(item => ({ title: titleOf(item), detail: item.type === 'movie' ? year(item) || 'Movie' : kindOf(item), poster: poster(ctx, item) })),
  } }
}

async function libraryReport(ctx: Context): Promise<RuntimeReport> {
  const [server, { week, ...counts }] = await Promise.all([name.get(ctx), library.get(ctx)])
  return { key: serverKey, capability: libraryCapability.name, value: { server, ...counts, week: week ? `${week} new this week` : '' } }
}

const live = 'live'
/** Whether Haku holds the connection. It reconnects by itself once the first try worked. */
let held = false
let triedAt = -Infinity
/** Makes changes show at once. Without it, such as behind a proxy that has no WebSockets, Haku still asks every 15 seconds. */
async function follow(ctx: Context) {
  if (held || ctx.now() - triedAt < 5 * minute) return
  triedAt = ctx.now()
  try {
    await ctx.connections.open(live, `${server(ctx).replace(/^http/, 'ws')}/:/websockets/notifications`, { headers: signedIn(ctx) })
    held = true
  } catch (error) { ctx.log('warn', `No live updates: ${(error as Error).message}`) }
}

type Notice = { sessionKey: string; ratingKey: string; state: string }
/** What each session was last doing. Plex repeats itself every few seconds while something plays. */
const doing = new Map<string, string>()
/** Whether a notice says that something started, paused, went on or stopped. */
function isNews({ sessionKey, ratingKey, state }: Notice) {
  // Loading more of the same isn't a pause.
  const now = `${ratingKey} ${state === 'buffering' ? 'playing' : state}`
  if (doing.get(sessionKey) === now) return false
  if (state === 'stopped') return doing.delete(sessionKey) || true
  doing.set(sessionKey, now)
  return true
}

/** What was playing at the last look, to notice when someone stops. */
let before = new Set<string>()
/** Plex saves where someone stopped, so what they can continue is read again. */
function stoppedSince(playing: Playing[]) {
  const now = new Set(playing.map(({ sessionKey, ratingKey }) => `${sessionKey} ${ratingKey}`))
  const stopped = [...before].some(session => !now.has(session))
  before = now
  if (stopped) unfinished.forget()
  return stopped
}

let told = ''

export const { identify, catalog, refresh, message } = defineRuntimeModule<Settings>({
  async identify(ctx) {
    const { MediaContainer: about } = await (await ctx.fetch(`${server(ctx)}/identity`, { headers: { accept: 'application/json' } })).json<{ MediaContainer?: { machineIdentifier?: string; version?: string } }>()
    return about?.machineIdentifier && about.version ? `Plex ${about.version.split('.').slice(0, 3).join('.')}` : null
  },

  async catalog(ctx) {
    // Anyone may ask Plex who it is, so a wrong address shows before signing in.
    await get(ctx, '/identity')
    if (!ctx.oauth?.signedIn) return []
    name.forget()
    // The sessions are read too, so an account that may not see them fails here, where the Owner is told.
    const [label] = await Promise.all([name.get(ctx), sessions.get(ctx)])
    told = label
    await follow(ctx)
    return [{ key: serverKey, label, icon: 'dns', order: 0, capabilities: [watchingCapability.name, continueCapability.name, addedCapability.name, libraryCapability.name] }]
  },

  async refresh(ctx) {
    await follow(ctx)
    if (await name.get(ctx) !== told) await ctx.resources.reload()
    stoppedSince(await sessions.get(ctx))
    return Promise.all([watchingReport(ctx), continueReport(ctx), addedReport(ctx), libraryReport(ctx)])
  },

  async message(ctx, events) {
    let news = false
    for (const { type, data } of events) {
      if (type !== 'message' || typeof data !== 'string') continue
      const { NotificationContainer: { type: about, PlaySessionStateNotification: notices = [] } = {} } = JSON.parse(data) as { NotificationContainer?: { type?: string; PlaySessionStateNotification?: Notice[] } }
      if (about === 'playing') for (const notice of notices) news = isNews(notice) || news
    }
    if (!news) return []
    sessions.forget()
    const stopped = stoppedSince(await sessions.get(ctx))
    return Promise.all([watchingReport(ctx), ...(stopped ? [continueReport(ctx)] : [])])
  },
})
