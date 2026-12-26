import { defineExtension } from 'haku-sdk/extension'
import { added, library, unfinished, watching } from './src/capabilities.ts'
import continueWidget from './src/continue.ts'
import libraryWidget from './src/library.ts'
import recentWidget from './src/recent.ts'
import watchingWidget from './src/watching.ts'

export default defineExtension({
  id: 'satorusaka.plex',
  title: 'Plex',
  description: 'Who is watching, where you left off and what’s new, from your own Plex.',
  icon: 'smart_display',
  iconFile: 'icon.png',
  repository: 'satorusaka/haku-plex',
  version: '1.0.0',
  haku: '0.2.0',
  widgets: [watchingWidget, continueWidget, recentWidget, libraryWidget],
  capabilities: [watching, unfinished, added, library],
  settings: [
    { key: 'address', label: 'Plex address', type: 'address' },
  ],
  runtime: {
    module: 'src/module.ts',
    refreshSeconds: 15,
    local: [{ setting: 'address', protocols: ['http', 'https', 'ws', 'wss'], purpose: 'Reads what is playing and what is in your library' }],
    network: [{ host: 'plex.tv', purpose: 'Signs you in to Plex' }],
    oauth: {
      provider: 'Plex',
      flow: 'plex',
      deviceUrl: 'https://plex.tv/api/v2/pins',
      tokenUrl: 'https://plex.tv/api/v2/pins',
      revokeUrl: 'https://plex.tv/api/v2/users/signout',
      clientId: 'haku:address',
      sendTo: ['local:address'],
      purpose: 'Reads what is playing and what is in your library',
    },
  },
})
