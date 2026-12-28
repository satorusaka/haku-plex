import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// `haku verify` checks that the release matches the source and that Haku accepts it. These are the promises to the Owner.
const { widgets, complications, connection, runtime } = JSON.parse(await readFile(new URL('../haku-extension.json', import.meta.url), 'utf8'))

test('the release has four widgets, and asks for an address', () => {
  assert.deepEqual(widgets.map(({ path }: { path: string }) => path).sort(), ['continue', 'library', 'recent', 'watching'].map(name => `release/satorusaka.plex.${name}.widget.json`))
  assert.deepEqual(connection.settings.map(({ key, secret = false }: { key: string; secret?: boolean }) => [key, secret]), [['address', false]])
})

test('the module reaches only Plex, and plex.tv to sign in, and changes nothing', () => {
  assert.deepEqual(runtime.network.map(({ host }: { host: string }) => host), ['plex.tv'])
  assert.deepEqual(runtime.local.map(({ setting }: { setting: string }) => setting), ['address'])
  assert.deepEqual(runtime.oauth.sendTo, ['local:address', 'plex.tv'])
  assert.ok(!runtime.actions)
})

test('the release has two readings for full pages', () => {
  assert.deepEqual(complications.map(({ path }: { path: string }) => path).sort(), ['library', 'watching'].map(name => `release/satorusaka.plex.${name}-reading.complication.json`))
})
