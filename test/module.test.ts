// Runs the module in Haku's own sandbox against a made-up Plex.
import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { ModuleError, startModule } from 'haku-sdk/testing'
import type { ModuleRequest } from 'haku-sdk/testing'
import { startSocket } from './socket.ts'

const now = '2026-12-24T12:00:00.000Z'
const minutes = (count: number) => count * 60_000
const at = 'http://192.168.1.20:32400'
const movie = (ratingKey: string, title: string, change: object = {}) => ({ ratingKey, type: 'movie', title, year: 2026, duration: minutes(100), thumb: `/m/${ratingKey}/thumb`, art: `/m/${ratingKey}/art`, ...change })
const episode = (ratingKey: string, change: object = {}) => ({
  ratingKey, type: 'episode', title: 'The Tide Turns', index: 4, duration: minutes(48), thumb: `/m/${ratingKey}/thumb`, art: '/m/s1/art',
  parentRatingKey: 's1a', parentTitle: 'Season 1', parentIndex: 1, grandparentRatingKey: 's1', grandparentTitle: 'Harbour Lights', grandparentThumb: '/m/s1/thumb', grandparentArt: '/m/s1/art', ...change,
})
const season = (ratingKey: string, index: number) => ({ ratingKey, type: 'season', title: `Season ${index}`, index, parentRatingKey: 's1', parentTitle: 'Harbour Lights', thumb: `/m/${ratingKey}/thumb`, art: '/m/s1/art' })
const session = (sessionKey: string, person: string, item: object, position: number, state = 'playing', change: object = {}) => ({
  ...item, sessionKey, viewOffset: minutes(position), User: { title: person }, Player: { title: 'Living room TV', product: 'Plex for Android (TV)', state }, ...change,
})
const picture = (path: string, size: 'poster' | 'still') => `${at}/photo/:/transcode?width=${size === 'still' ? '512&height=288' : '200&height=300'}&minSize=1&upscale=0&url=${encodeURIComponent(path)}&X-Plex-Token=`
/** The address without the secret's handle at its end. */
const shown = (address: string) => address.replace(/(X-Plex-Token=).+$/, '$1')

type Answers = Record<string, unknown>
const start = (answers: Answers = {}, answer?: (request: ModuleRequest) => Response | undefined, socket?: { port: number }, address = '192.168.1.20:32400', signedIn: string | undefined = 'made-up-token') => startModule({
  settings: { address }, ...(signedIn ? { signedIn } : {}), now, route: () => socket && { address: '127.0.0.1', port: socket.port },
  respond: async request => {
    const made = answer?.(request)
    if (made) return made
    const { pathname, searchParams } = request.url
    const found: Answers = {
      '/identity': { size: 0 }, '/': { friendlyName: 'Attic' }, '/status/sessions': { size: 0 }, '/hubs/continueWatching': { Hub: [] }, '/library/recentlyAdded': { size: 0 }, '/library/sections': { Directory: [] }, ...answers,
    }
    const body = found[`${pathname}?${searchParams.get('type')}${searchParams.has('addedAt>') ? ' new' : ''}`] ?? found[pathname.replace(/^\/plex(?=\/)/, '')]
    return body === undefined ? new Response('', { status: 404 }) : Response.json({ MediaContainer: body })
  },
})
const rejects = (work: Promise<unknown>, pattern: RegExp) => assert.rejects(work, error => error instanceof ModuleError && pattern.test(error.message))
const value = (reports: { capability: string; value: unknown }[], capability: string) => reports.find(report => report.capability === `satorusaka.plex.${capability}.v1`)?.value as any
/** Hands over what the socket sent, once it is there. */
async function delivered(module: Awaited<ReturnType<typeof start>>, done: (reports: any[]) => boolean) {
  const reports: any[] = []
  for (let tries = 0; tries < 100 && !done(reports); tries++) { await wait(20); reports.push(...await module.deliver()) }
  assert.ok(done(reports), 'nothing arrived')
  return reports
}

test('lists the server, and sends the token only to Plex', async () => {
  await using module = await start()
  assert.deepEqual((await module.catalog()).map(({ key, label }) => [key, label]), [['server', 'Attic']])
  await module.refresh()
  assert.ok(module.requests.every(({ url, method, headers }) => url.origin === at && method === 'GET' && headers['x-plex-token'] === 'made-up-token'))
})

test('keeps to names Haku accepts, without control characters or half an emoji', async () => {
  await using module = await start({ '/': { friendlyName: `Attic\u0007${'🎬'.repeat(90)}` } })
  const { label } = (await module.catalog())[0]!
  assert.ok(label.startsWith('Attic ') && label.length <= 64 && !/[\p{Cc}\p{Cs}]/u.test(label), label)
})

test('reports who is watching, with paused ones last', async () => {
  await using module = await start({ '/status/sessions': { Metadata: [
    session('1', 'Sam', movie('m1', 'Night Ferry'), 79, 'paused'), session('2', 'Robin', episode('e4'), 30),
    session('3', 'Sam', movie('m2', 'The Long Orbit', { duration: minutes(122) }), 30, 'playing', { Player: { product: 'Plex Web', state: 'playing' }, TranscodeSession: { videoDecision: 'transcode', audioDecision: 'copy' }, Media: [{ width: 1920, height: 804, bitrate: 8100 }] }),
  ] } })
  await module.catalog()
  const report = value(await module.refresh(), 'watching')
  assert.deepEqual({ ...report, still: shown(report.still), items: undefined }, {
    server: 'Attic', count: 3, converting: 1, people: 'Robin and Sam', more: '+2', title: 'Harbour Lights', detail: 'Robin · 18 min left', percent: 63, still: picture('/m/e4/thumb', 'still'), items: undefined,
  })
  assert.deepEqual(report.items.map((item: any) => ({ ...item, poster: shown(item.poster) })), [
    { title: 'Harbour Lights', person: 'Robin', device: 'Living room TV', poster: picture('/m/s1/thumb', 'poster'), percent: 63, left: '18 min left', paused: false, converting: false, how: 'S1 E4 · Direct play' },
    { title: 'The Long Orbit', person: 'Sam', device: 'Plex Web', poster: picture('/m/m2/thumb', 'poster'), percent: 25, left: '1 h 32 min left', paused: false, converting: true, how: 'Converting to 1080p, 8 Mbps' },
    { title: 'Night Ferry', person: 'Sam', device: 'Living room TV', poster: picture('/m/m1/thumb', 'poster'), percent: 79, left: '21 min left', paused: true, converting: false, how: 'Direct play' },
  ])
})

test('tells a converted sound from a stream that is only repacked', async () => {
  const how = async (TranscodeSession: object) => {
    await using module = await start({ '/status/sessions': { Metadata: [session('1', 'Robin', movie('m1', 'Moss'), 1, 'playing', { TranscodeSession })] } })
    await module.catalog()
    const [{ converting, how }] = value(await module.refresh(), 'watching').items
    return [converting, how]
  }
  assert.deepEqual(await how({ videoDecision: 'copy', audioDecision: 'transcode' }), [true, 'Converting the sound'])
  assert.deepEqual(await how({ videoDecision: 'copy', audioDecision: 'copy' }), [false, 'Direct stream'])
})

test('reports nothing playing, unfinished or new', async () => {
  await using module = await start()
  await module.catalog()
  const reports = await module.refresh()
  assert.deepEqual([value(reports, 'watching').count, value(reports, 'watching').still, value(reports, 'continue').count, value(reports, 'added').count, value(reports, 'library').week], [0, null, 0, 0, ''])
})

test('manages with live TV, which has no length or picture, with music, and without a name', async () => {
  const song = { ratingKey: 'a1', type: 'track', title: 'Tidewater', parentTitle: 'Low Water', grandparentTitle: 'The Moorings', parentThumb: '/m/al/thumb', duration: minutes(4) }
  await using module = await start({ '/status/sessions': { Metadata: [session('1', 'Robin', { ratingKey: 't1', type: 'clip', title: 'Channel 5' }, 0), session('2', 'Sam', song, 1, 'playing', { User: {} })] } })
  await module.catalog()
  const { items: [channel, music] } = value(await module.refresh(), 'watching')
  assert.deepEqual([channel.title, channel.percent, channel.left, channel.poster], ['Channel 5', null, '', null])
  assert.deepEqual([music.title, music.person, music.percent, shown(music.poster)], ['Tidewater', 'Someone', 25, picture('/m/al/thumb', 'poster')])
})

test('reports what to continue, and the next episodes', async () => {
  await using module = await start({ '/hubs/continueWatching': { Hub: [{ Metadata: [movie('m1', 'Kestrel', { viewOffset: minutes(35) }), episode('e5', { index: 5 })] }] } })
  await module.catalog()
  const report = value(await module.refresh(), 'continue')
  assert.deepEqual([report.count, report.title, report.detail, report.percent], [2, 'Kestrel', '1 h 5 min left', 35])
  assert.deepEqual(report.items.map((item: any) => ({ ...item, still: shown(item.still) })), [
    { title: 'Kestrel', detail: 'Movie', left: '1 h 5 min left', percent: 35, still: picture('/m/m1/art', 'still') },
    { title: 'Harbour Lights', detail: 'S1 E5', left: 'Next episode', percent: 0, still: picture('/m/e5/thumb', 'still') },
  ])
})

test('reports what is new, with each show once and without music', async () => {
  await using module = await start({ '/library/recentlyAdded': { Metadata: [movie('m1', 'Moss'), season('s1b', 2), season('s1a', 1), episode('e4'), { ratingKey: 'al', type: 'album', title: 'Low Water' }] } })
  await module.catalog()
  const report = value(await module.refresh(), 'added')
  assert.deepEqual([report.count, report.title, report.detail, shown(report.still)], [2, 'Moss', 'Movie · 2026', picture('/m/m1/art', 'still')])
  assert.deepEqual(report.items.map(({ title, detail }: any) => [title, detail]), [['Moss', '2026'], ['Harbour Lights', 'Season 2']])
})

test('sums up every library', async () => {
  const of = (totalSize: number) => ({ size: 0, totalSize })
  await using module = await start({
    '/library/sections': { Directory: [{ key: '1', type: 'movie' }, { key: '2', type: 'movie' }, { key: '3', type: 'show' }, { key: '4', type: 'artist' }, { key: '5', type: 'photo' }] },
    '/library/sections/1/all?1': of(400), '/library/sections/2/all?1': of(12), '/library/sections/3/all?2': of(58), '/library/sections/3/all?4': of(2914), '/library/sections/4/all?10': of(6120),
    '/library/sections/1/all?1 new': of(2), '/library/sections/2/all?1 new': of(0), '/library/sections/3/all?4 new': of(11), '/library/sections/4/all?9 new': of(1),
  })
  await module.catalog()
  assert.deepEqual(value(await module.refresh(), 'library'), { server: 'Attic', movies: 412, shows: 58, episodes: 2914, songs: 6120, week: '14 new this week' })
  const asked = module.requests.map(({ url }) => url.searchParams.get('addedAt>')).find(Boolean)
  assert.equal(Number(asked), Date.parse(now) / 1000 - 7 * 24 * 60 * 60)
})

test('shares one read between calls close together', async () => {
  await using module = await start()
  await module.catalog()
  await module.refresh()
  const requests = module.requests.length
  await module.refresh()
  assert.equal(module.requests.length, requests)
  module.advance(15_000)
  await module.refresh()
  assert.deepEqual(module.requests.slice(requests).map(({ url }) => url.pathname), ['/status/sessions'])
})

test('lists again when the server is renamed', async () => {
  const answers: Answers = {}
  await using module = await start(answers)
  await module.catalog()
  answers['/'] = { friendlyName: 'Cellar' }
  module.advance(5 * 60_000)
  await module.refresh()
  assert.equal(module.reloads, 1)
})

test('follows Plex live, and looks again only when something changed', async () => {
  await using socket = await startSocket()
  const answers: Answers = {}
  await using module = await start(answers, undefined, socket)
  await module.catalog()
  await module.refresh()
  assert.deepEqual(socket.paths, [{ path: '/:/websockets/notifications', key: 'made-up-token' }])
  const notice = (state: string, viewOffset: number) => socket.send({ NotificationContainer: { type: 'playing', size: 1, PlaySessionStateNotification: [{ sessionKey: '1', ratingKey: 'e4', state, viewOffset }] } })

  answers['/status/sessions'] = { Metadata: [session('1', 'Robin', episode('e4'), 30)] }
  notice('playing', minutes(30))
  const started = await delivered(module, reports => reports.length > 0)
  assert.deepEqual(started.map(({ capability }) => capability), ['satorusaka.plex.watching.v1'])
  assert.equal(started[0].value.items[0].paused, false)

  // The same again, some loading, and what Plex says about other things: nothing to look up.
  const requests = module.requests.length
  notice('playing', minutes(30) + 10_000)
  notice('buffering', minutes(30) + 12_000)
  socket.send({ NotificationContainer: { type: 'activity', size: 1, ActivityNotification: [{ event: 'started' }] } })
  await wait(100)
  assert.deepEqual(await module.deliver(), [])
  assert.equal(module.requests.length, requests)

  answers['/status/sessions'] = { Metadata: [session('1', 'Robin', episode('e4'), 30, 'paused')] }
  notice('paused', minutes(30) + 14_000)
  assert.equal((await delivered(module, reports => reports.length > 0))[0].value.items[0].paused, true)

  // Stopping changes what there is to continue.
  answers['/status/sessions'] = { size: 0 }
  answers['/hubs/continueWatching'] = { Hub: [{ Metadata: [episode('e4', { viewOffset: minutes(30) })] }] }
  notice('stopped', minutes(30) + 14_000)
  const stopped = await delivered(module, reports => reports.length > 1)
  assert.equal(value(stopped, 'watching').count, 0)
  assert.equal(value(stopped, 'continue').detail, 'S1 E4 · 18 min left')
})

test('reads a Plex under a base path', async () => {
  await using module = await start({ '/plex/': { friendlyName: 'Attic' } }, undefined, undefined, 'https://media.lan/plex/')
  assert.equal((await module.catalog())[0]!.label, 'Attic')
  assert.ok(module.requests.every(({ url }) => url.href.startsWith('https://media.lan/plex/')))
})

test('before signing in, only checks that the address is a Plex', async () => {
  await using module = await start({}, undefined, undefined, undefined, '')
  assert.deepEqual(await module.catalog(), [])
  assert.deepEqual(module.requests.map(({ url, headers }) => [url.href, headers['x-plex-token']]), [[`${at}/identity`, undefined]])
  await using wrong = await start({}, () => new Response('<html>'), undefined, undefined, '')
  await rejects(wrong.catalog(), /no Plex at this address/)
})

test('tells a sign-in that is over from a server that is not theirs', async () => {
  const refused = (account: number) => start({}, ({ url }) =>
    url.host === 'plex.tv' ? Response.json({}, { status: account }) : url.pathname === '/identity' ? undefined : new Response('', { status: 401 }))
  await using theirs = await refused(200)
  await rejects(theirs.catalog(), /account can’t open this server/)
  await using over = await refused(401)
  await rejects(over.catalog(), /sign/i)
  // plex.tv being down says nothing about the sign-in.
  await using down = await refused(503)
  await rejects(down.catalog(), /account can’t open this server/)
})

test('signs in with a PIN, and out again, under one ID', async () => {
  let entered = false
  const answer = ({ url, method }: ModuleRequest) => {
    const pin = { id: 136, code: 'HRDN', expiresIn: 900, authToken: entered ? 'made-up-token' : null }
    if (url.pathname === '/api/v2/pins' && method === 'POST') return Response.json(pin, { status: 201 })
    if (url.pathname === '/api/v2/pins/136') return Response.json(pin)
    return new Response('', { status: 404 })
  }
  await using module = await start({}, answer, undefined, undefined, '')
  const { state, ...shown } = await module.signIn.start()
  assert.deepEqual(shown, { code: 'HRDN', url: 'https://plex.tv/link', completeUrl: 'https://www.plex.tv/link/?pin=HRDN', expiresSeconds: 900, pollSeconds: 3 })
  assert.equal(await module.signIn.poll(state), 'waiting')
  entered = true
  assert.deepEqual(await module.signIn.poll(state), { token: 'made-up-token' })
  assert.equal(await module.signIn.poll(7), 'expired')
  assert.ok(module.requests.every(({ url, headers }) => url.host === 'plex.tv' && headers['x-plex-product'] === 'Haku' && !headers['x-plex-token']))
  const ids = new Set(module.requests.map(({ headers }) => headers['x-plex-client-identifier']))
  assert.equal(ids.size, 1)
  assert.match([...ids][0]!, /^haku-[0-9a-f-]{36}$/)

  await using leaving = await start({}, () => new Response(null, { status: 204 }))
  await leaving.signIn.end()
  assert.deepEqual(leaving.requests.map(({ url, method, headers }) => [url.href, method, headers['x-plex-token']]), [['https://plex.tv/api/v2/users/signout', 'DELETE', 'made-up-token']])
})

test('says what is wrong with an address', async () => {
  const failing = async (answer: () => Response, pattern: RegExp) => {
    await using module = await start({}, answer)
    await rejects(module.catalog(), pattern)
  }
  await failing(() => new Response('<html>', { status: 200 }), /no Plex at this address/)
  await failing(() => new Response('', { status: 301, headers: { location: 'https://media.lan/' } }), /Use https:\/\/media\.lan instead/)
  await failing(() => new Response('', { status: 503 }), /answered 503/)
})

test('the Test button names Plex, and sends nothing of the Owner’s', async () => {
  const answering = (answer: () => Response) => startModule({ settings: { address: '192.168.1.20:32400' }, now, respond: ({ url }) => url.pathname === '/identity' ? answer() : new Response('', { status: 404 }) })
  await using module = await answering(() => Response.json({ MediaContainer: { size: 0, claimed: true, machineIdentifier: '798837c6', version: '1.43.6.11212-fa660d0cd' } }))
  assert.equal(await module.identify('address'), 'Plex 1.43.6')
  assert.ok(module.requests.length === 1 && module.requests.every(({ method, headers }) => method === 'GET' && !headers.authorization && !headers['x-api-key'] && !headers['x-emby-token'] && !headers['x-plex-token']))
  await using other = await answering(() => new Response('<html>'))
  await rejects(other.identify('address'), /no .+ at this address/)
})
