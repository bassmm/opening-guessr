import { loadPool } from "./mal-pool.js";
import { readCache, writeEntry } from "./cover-cache.js";
import { fetchCover } from "./cover-fetch.js";
import { countGenres, filterPool, matchTitles, shuffle, titlesEqual } from "./pool-utils.js";
import { initPlyr as createPlyr, preloadPlyr, CLIP_START, CLIP_END } from "./plyr.js";
import { buildGameCompleteData, buildGameStartData, trackEvent } from "./analytics.js";

const POINTS_AUDIO = 1000;
const POINTS_VIDEO = 500;
// The media CDN intermittently 503s. Retry failed loads with backoff
// (and a cache-busting URL) before surfacing anything to the player.
const MEDIA_MAX_RETRIES = 7;
const MEDIA_RETRY_DELAYS = [0, 1000, 2500, 5000, 9000, 15000, 25000];
const whenIdle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1000));

document.addEventListener("alpine:init", () => {
  Alpine.data("game", () => ({
    screen: "menu",
    difficulty: 50,
    difficultyLevel: "easy",
    pointsAudio: POINTS_AUDIO,
    pointsVideo: POINTS_VIDEO,
    selectedGenres: [],
    genres: [],
    round: 1,
    totalRounds: 5,
    score: 0,
    mode: "audio",
    videoUnlocked: false,
    dataset: [],
    pool: [],
    rounds: [],
    current: null,
    guess: "",
    searchResults: [],
    searchHighlight: null,
    answered: false,
    isCorrect: null,
    correctTitle: "",
    results: [],
    highScore: 0,
    loading: false,
    dataError: "",
    playerLoading: false,
    mediaStuck: false,
    appReady: false,
    invalidGuess: false,
    coverUrl: null,
    coverLoading: false,
    fullOpening: false,
    suggestAbove: false,
    listMode: "difficulty",
    listSource: "mal",
    listUsername: "",
    listPool: [],
    listGenres: [],
    listLoading: false,
    listProgress: "",
    listError: "",

    init() {
      this._mediaEpoch = 0;
      this._mediaAttempts = { audio: 0, video: 0 };
      this._retryPending = {};
      this._episodeResume = {};
      this._episodePlay = {};
      this._wasPlaying = {};
      this._countedError = {};
      this._loadGen = { audio: 0, video: 0 };
      this._pendingLoadGen = {};
      this._playIntent = {};
      this._prePlayAttempts = {};
      this.highScore = parseInt(
        localStorage.getItem("openingGuessr_highScore") || "0"
      );
      // Menu only needs rank + genres, so load the small meta file.
      // Full entries (video/audio/titles) load on Start.
      // Fall back to openings.json for stale deploys without the meta file.
      const dataReady = fetch("/data/openings-meta.json")
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .catch(() => fetch("/data/openings.json").then((r) => r.json()))
        .then((data) => {
          this.dataset = data;
          this.genres = countGenres(data).filter((g) => g.count > 50);
          whenIdle(() => this.ensureFullDataset().catch(() => {}));
        })
        .catch(() => {
          this.dataError = "Failed to load game data. Please refresh.";
        });
      const fontsReady = Promise.all([
        document.fonts.load('400 16px "Geist Pixel"'),
        document.fonts.load('700 16px "Geist Pixel"'),
        document.fonts.load('16px "Phosphor"'),
      ]).catch(() => {});
      Promise.race([
        Promise.all([dataReady, fontsReady]),
        new Promise((resolve) => setTimeout(resolve, 8000)),
      ]).then(() => {
        this.appReady = true;
      });
      this.$watch("mode", (val, old) => {
        if (val === old) return;
        if (this.fullOpening) return;
        this.$nextTick(() => this.initPlyr(val === "audio" ? "audio" : "video"));
      });
      this.$watch("$store.theme.current", (val, old) => {
        if (val === old) return;
        if (this.fullOpening) return;
        if (this.screen === "playing" && window.__plyr) {
          this.$nextTick(() => this.initPlyr(this.mode));
        }
      });
    },

    get rankBounds() {
      if (this.listMode === "mylist") return { rankMin: null, rankMax: null };
      if (this.listMode === "difficulty") {
        return {
          easy: { rankMin: 1, rankMax: 250 },
          medium: { rankMin: 251, rankMax: 1250 },
          hard: { rankMin: 1251, rankMax: null },
        }[this.difficultyLevel];
      }
      return { rankMin: null, rankMax: this.difficulty };
    },

    get filteredPoolCount() {
      const source = this.listMode === "mylist" ? this.listPool : this.dataset;
      if (!source || !source.length) return 0;
      const { rankMin, rankMax } = this.rankBounds;
      return filterPool(source, {
        rankMin,
        rankMax,
        genres: this.selectedGenres,
      }).length;
    },

    get activeGenres() {
      return this.listMode === "mylist" ? this.listGenres : this.genres;
    },

    get directorySlugs() {
      return new Set((this.dataset || []).map((a) => a.slug).filter(Boolean));
    },

    animeLink(a) {
      if (a?.slug && this.directorySlugs.has(a.slug)) {
        return "/anime/" + a.slug;
      }
      if (a?.mal_id) {
        return "https://myanimelist.net/anime/" + a.mal_id;
      }
      return "#";
    },

    setListMode(mode) {
      if (this.listMode === mode) return;
      this.listMode = mode;
      this.selectedGenres = [];
    },

    setListSource(source) {
      if (this.listSource === source) return;
      this.listSource = source;
      this.listPool = [];
      this.listGenres = [];
      this.listError = "";
      this.selectedGenres = [];
    },

    async loadMyList(force = false) {
      const username = this.listUsername.trim();
      if (!username || this.listLoading) return;
      const sourceName = this.listSource === "anilist" ? "AniList" : "MyAnimeList";
      this.listLoading = true;
      this.listError = "";
      this.listProgress = `Fetching list from ${sourceName}...`;
      try {
        this.listPool = await loadPool(this.listSource, username, {
          force,
          onProgress: (done, total) => {
            this.listProgress = `Matching openings... (${done}/${total})`;
          },
        });
        this.listGenres = countGenres(this.listPool);
        this.selectedGenres = [];
        if (!this.listPool.length) {
          this.listError = "No openings found for this list.";
          trackEvent("mylist-error", { source: this.listSource });
        } else {
          trackEvent("mylist-load", { source: this.listSource });
        }
      } catch (e) {
        this.listPool = [];
        this.listGenres = [];
        this.listError = e.message || "Failed to load anime list.";
        trackEvent("mylist-error", { source: this.listSource });
      } finally {
        this.listLoading = false;
        this.listProgress = "";
      }
    },

    toggleGenre(genreName) {
      if (this.selectedGenres.includes(genreName)) {
        this.selectedGenres = this.selectedGenres.filter((g) => g !== genreName);
      } else {
        this.selectedGenres.push(genreName);
      }
    },

    resetMedia() {
      this.clearStuck();
      // Cancel any pending retry so it cannot fire into the next round.
      this._mediaEpoch = (this._mediaEpoch || 0) + 1;
      clearTimeout(this._retryTimer);
      clearTimeout(this._preloadTimer);
      this._retryTimer = null;
      this._preloadTimer = null;
      this._mediaAttempts = { audio: 0, video: 0 };
      this._retryPending = {};
      this._preloadAttempts = 0;
      this._episodeResume = {};
      this._episodePlay = {};
      this._wasPlaying = {};
      this._countedError = {};
      this._loadGen = { audio: 0, video: 0 };
      this._pendingLoadGen = {};
      this._playIntent = {};
      this._prePlayAttempts = {};
      this._plyrInflightEl = null;
      this._plyrSig = null;
      this._plyrSigEl = null;
      this._stuckSnapshot = {};
      this._stagnant = {};
      this._startAt = undefined;
      this._resumePlay = false;
      if (window.__plyr) {
        window.__plyr.destroy();
        window.__plyr = null;
      }
      [this.$refs.audioPlayer, this.$refs.videoPlayer].forEach((el) => {
        if (!el) return;
        el.pause();
        el.removeAttribute("src");
        el.removeAttribute("data-preload-armed");
        el.preload = "none";
        el.load();
      });
    },

    armStuckCheck() {
      // Keep the earliest deadline: repeated waiting/stalled events during
      // a long stall must not starve the check by pushing it out forever.
      if (this._stuckTimer) return;
      this._stuckTimer = setTimeout(() => {
        this._stuckTimer = null;
        this.onMediaStuck();
      }, 4000);
    },

    clearStuck() {
      clearTimeout(this._stuckTimer);
      this._stuckTimer = null;
      this.mediaStuck = false;
    },

    retryMedia() {
      const type = this.activeMediaType();
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
      this._retryPending = {};
      this._countedError[type] = undefined;
      this._mediaAttempts[type] = 0;
      this.mediaStuck = false;
      this.reloadMedia(type);
    },

    activeMediaType() {
      return this.fullOpening || this.mode === "video" ? "video" : "audio";
    },

    mediaKey(type) {
      return type === "video" ? "videoPlayer" : "audioPlayer";
    },

    mediaUrl(type) {
      return type === "video" ? this.current?.video : this.current?.audio;
    },

    onMediaError(type) {
      this._pendingLoadGen[type] = undefined;
      const el = this.$refs[this.mediaKey(type)];
      if (!el || !el.error) return;
      if (this.screen !== "playing") return;
      if (!this.mediaUrl(type)) return;
      // No src attribute: artifact of resetMedia() removing it mid-transition.
      // (Genuine load failures keep the attribute, networkState notwithstanding.)
      if (!el.getAttribute("src")) return;
      if (type !== this.activeMediaType()) {
        // Background video preload failing while in audio mode: repair quietly.
        this.repairPreload();
        return;
      }
      this.handleMediaFailure(type);
    },

    onMediaLoaded(type) {
      this._pendingLoadGen[type] = undefined;
      if (type === "video" && this.activeMediaType() !== "video") {
        this._preloadAttempts = 0;
        return;
      }
      // Metadata alone is not recovery (it can come from cache while the
      // segment fetch still fails), so attempts/episode state reset on
      // @playing instead. Only the skeleton clears here, and only when
      // playback is not meant to resume automatically. Exception: real
      // media data (readyState >= 2) proves the origin is serving again,
      // so the retry counter resets and patience stays replenished.
      const el = this.$refs[this.mediaKey(type)];
      if (el && el.readyState >= 2) {
        this._mediaAttempts[type] = 0;
        this._countedError[type] = undefined;
      }
      const wantPlay = this._episodePlay[type] ?? this._wasPlaying[type];
      if (!wantPlay) this.playerLoading = false;
    },

    onMediaPlaying(type) {
      this._wasPlaying[type] = true;
      // 'playing' can fire on thin data (readyState < 3) while fetches are
      // still failing; only real data counts as recovery.
      const el = this.$refs[this.mediaKey(type)];
      if (!el || el.readyState < 3 || el.error) return;
      this._stagnant = { ...(this._stagnant || {}), [type]: 0 };
      this._countedError[type] = undefined;
      this._mediaAttempts[type] = 0;
      this._prePlayAttempts[type] = 0;
      this._episodeResume[type] = undefined;
      this._episodePlay[type] = undefined;
      if (type === "video") this._preloadAttempts = 0;
      this.playerLoading = false;
      this.clearStuck();
    },

    onMediaPlay(type) {
      this._playIntent[type] = true;
      this.armStuckCheck();
    },

    notePlayIntent(type, event) {
      // The user pressed Plyr's play button. Record intent even if the
      // element is in an error state and play() rejects without events,
      // so a successful retry can resume playback automatically.
      if (!event?.target?.closest?.('[data-plyr="play"]')) return;
      const firstPress = !this._playIntent[type];
      this._playIntent[type] = true;
      // First press on a dead element (pre-play repairs may be exhausted):
      // start the counted retry episode now.
      const el = this.$refs[this.mediaKey(type)];
      if (firstPress && el?.error && !this._retryPending?.[type]) {
        this.handleMediaFailure(type);
      }
    },

    onMediaPause(type) {
      // Error-driven pauses keep the resume intent; genuine pauses clear it.
      const el = this.$refs[this.mediaKey(type)];
      if (el && !el.error) {
        this._wasPlaying[type] = false;
        this._playIntent[type] = false;
      }
    },

    onMediaStuck() {
      // Last-resort check only. Slow networks and buffering are normal and
      // the browser retries range fetches itself; reloading an in-flight
      // or merely slow fetch throws away a good response and hammers the
      // CDN. Intervene only on a definite error, or when playback is
      // wanted but nothing is loading and nothing is playable.
      if (this.screen !== "playing") return;
      const type = this.activeMediaType();
      const el = this.$refs[this.mediaKey(type)];
      if (!el) return;
      if (el.error) {
        this.handleMediaFailure(type);
        return;
      }
      if (el.paused) return; // user paused on purpose; errors surface via @error
      if (el.readyState >= 3) return; // has data; buffering is acceptable
      if (el.networkState === 2) {
        // LOADING: a fetch is in flight. Trust it while it makes progress.
        // Exception: no bytes at all (readyState < 2) for ~16s means the
        // fetch hung rather than merely being slow; restart that one.
        let bufferedEnd = 0;
        try {
          bufferedEnd = el.buffered.length ? el.buffered.end(el.buffered.length - 1) : 0;
        } catch {}
        const snapshot = bufferedEnd + "@" + el.currentTime;
        this._stuckSnapshot = this._stuckSnapshot || {};
        this._loadingStuck = this._loadingStuck || {};
        if (el.readyState >= 2 || this._stuckSnapshot[type] !== snapshot) {
          this._stuckSnapshot[type] = snapshot;
          this._loadingStuck[type] = 0;
          this.armStuckCheck();
          return;
        }
        this._loadingStuck[type] = (this._loadingStuck[type] || 0) + 1;
        if (this._loadingStuck[type] < 4) {
          this.armStuckCheck();
          return;
        }
        this._loadingStuck[type] = 0;
        this.handleMediaFailure(type);
        return;
      }
      let bufferedEnd = 0;
      try {
        bufferedEnd = el.buffered.length ? el.buffered.end(el.buffered.length - 1) : 0;
      } catch {}
      const snapshot = bufferedEnd + "@" + el.currentTime;
      this._stuckSnapshot = this._stuckSnapshot || {};
      if (this._stuckSnapshot[type] === snapshot) {
        this.handleMediaFailure(type);
        return;
      }
      this._stuckSnapshot[type] = snapshot;
      this.armStuckCheck();
    },

    handleMediaFailure(type) {
      // One physical failure can surface via @error, the init check, and
      // the stuck timer. Count each distinct failed load only once.
      const el = this.$refs[this.mediaKey(type)];
      // Generation distinguishes loads: Alpine/Plyr may restore the clean
      // src mid-episode, so the URL alone cannot tell failures apart.
      const gen = this._loadGen?.[type] || 0;
      const stamp = el?.error ? gen + "|" + (el.getAttribute("src") || "") + "|" + el.error.code : null;
      if (stamp && this._countedError?.[type] === stamp) return;
      if (stamp) this._countedError[type] = stamp;
      if (this._retryPending?.[type]) return;
      const intent =
        this._episodePlay[type] || this._playIntent[type] || this._wasPlaying[type];
      if (!intent) {
        // Nobody has pressed play yet (e.g. toggled straight to the video
        // tab while the preload was failing). Repair quietly on a small
        // separate budget; the counted give-up budget starts when the
        // user actually tries to watch or listen. Once the small budget
        // is spent, fall through to the counted budget so a long-dead
        // player still escalates to fallback instead of sitting silent.
        this._prePlayAttempts[type] = (this._prePlayAttempts[type] || 0) + 1;
        if (this._prePlayAttempts[type] <= 4) {
          this._retryPending[type] = true;
          const epoch = this._mediaEpoch;
          const delay = [1000, 2500, 5000, 9000][this._prePlayAttempts[type] - 1] ?? 9000;
          this._retryTimer = setTimeout(() => {
            this._retryPending[type] = false;
            if (epoch !== this._mediaEpoch || this.screen !== "playing") return;
            if (type === this.activeMediaType()) {
              this.reloadMedia(type);
            } else if (type === "video") {
              this.repairPreload();
            }
          }, delay);
          return;
        }
      }
      this._mediaAttempts[type] = (this._mediaAttempts[type] || 0) + 1;
      const attempt = this._mediaAttempts[type];
      if (attempt > MEDIA_MAX_RETRIES) {
        this.giveUpMedia(type);
        return;
      }
      this._retryPending[type] = true;
      this.playerLoading = true;
      this.clearStuck();
      const epoch = this._mediaEpoch;
      const delay = MEDIA_RETRY_DELAYS[attempt - 1] ?? 0;
      this._retryTimer = setTimeout(() => {
        this._retryPending[type] = false;
        if (epoch !== this._mediaEpoch || this.screen !== "playing") return;
        if (type === this.activeMediaType()) {
          this.reloadMedia(type);
        } else if (type === "video") {
          this.repairPreload();
        }
      }, delay);
    },

    reloadMedia(type) {
      const el = this.$refs[this.mediaKey(type)];
      if (!el) return;
      // Sticky upward: intent may arrive after the episode started (user
      // presses play while the first retry is already in flight).
      const liveIntent = this._wasPlaying[type] ?? this._playIntent[type] ?? !el.paused;
      if (liveIntent) this._episodePlay[type] = true;
      const wasPlaying = !!this._episodePlay[type];
      // Restart clips at CLIP_START and audio at 0: the range that just
      // failed (often an uncached seek offset the CDN 503s) must not be
      // re-fetched on every retry. Only the full-opening view resumes in
      // place, since its ranges were just streamed successfully.
      let resumeAt = 0;
      if (type === "video" && this.fullOpening) {
        if (this._episodeResume[type] === undefined) {
          this._episodeResume[type] = Number.isFinite(el.currentTime) ? el.currentTime : 0;
        }
        resumeAt = this._episodeResume[type];
      }
      // Same clean URL every retry: the edge cache can serve good ranges
      // instantly, while a unique URL would force an origin fetch (and
      // another 503 coin flip) on every attempt.
      this._loadGen[type] = (this._loadGen[type] || 0) + 1;
      this._pendingLoadGen[type] = this._loadGen[type];
      if (window.__plyr?.media === el) {
        // Keep the existing Plyr instance. Destroying/recreating it moves
        // or clones the element, which drops Alpine's listeners until it
        // rebinds (so the next failure is missed and only the slow stuck
        // timer notices) and makes Plyr restore the pre-retry src. A plain
        // load() keeps listeners, controls, and clip range intact.
        this._startAt = undefined;
        const onMeta = () => {
          try {
            if (type === "video" && !this.fullOpening) {
              el.currentTime = CLIP_START;
            } else if (type === "video" && this.fullOpening && resumeAt > 0) {
              el.currentTime = Math.min(resumeAt, el.duration || resumeAt);
            }
          } catch {}
          if (wasPlaying) el.play().catch(() => {});
        };
        el.addEventListener("loadedmetadata", onMeta, { once: true });
        el.load();
      } else {
        if (type === "video" && !this.fullOpening) {
          this._startAt = CLIP_START;
        } else if (type === "video" && this.fullOpening && resumeAt > 0) {
          const seek = () => {
            try {
              el.currentTime = Math.min(resumeAt, el.duration || resumeAt);
            } catch {}
          };
          el.addEventListener("loadedmetadata", seek, { once: true });
        }
        this._resumePlay = wasPlaying;
        el.load();
        this.initPlyr(type, { force: true });
      }
      // Cover silent hangs where neither error nor waiting events fire.
      this.armStuckCheck();
    },

    giveUpMedia(type) {
      trackEvent("media-giveup", {
        type: type === "video" && this.fullOpening ? "full-video" : type,
      });
      this._mediaAttempts[type] = 0;
      this._prePlayAttempts[type] = 0;
      this._retryPending[type] = false;
      this._episodeResume[type] = undefined;
      this._episodePlay[type] = undefined;
      this._wasPlaying[type] = false;
      this._playIntent[type] = false;
      this.playerLoading = false;
      if (type === "video" && !this.fullOpening && this.current?.audio) {
        // Video host is really down: keep the round playable in audio mode
        // instead of leaving the player on a dead video.
        this.mode = "audio";
        return;
      }
      this.mediaStuck = true;
    },

    repairPreload() {
      // The preload is a nice-to-have until the user unlocks video; cap
      // silent repairs at two so a down CDN is not hammered for a player
      // nobody is watching yet. The unlock path retries with intent.
      if (this._preloadTimer) return;
      this._preloadAttempts = (this._preloadAttempts || 0) + 1;
      if (this._preloadAttempts > 2) return;
      const epoch = this._mediaEpoch;
      const delay = this._preloadAttempts <= 1 ? 1000 : 3000;
      this._preloadTimer = setTimeout(() => {
        this._preloadTimer = null;
        if (epoch !== this._mediaEpoch) return;
        const el = this.$refs.videoPlayer;
        if (!el) return;
        this._loadGen.video = (this._loadGen.video || 0) + 1;
        this._pendingLoadGen.video = this._loadGen.video;
        el.load();
      }, delay);
    },

    initPlyr(type, { force = false } = {}) {
      // No clearStuck() here: duplicate init calls (Alpine re-firing x-init
      // after Plyr moves the element) would cancel the stuck timer that
      // reloadMedia armed. onMediaStuck re-checks live element state, so a
      // timer outliving its player is harmless.
      if (type === "audio") {
        if (this.mode !== "audio") return;
        if (this.fullOpening) return;
      }
      if (type === "video") {
        if (this.mode !== "video" && !this.fullOpening) return;
      }
      const key = type === "audio" ? "audioPlayer" : "videoPlayer";
      this.$nextTick(() => {
        const el = this.$refs[key];
        if (!el) return;
        // Plyr moves/clones the element on setup, which can make Alpine
        // re-fire x-init for it. Skip duplicate inits for the same element
        // in the same state so they cannot clobber a recovery init
        // (which carries the resume position and play intent).
        const sig = [
          type,
          el.getAttribute("src") || "",
          this.fullOpening ? "full" : "clip",
          getComputedStyle(document.documentElement).colorScheme,
        ].join("|");
        if (!force && this._plyrInflightEl === el) return;
        if (!force && window.__plyr?.media === el && this._plyrSigEl === el && this._plyrSig === sig) return;
        // A load we just started may still show the previous load's error
        // until its selection task runs; only a settled error is a failure.
        if (el.error && this._pendingLoadGen?.[type] === undefined) {
          // Element is in a failed state (e.g. preload 503d): recover it
          // through the retry path instead of wrapping a dead element.
          // If @error already counted this failure and scheduled a retry,
          // do not count it again.
          if (!this._retryPending?.[type]) this.handleMediaFailure(type);
          return;
        }
        el.preload = "auto"; // resetMedia() sets "none"; restore so clips buffer eagerly
        this.playerLoading = true;
        const startAt = this._startAt;
        this._startAt = undefined;
        const resumePlay = this._resumePlay;
        this._resumePlay = false;
        this._plyrInflightEl = el;
        createPlyr(el, type, { clip: !this.fullOpening, startAt }).then((player) => {
          if (this._plyrInflightEl === el) this._plyrInflightEl = null;
          if (player) {
            this._plyrSig = sig;
            this._plyrSigEl = el;
          }
          if (!this._mediaAttempts?.[type]) this.playerLoading = false;
          if (player && resumePlay) player.play().catch(() => {});
        });
        if (type === "audio") {
          this.setVideoPreload();
        }
      });
    },

    clampSeek(el) {
      if (this.fullOpening) return;
      if (el.currentTime < CLIP_START || el.currentTime > CLIP_END) {
        el.currentTime = Math.min(Math.max(el.currentTime, CLIP_START), CLIP_END);
      }
    },

    stopAtEnd(el) {
      if (this.fullOpening) return;
      if (el.currentTime >= CLIP_END) el.pause();
    },

    restartIfNearEnd(el) {
      if (this.fullOpening) return;
      if (el.currentTime >= CLIP_END - 2) el.currentTime = CLIP_START;
    },

    setVideoPreload() {
      const videoEl = this.$refs.videoPlayer;
      if (!videoEl || videoEl.dataset.preloadArmed) return;
      videoEl.dataset.preloadArmed = "1";
      // Buffer from the clip start (25s), not 0s, so unlocking video plays instantly.
      videoEl.preload = "auto";
      this._pendingLoadGen.video = this._loadGen.video;
      videoEl.load();
      const bufferFromStart = () => {
        if (videoEl.currentTime < CLIP_START) {
          videoEl.currentTime = CLIP_START;
        }
      };
      if (videoEl.readyState >= 1) {
        bufferFromStart();
      } else {
        videoEl.addEventListener("loadedmetadata", bufferFromStart, {
          once: true,
        });
      }
    },

    // Warm the next round's audio while the current round plays.
    prefetchNext() {
      try {
        const next = this.rounds[this.round]; // round is 1-based
        if (!next?.audio) return;
        if (!this._prefetchEl) {
          this._prefetchEl = new Audio();
          this._prefetchEl.preload = "auto";
        }
        if (this._prefetchEl.src !== next.audio) {
          this._prefetchEl.src = next.audio;
        }
      } catch {}
    },

    switchToVideo() {
      if (!this.videoUnlocked) {
        this.videoUnlocked = true;
      }
      this.mode = "video";
    },

    openFullOpening() {
      this.fullOpening = true;
      this.clearStuck();
      this.$nextTick(() => {
        const video = this.$refs.videoPlayer;
        if (!video) return;
        if (video.error) {
          video.load();
        }
        createPlyr(video, "video", { clip: false });
        video.currentTime = 0;
        video.play().catch(() => {});
      });
    },

    async ensureFullDataset() {
      if (this.dataset.length && this.dataset[0]?.video !== undefined) {
        return this.dataset;
      }
      this._fullDataset ??= fetch("/data/openings.json")
        .then((r) => {
          if (!r.ok) throw new Error("Failed to load data");
          return r.json();
        })
        .then((data) => {
          this.dataset = data;
          this.genres = countGenres(data).filter((g) => g.count > 50);
          return data;
        })
        .catch((e) => {
          this._fullDataset = null;
          throw e;
        });
      return this._fullDataset;
    },

    async startGame() {
      preloadPlyr();
      this.resetMedia();
      this.loading = true;
      this.dataError = "";

      const run = (data) => {
        const { rankMin, rankMax } = this.rankBounds;
        this.pool = filterPool(data, {
          rankMin,
          rankMax,
          genres: this.selectedGenres,
        });

        if (this.pool.length < this.totalRounds) {
          this.dataError =
            "Not enough anime match your criteria (need at least 5). Try broadening your filters.";
          this.loading = false;
          return;
        }
        this.rounds = shuffle([...this.pool]).slice(0, this.totalRounds);
        this.round = 1;
        this.score = 0;
        this.results = [];
        this.answered = false;
        this.guess = "";
        this.searchResults = [];
        this.invalidGuess = false;
        this.fullOpening = false;
        this.mode = "audio";
        this.videoUnlocked = false;
        this.current = this.rounds[0];
        this.screen = "playing";
        this.loading = false;
        this.coverUrl = null;
        this.prefetchNext();
        trackEvent(
          "game-start",
          buildGameStartData({
            listMode: this.listMode,
            difficultyLevel: this.difficultyLevel,
            difficulty: this.difficulty,
            listSource: this.listSource,
            selectedGenres: this.selectedGenres,
          })
        );
      };

      if (this.listMode === "mylist") {
        run(this.listPool);
      } else {
        try {
          run(await this.ensureFullDataset());
        } catch {
          this.dataError = "Failed to load game data. Please try again.";
          this.loading = false;
        }
      }
    },

    filterSearch() {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this.searchNow(), 120);
    },

    searchNow() {
      this.searchHighlight = null;
      if (!this.guess.trim()) {
        this.searchResults = [];
        return;
      }
      const input = this.$refs.searchInput;
      if (input) {
        const rect = input.getBoundingClientRect();
        this.suggestAbove = window.innerHeight - rect.bottom < 200;
      }
      const seen = new Set();
      this.searchResults = matchTitles(this.pool, this.guess)
        .filter((a) => {
          if (seen.has(a.name)) return false;
          seen.add(a.name);
          return true;
        })
        .map((a) => ({
          name: a.titles?.[0] || a.name,
          english: a.name_english || null,
        }))
        .slice(0, 5);
    },

    selectGuess(result) {
      this.guess = result.name;
      this.searchResults = [];
      this.searchHighlight = null;
      this.invalidGuess = false;
      this.submitAnswer();
    },

    closeSearch() {
      this.searchResults = [];
      this.searchHighlight = null;
    },

    moveHighlight(dir) {
      const last = this.searchResults.length - 1;
      if (last < 0) return;
      if (this.searchHighlight === null) {
        this.searchHighlight = dir > 0 ? 0 : last;
      } else {
        this.searchHighlight = Math.min(
          Math.max(this.searchHighlight + dir, 0),
          last
        );
      }
    },

    searchEnter() {
      const result = this.searchResults[this.searchHighlight];
      if (result) {
        this.selectGuess(result);
      } else {
        this.submitAnswer();
      }
    },

    isValidGuess(text) {
      if (!text.trim()) return false;
      return this.pool.some((a) =>
        (a.titles || [a.name]).some((t) => titlesEqual(t, text))
      );
    },

    submitAnswer() {
      if (this.answered) return;
      if (!this.guess.trim()) {
        this.isCorrect = false;
        this.invalidGuess = false;
      } else {
        if (!this.isValidGuess(this.guess)) {
          this.invalidGuess = true;
          return;
        }
        this.invalidGuess = false;
        const titles = this.current.titles || [this.current.name];
        this.isCorrect = titles.some((t) => titlesEqual(t, this.guess));
      }
      this.answered = true;
      this.correctTitle = this.current.name;
      const points = this.isCorrect
        ? this.videoUnlocked
          ? POINTS_VIDEO
          : POINTS_AUDIO
        : 0;
      this.score += points;
      this.results.push({
        correct: this.isCorrect,
        points,
        title: this.current.name,
      });
      this.searchResults = [];
      this.searchHighlight = null;
      const malId = this.current.mal_id;
      const embedded = this.current.cover;
      const cached = readCache()[malId];
      if (embedded) {
        this.coverUrl = embedded;
        writeEntry(malId, embedded);
      } else if (cached) {
        this.coverUrl = cached;
      } else {
        this.coverLoading = true;
        fetchCover(malId)
          .then((url) => {
            if (url) {
              writeEntry(malId, url);
              this.coverUrl = url;
            }
            this.coverLoading = false;
          })
          .catch(() => {
            this.coverLoading = false;
          });
      }
    },

    nextRound() {
      if (this.round >= this.totalRounds) {
        if (this.score > this.highScore) {
          this.highScore = this.score;
          localStorage.setItem(
            "openingGuessr_highScore",
            String(this.score)
          );
        }
        trackEvent(
          "game-complete",
          buildGameCompleteData({
            score: this.score,
            results: this.results,
          })
        );
        this.fullOpening = false;
        this.screen = "result";
        return;
      }
      this.round++;
      this.current = this.rounds[this.round - 1];
      this.answered = false;
      this.guess = "";
      this.searchResults = [];
      this.invalidGuess = false;
      this.mode = "audio";
      this.videoUnlocked = false;
      this.resetMedia();
      this.coverUrl = null;
      this.fullOpening = false;
      this.prefetchNext();
      this.$nextTick(() => this.initPlyr("audio"));
    },

    backToMenu() {
      this.resetMedia();
      this.selectedGenres = [];
      this.fullOpening = false;
      this.screen = "menu";
    },
  }));
});
