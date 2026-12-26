var __module = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name2 in all)
      __defProp(target, name2, { get: all[name2], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/module.ts
  var module_exports = {};
  __export(module_exports, {
    catalog: () => catalog,
    identify: () => identify,
    message: () => message,
    refresh: () => refresh,
    signIn: () => signIn
  });

  // node_modules/haku-sdk/lib/chunk-M73TU4LD.js
  var sandboxUnavailableModules = [
    "assert",
    "async_hooks",
    "buffer",
    "child_process",
    "cluster",
    "crypto",
    "dgram",
    "diagnostics_channel",
    "dns",
    "domain",
    "events",
    "fs",
    "fs/promises",
    "http",
    "http2",
    "https",
    "inspector",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "querystring",
    "readline",
    "repl",
    "stream",
    "string_decoder",
    "sys",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "wasi",
    "worker_threads",
    "zlib"
  ];
  var builtins = new RegExp(`^(node:.*|${sandboxUnavailableModules.map((name2) => name2.replace("/", "\\/")).join("|")})(\\/.*)?$`);
  function defineRuntimeModule(module) {
    return module;
  }

  // node_modules/haku-sdk/lib/extension.js
  function defineCapability(definition) {
    return definition;
  }

  // src/capabilities.ts
  var count = { type: "number" };
  var reading = { type: "number", nullable: true };
  var flag = { type: "boolean" };
  var words = (maxLength) => ({ type: "string", maxLength });
  var picture = { type: "string", maxLength: 512, format: "picture", nullable: true };
  var object = (properties) => ({ type: "object", required: Object.keys(properties), properties });
  var most = { streams: 20, unfinished: 4, added: 8 };
  var watching = defineCapability({
    name: "satorusaka.plex.watching.v1",
    report: object({
      server: words(64),
      count,
      converting: count,
      people: words(160),
      more: words(8),
      title: words(120),
      detail: words(120),
      percent: reading,
      still: picture,
      items: { type: "array", maxItems: most.streams, items: object({
        title: words(120),
        person: words(64),
        device: words(64),
        poster: picture,
        percent: reading,
        left: words(24),
        paused: flag,
        converting: flag,
        how: words(64)
      }) }
    }),
    actions: {}
  });
  var unfinished = defineCapability({
    name: "satorusaka.plex.continue.v1",
    report: object({
      server: words(64),
      count,
      title: words(120),
      detail: words(64),
      percent: count,
      still: picture,
      items: { type: "array", maxItems: most.unfinished, items: object({ title: words(120), detail: words(64), left: words(24), percent: count, still: picture }) }
    }),
    actions: {}
  });
  var added = defineCapability({
    name: "satorusaka.plex.added.v1",
    report: object({
      server: words(64),
      count,
      title: words(120),
      detail: words(64),
      still: picture,
      items: { type: "array", maxItems: most.added, items: object({ title: words(120), detail: words(64), poster: picture }) }
    }),
    actions: {}
  });
  var library = defineCapability({
    name: "satorusaka.plex.library.v1",
    report: object({ server: words(64), movies: count, shows: count, episodes: count, songs: count, week: words(32) }),
    actions: {}
  });

  // src/sign-in.ts
  async function plex(ctx, path, method = "GET", signedIn2 = false) {
    let id = await ctx.store.get("clientId");
    if (!id) await ctx.store.set("clientId", id = `haku-${crypto.randomUUID()}`);
    return ctx.fetch(`https://plex.tv/api/v2${path}`, {
      method,
      headers: { accept: "application/json", "x-plex-product": "Haku", "x-plex-client-identifier": id, ...signedIn2 ? { "x-plex-token": ctx.secret("oauth") } : {} }
    });
  }
  var signIn = {
    async start(ctx) {
      const response = await plex(ctx, "/pins", "POST");
      if (!response.ok) throw new Error(`plex.tv answered ${response.status}.`);
      const { id, code, expiresIn } = await response.json();
      return { code, url: "https://plex.tv/link", completeUrl: `https://www.plex.tv/link/?pin=${code}`, expiresSeconds: expiresIn, pollSeconds: 3, state: id };
    },
    async poll(ctx, id) {
      const response = await plex(ctx, `/pins/${id}`);
      if (response.status === 404) return "expired";
      if (!response.ok) return "waiting";
      const { authToken } = await response.json();
      return authToken ? { token: authToken } : "waiting";
    },
    async end(ctx) {
      await plex(ctx, "/users/signout", "DELETE", true);
    }
  };
  var signInIsOver = async (ctx) => (await plex(ctx, "/user", "GET", true).catch(() => void 0))?.status === 401;

  // src/module.ts
  var second = 1e3;
  var minute = 60 * second;
  var day = 24 * 60 * minute;
  var fresh = { sessions: 10 * second, shelf: 2 * minute, library: 5 * minute, name: 5 * minute };
  var serverKey = "server";
  var server = (ctx) => (ctx.settings.address.includes("://") ? ctx.settings.address : `http://${ctx.settings.address}`).replace(/\/+$/, "");
  var signedIn = (ctx) => ({ "x-plex-token": ctx.secret("oauth") });
  var lanes = Array.from({ length: 4 }, () => Promise.resolve());
  var lane = 0;
  function inTurn(work) {
    const mine = lane++ % lanes.length;
    const done = lanes[mine].then(work);
    lanes[mine] = done.then(() => {
    }, () => {
    });
    return done;
  }
  async function get(ctx, path) {
    const response = await inTurn(() => ctx.fetch(`${server(ctx)}${path}`, { headers: { ...ctx.oauth?.signedIn ? signedIn(ctx) : {}, accept: "application/json" } }));
    if (response.status === 401) {
      if (await signInIsOver(ctx)) await ctx.oauth.renew();
      throw new Error("Your Plex account can\u2019t open this server.");
    }
    const location = response.headers.location;
    if (response.status >= 300 && response.status < 400 && location) {
      throw new Error(`This address forwards to another. Use ${new URL(location, server(ctx)).origin} instead.`);
    }
    const answer = response.ok ? await response.json().catch(() => void 0) : void 0;
    if (answer?.MediaContainer) return answer.MediaContainer;
    if (response.ok || response.status === 404) throw new Error("There\u2019s no Plex at this address.");
    throw new Error(`Plex answered ${response.status}.`);
  }
  function remembered(ms, read) {
    let kept;
    return {
      get(ctx) {
        if (kept && ctx.now() - kept.at < ms) return kept.value;
        const entry = kept = { at: ctx.now(), value: read(ctx) };
        entry.value.catch(() => {
          if (kept === entry) kept = void 0;
        });
        return entry.value;
      },
      forget: () => {
        kept = void 0;
      }
    };
  }
  var isPaused = (session) => session.Player?.state === "paused";
  var personOf = (session) => cut(session.User?.title || "Someone", 64);
  var sessions = remembered(fresh.sessions, async (ctx) => ((await get(ctx, "/status/sessions")).Metadata ?? []).sort((a, b) => Number(isPaused(a)) - Number(isPaused(b)) || personOf(a).localeCompare(personOf(b)) || a.sessionKey.localeCompare(b.sessionKey)));
  var name = remembered(fresh.name, async (ctx) => cut((await get(ctx, "/")).friendlyName || "Plex", 64));
  var unfinished2 = remembered(fresh.shelf, async (ctx) => {
    const { Hub = [] } = await get(ctx, `/hubs/continueWatching?count=${most.unfinished}`);
    return (Hub[0]?.Metadata ?? []).slice(0, most.unfinished);
  });
  var added2 = remembered(fresh.shelf, async (ctx) => {
    const { Metadata = [] } = await get(ctx, "/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=50");
    const seen = /* @__PURE__ */ new Set();
    return Metadata.filter((media) => {
      const id = media.grandparentRatingKey ?? media.parentRatingKey ?? media.ratingKey;
      return ["movie", "show", "season", "episode"].includes(media.type) && !seen.has(id) && seen.add(id);
    }).slice(0, most.added);
  });
  var kinds = { movie: 1, show: 2, episode: 4, album: 9, song: 10 };
  var library2 = remembered(fresh.library, async (ctx) => {
    const { Directory: sections = [] } = await get(ctx, "/library/sections");
    const count2 = async (type, kind, filter = "") => {
      const counts = await Promise.all(sections.filter((section) => section.type === type).map(async ({ key }) => (await get(ctx, `/library/sections/${key}/all?type=${kinds[kind]}${filter}&X-Plex-Container-Start=0&X-Plex-Container-Size=0`)).totalSize ?? 0));
      return counts.reduce((sum, some) => sum + some, 0);
    };
    const lately = `&addedAt%3E=${Math.floor((ctx.now() - 7 * day) / second)}`;
    const [movies, shows, episodes, songs, ...week] = await Promise.all([
      count2("movie", "movie"),
      count2("show", "show"),
      count2("show", "episode"),
      count2("artist", "song"),
      count2("movie", "movie", lately),
      count2("show", "episode", lately),
      count2("artist", "album", lately)
    ]);
    return { movies, shows, episodes, songs, week: week.reduce((sum, some) => sum + some, 0) };
  });
  var cut = (words2, length) => (words2.length > length ? `${words2.slice(0, length - 1).trimEnd()}\u2026` : words2).replace(/[\p{Cc}\p{Cs}]/gu, " ");
  var image = (ctx, path, width, height) => path ? `${server(ctx)}/photo/:/transcode?width=${width}&height=${height}&minSize=1&upscale=0&url=${encodeURIComponent(path)}&X-Plex-Token=${ctx.secret("oauth")}` : null;
  var poster = (ctx, media) => image(ctx, (media.type === "episode" ? media.grandparentThumb : media.thumb) ?? media.parentThumb ?? media.thumb, 200, 300);
  var still = (ctx, media) => image(ctx, (media.type === "episode" ? media.thumb : void 0) ?? media.art ?? media.grandparentArt ?? media.thumb ?? media.parentThumb, 512, 288);
  var titleOf = (media) => cut((media.type === "episode" ? media.grandparentTitle : media.type === "season" ? media.parentTitle : "") || media.title || "Untitled", 120);
  var episodeOf = ({ parentIndex: season, index: episode }) => season !== void 0 && episode !== void 0 ? `S${season} E${episode}` : "";
  var kindOf = (media) => media.type === "episode" ? episodeOf(media) || "Episode" : media.type === "season" ? cut(media.title || "Season", 64) : media.type === "show" ? "Show" : media.type === "movie" ? "Movie" : "";
  var listed = (...words2) => words2.filter(Boolean).join(" \xB7 ");
  var percentOf = (position, length) => Math.min(100, Math.round(position / length * 100));
  function leftOf(ms) {
    const minutes = Math.max(1, Math.round(ms / minute));
    const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
    return `${[hours ? `${hours} h` : "", rest ? `${rest} min` : ""].filter(Boolean).join(" ")} left`;
  }
  var isConverting = ({ TranscodeSession: work }) => work?.videoDecision === "transcode" || work?.audioDecision === "transcode";
  function howOf(session) {
    const { TranscodeSession: work } = session;
    if (!isConverting(session)) return listed(session.type === "episode" ? episodeOf(session) : "", work ? "Direct stream" : "Direct play");
    if (work?.videoDecision !== "transcode") return "Converting the sound";
    const { width = 0, height = 0, bitrate = 0 } = session.Media?.[0] ?? {};
    const size = Math.max(height, Math.round(width * 9 / 16));
    const to = [size ? `${size}p` : "", bitrate >= 1e3 ? `${Math.round(bitrate / 1e3)} Mbps` : bitrate ? `${bitrate} kbps` : ""].filter(Boolean).join(", ");
    return to ? `Converting to ${to}` : "Converting";
  }
  function streamOf(ctx, session) {
    const { duration: length, viewOffset: position = 0 } = session;
    return {
      title: titleOf(session),
      person: personOf(session),
      device: cut(session.Player?.title || session.Player?.product || "Unknown device", 64),
      poster: poster(ctx, session),
      percent: length ? percentOf(position, length) : null,
      left: length ? leftOf(length - position) : "",
      paused: isPaused(session),
      converting: isConverting(session),
      how: howOf(session)
    };
  }
  function peopleOf(names) {
    const people = [...new Set(names)];
    const last = people.length > 3 ? `${people.length - 2} more` : people.length > 1 ? people.at(-1) : "";
    return cut([people.slice(0, people.length > 3 ? 2 : last ? -1 : void 0).join(", "), last].filter(Boolean).join(" and "), 160);
  }
  async function watchingReport(ctx) {
    const [server2, playing] = await Promise.all([name.get(ctx), sessions.get(ctx)]);
    const items = playing.slice(0, most.streams).map((session) => streamOf(ctx, session));
    const [first] = items;
    return { key: serverKey, capability: watching.name, value: {
      server: server2,
      count: playing.length,
      converting: playing.filter(isConverting).length,
      people: peopleOf(items.map(({ person }) => person)),
      more: playing.length > 1 ? `+${playing.length - 1}` : "",
      title: first?.title ?? "",
      detail: first ? cut(listed(first.person, first.paused ? "Paused" : first.left), 120) : "",
      percent: first?.percent ?? null,
      still: playing[0] ? still(ctx, playing[0]) : null,
      items
    } };
  }
  async function continueReport(ctx) {
    const [server2, media] = await Promise.all([name.get(ctx), unfinished2.get(ctx)]);
    const items = media.map((item) => {
      const { duration: length, viewOffset: position } = item;
      return {
        title: titleOf(item),
        detail: kindOf(item),
        still: still(ctx, item),
        left: position && length ? leftOf(length - position) : "Next episode",
        percent: position && length ? percentOf(position, length) : 0
      };
    });
    const [first] = items;
    return { key: serverKey, capability: unfinished.name, value: {
      server: server2,
      count: items.length,
      title: first?.title ?? "",
      // The small tile has no room to say that it's a movie.
      detail: first ? media[0].type === "movie" ? first.left : listed(first.detail, first.left) : "",
      percent: first?.percent ?? 0,
      still: first?.still ?? null,
      items
    } };
  }
  async function addedReport(ctx) {
    const [server2, media] = await Promise.all([name.get(ctx), added2.get(ctx)]);
    const year = ({ year: year2 }) => year2 ? String(year2) : "";
    const [first] = media;
    return { key: serverKey, capability: added.name, value: {
      server: server2,
      count: media.length,
      title: first ? titleOf(first) : "",
      detail: first ? listed(kindOf(first), first.type === "movie" ? year(first) : "") : "",
      still: first ? still(ctx, first) : null,
      items: media.map((item) => ({ title: titleOf(item), detail: item.type === "movie" ? year(item) || "Movie" : kindOf(item), poster: poster(ctx, item) }))
    } };
  }
  async function libraryReport(ctx) {
    const [server2, { week, ...counts }] = await Promise.all([name.get(ctx), library2.get(ctx)]);
    return { key: serverKey, capability: library.name, value: { server: server2, ...counts, week: week ? `${week} new this week` : "" } };
  }
  var live = "live";
  var held = false;
  var triedAt = -Infinity;
  async function follow(ctx) {
    if (held || ctx.now() - triedAt < 5 * minute) return;
    triedAt = ctx.now();
    try {
      await ctx.connections.open(live, `${server(ctx).replace(/^http/, "ws")}/:/websockets/notifications`, { headers: signedIn(ctx) });
      held = true;
    } catch (error) {
      ctx.log("warn", `No live updates: ${error.message}`);
    }
  }
  var doing = /* @__PURE__ */ new Map();
  function isNews({ sessionKey, ratingKey, state }) {
    const now = `${ratingKey} ${state === "buffering" ? "playing" : state}`;
    if (doing.get(sessionKey) === now) return false;
    if (state === "stopped") return doing.delete(sessionKey) || true;
    doing.set(sessionKey, now);
    return true;
  }
  var before = /* @__PURE__ */ new Set();
  function stoppedSince(playing) {
    const now = new Set(playing.map(({ sessionKey, ratingKey }) => `${sessionKey} ${ratingKey}`));
    const stopped = [...before].some((session) => !now.has(session));
    before = now;
    if (stopped) unfinished2.forget();
    return stopped;
  }
  var told = "";
  var { identify, catalog, refresh, message } = defineRuntimeModule({
    async identify(ctx) {
      const { MediaContainer: about } = await (await ctx.fetch(`${server(ctx)}/identity`, { headers: { accept: "application/json" } })).json();
      return about?.machineIdentifier && about.version ? `Plex ${about.version.split(".").slice(0, 3).join(".")}` : null;
    },
    async catalog(ctx) {
      await get(ctx, "/identity");
      if (!ctx.oauth?.signedIn) return [];
      name.forget();
      const [label] = await Promise.all([name.get(ctx), sessions.get(ctx)]);
      told = label;
      await follow(ctx);
      return [{ key: serverKey, label, icon: "dns", order: 0, capabilities: [watching.name, unfinished.name, added.name, library.name] }];
    },
    async refresh(ctx) {
      await follow(ctx);
      if (await name.get(ctx) !== told) await ctx.resources.reload();
      stoppedSince(await sessions.get(ctx));
      return Promise.all([watchingReport(ctx), continueReport(ctx), addedReport(ctx), libraryReport(ctx)]);
    },
    async message(ctx, events) {
      let news = false;
      for (const { type, data } of events) {
        if (type !== "message" || typeof data !== "string") continue;
        const { NotificationContainer: { type: about, PlaySessionStateNotification: notices = [] } = {} } = JSON.parse(data);
        if (about === "playing") for (const notice of notices) news = isNews(notice) || news;
      }
      if (!news) return [];
      sessions.forget();
      const stopped = stoppedSince(await sessions.get(ctx));
      return Promise.all([watchingReport(ctx), ...stopped ? [continueReport(ctx)] : []]);
    }
  });
  return __toCommonJS(module_exports);
})();
