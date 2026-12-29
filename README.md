# Haku · Plex

A Haku extension that shows what your own [Plex](https://www.plex.tv) is playing and what's on it.

![The widgets on a Haku display, with made-up titles](docs/widgets-dark.png)

- **Now watching** (2×1, 2×2, 4×2 to 4×6): everyone watching, with the title, person, device and time left. Amber means Plex is converting (transcoding) the video for that device. Long lists scroll by themselves.
- **Continue watching** (2×2, 4×2, 4×4): what you haven't finished, and your next episodes.
- **Recently added** (2×2, 4×2, 4×4): the newest movies and shows.
- **Media library** (2×2, 4×2): movies, shows, episodes and songs, and what arrived this week.

The widgets show the server's name beside the title. Turn off **Server name** in a widget's settings to hide it. They only show; they can't pause or start anything yet.

Full pages can show what is being watched, and how many movies, shows, episodes or songs you have.

## Set it up

Needs Haku 0.3.0.

1. In Studio, install the extension from `satorusaka/haku-plex`, add the integration, and enter Plex's address, such as `192.168.1.20:32400`.
2. On the integration's page, choose **Sign in to Plex** and enter the code at [plex.tv/link](https://plex.tv/link). Plex calls Haku an unverified app there; check that the code matches.

A Plex sign-in stands for your whole Plex account; Plex has no smaller ones. Haku encrypts it and sends it only to that address and plex.tv, and the extension only reads. **Revoke** on the same page ends it.

Continue watching is that of the account you signed in with. Now watching shows everyone's.

Haku follows Plex over a WebSocket, so a start, pause or stop shows within seconds. Where a proxy doesn't pass WebSockets on, Haku asks every 15 seconds instead.

## Develop

Needs Node 24. `npm install` brings [haku-sdk](https://github.com/satorusaka/Haku/blob/main/docs/sdk/getting-started.md), which has everything else.

| Command | What |
| --- | --- |
| `npm run preview` | The widgets with made-up data, at http://127.0.0.1:5181, following your edits |
| `npm run dev -- --server https://haku.local` | Your edits on your own Haku, signed in to your own Plex |
| `npm run build` | Rebuilds `release/` and `haku-extension.json` |
| `npm test` | The module in Haku's sandbox against a made-up Plex |
| `npm run verify` | Checks the release matches the source, Haku accepts it and every widget fits. Needs Chrome or Chromium |

| Path | What |
| --- | --- |
| `haku.config.ts` | The extension: its version, widgets, settings and what the module may reach |
| `src/module.ts` | The module Haku runs in its sandbox: Plex's API to reports |
| `src/sign-in.ts` | Plex’s sign-in with a code |
| `src/capabilities.ts` | What the module reports to the four widgets |
| `src/watching.ts`, `src/continue.ts`, `src/recent.ts`, `src/library.ts` | The widgets; `src/parts.ts` holds what they share |
| `src/complications.ts` | The small readings for full pages |
| `release/`, `haku-extension.json` | What Haku installs. Generated: run `npm run build` |

Tested with a real Plex 1.43.6 with an account and its real sign-in, two more people in its Plex Home, a small library, real conversions and playback reported by a script. Not tested yet: Plex's own TV and phone apps, live TV, a large library and remote access.

## Release

Bump `version` in `haku.config.ts` (and a widget's own version if it changed), run `npm run build`, `npm test` and `npm run verify`, commit, then publish a GitHub Release whose tag is `v<version>`.

The icon is Plex’s logo from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) (Apache License 2.0), resized. It belongs to its owner, who has no part in this extension.
