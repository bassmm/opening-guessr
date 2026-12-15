import { loadPool } from "./mal-pool.js";
import { readCache, writeEntry } from "./cover-cache.js";
import { fetchCover } from "./cover-fetch.js";
import { countGenres, filterPool, matchTitles, shuffle, titlesEqual } from "./pool-utils.js";
import { initPlyr as createPlyr, destroyPlyr, preloadPlyr, CLIP_START, CLIP_END } from "./plyr.js";
import { checkStuckState, nextRetryDelay, STUCK_CHECK_INTERVAL_MS } from "./media-recovery.js";
import { buildGameCompleteData, buildGameStartData, trackEvent } from "./analytics.js";

const POINTS_AUDIO = 1000;
const POINTS_VIDEO = 500;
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
    playersReady: { audio: false, video: false },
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
      this._players = { audio: null, video: null };
      this._media = { audio: this._freshMediaState(), video: this._freshMediaState() };
      this._stuckTimer = null;
      this._stuckSnapshot = null;
      this._stalledChecks = 0;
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
        if (val === old || this.screen !== "playing" || this.fullOpening) return;
        this.$refs[this.mediaKey(old)]?.pause();
        this.clearStuck();
        const target = val === "video" ? "video" : "audio";
        const el = this.$refs[this.mediaKey(target)];
        const state = this._media[target];
        if (el?.error && state && el.getAttribute("src") === this.mediaUrl(target)) {
          clearTimeout(state.timer);
          state.timer = null;
          state.attempts = 0;
          this.reloadMedia(target);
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

    _freshMediaState() {
      return {
        attempts: 0,
        timer: null,
        wantPlay: false,
        pendingSeek: null,
        clipPositioned: false,
      };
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

    mountPlayer(type) {
      const el = this.$refs[this.mediaKey(type)];
      if (!el) return;
      createPlyr(el, type, { clip: type === "video" && !this.fullOpening }).then((player) => {
        if (!player) return;
        if (!el.isConnected || this.screen !== "playing") {
          if (this._players[type] !== player) destroyPlyr(player);
          return;
        }
        this._players[type] = player;
        this.playersReady[type] = true;
        if (type === "video") {
          player.setClip(!this.fullOpening);
          if (el.readyState >= 1 && !this.fullOpening && !this._media.video.clipPositioned) {
            this.onMediaLoadedMetadata("video");
          }
        }
      });
    },

    resetRoundMedia() {
      this.clearStuck();
      this._mediaEpoch = (this._mediaEpoch || 0) + 1;
      for (const type of ["audio", "video"]) {
        clearTimeout(this._media[type]?.timer);
        this._media[type] = this._freshMediaState();
        const el = this.$refs[this.mediaKey(type)];
        if (!el) continue;
        el.pause();
        if (type === "video" && el.hasAttribute("src")) {
          el.removeAttribute("src");
          el.load();
        }
        el.preload = type === "video" ? "metadata" : "auto";
      }
      this._players.video?.setClip(true);
    },

    teardownPlayers() {
      this.clearStuck();
      this._mediaEpoch = (this._mediaEpoch || 0) + 1;
      for (const type of ["audio", "video"]) {
        clearTimeout(this._media[type]?.timer);
        this._media[type] = this._freshMediaState();
        const el = this.$refs[this.mediaKey(type)];
        if (el) el.pause();
        destroyPlyr(this._players[type]);
        this._players[type] = null;
      }
      this.playersReady = { audio: false, video: false };
    },

    mediaSnapshot(el) {
      let bufferedEnd = 0;
      try {
        if (el.buffered.length) {
          bufferedEnd = el.buffered.end(el.buffered.length - 1);
        }
      } catch {}
      return `${bufferedEnd.toFixed(2)}@${el.currentTime.toFixed(2)}`;
    },

    armStuckCheck(type) {
      if (this.screen !== "playing" || type !== this.activeMediaType()) return;
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || el.error || !state) return;
      const wanted = !el.paused || state.wantPlay;
      if (!wanted || this._stuckTimer) return;
      if (this._stuckSnapshot === null) {
        this._stuckSnapshot = this.mediaSnapshot(el);
        this._stalledChecks = 0;
      }
      const epoch = this._mediaEpoch;
      this._stuckTimer = setTimeout(() => {
        this._stuckTimer = null;
        if (epoch !== this._mediaEpoch) return;
        this.onStuckCheck(type);
      }, STUCK_CHECK_INTERVAL_MS);
    },

    onStuckCheck(type) {
      if (this.screen !== "playing" || type !== this.activeMediaType()) {
        this.clearStuck();
        return;
      }
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || !state) {
        this.clearStuck();
        return;
      }
      const snapshot = this.mediaSnapshot(el);
      const progressed = this._stuckSnapshot !== null && this._stuckSnapshot !== snapshot;
      this._stuckSnapshot = snapshot;
      const verdict = checkStuckState({
        error: el.error,
        wanted: !el.paused || Boolean(state.wantPlay),
        readyState: el.readyState,
        progressed,
        stalledChecks: this._stalledChecks,
      });
      if (verdict === "defer") return;
      if (verdict === "idle") {
        this.clearStuck();
        return;
      }
      if (verdict === "progress") {
        this._stalledChecks = 0;
        this.armStuckCheck(type);
        return;
      }
      if (verdict === "wait") {
        this._stalledChecks += 1;
        this.armStuckCheck(type);
        return;
      }
      this.mediaStuck = true;
    },

    clearStuck() {
      clearTimeout(this._stuckTimer);
      this._stuckTimer = null;
      this._stuckSnapshot = null;
      this._stalledChecks = 0;
      this.mediaStuck = false;
    },

    onMediaLoadedMetadata(type) {
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || !state) return;
      if (type === "video" && !this.fullOpening && !state.clipPositioned) {
        state.clipPositioned = true;
        el.preload = "auto";
        const dur = el.duration;
        const start = Number.isFinite(dur) ? Math.min(CLIP_START, dur) : CLIP_START;
        const end = Number.isFinite(dur) ? Math.min(CLIP_END, dur) : CLIP_END;
        if (el.currentTime < start || el.currentTime > end) {
          try {
            el.currentTime = start;
          } catch {}
        }
      } else if (state.pendingSeek != null) {
        const dur = el.duration;
        const target = Number.isFinite(dur) ? Math.min(state.pendingSeek, dur) : state.pendingSeek;
        state.pendingSeek = null;
        try {
          el.currentTime = target;
        } catch {}
      }
      if (type === this.activeMediaType() && state.wantPlay && el.paused) {
        el.play().catch(() => {});
      }
    },

    onMediaPlay(type) {
      const state = this._media[type];
      if (!state) return;
      state.wantPlay = true;
      if (type === this.activeMediaType()) {
        this.armStuckCheck(type);
      }
    },

    onMediaPlaying(type) {
      const state = this._media[type];
      if (state) {
        state.attempts = 0;
        state.pendingSeek = null;
      }
      if (type === this.activeMediaType()) {
        this.clearStuck();
      }
    },

    onMediaPause(type) {
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || el.error || !state) return;
      state.wantPlay = false;
      if (type === this.activeMediaType()) {
        this.clearStuck();
      }
    },

    onPlayerClick(type, event) {
      if (!event?.target?.closest?.('[data-plyr="play"], .plyr__video-wrapper')) return;
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el?.error || !state) return;
      state.wantPlay = true;
      if (!state.timer) {
        state.attempts = 0;
        this.clearStuck();
        this.reloadMedia(type);
      }
    },

    onMediaError(type) {
      if (this.screen !== "playing") return;
      if (type !== this.activeMediaType()) return;
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || !el.error || !state) return;
      if (!el.getAttribute("src") || !this.mediaUrl(type)) return;
      if (state.timer) return;

      if (
        this.fullOpening &&
        state.pendingSeek == null &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        state.pendingSeek = el.currentTime;
      }

      const delay = nextRetryDelay(state.attempts);
      if (delay === null) {
        trackEvent("media-giveup", {
          type: type === "video" && this.fullOpening ? "full-video" : type,
        });
        this.mediaStuck = true;
        return;
      }

      state.attempts += 1;
      const epoch = this._mediaEpoch;
      state.timer = setTimeout(() => {
        state.timer = null;
        if (epoch !== this._mediaEpoch || this.screen !== "playing") return;
        this.reloadMedia(type);
      }, delay);
    },

    reloadMedia(type) {
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || !state) return;
      if (type === "video" && !this.fullOpening) {
        state.clipPositioned = false;
      }
      el.preload = type === "video" && !this.fullOpening ? "metadata" : "auto";
      el.load();
      if (type === this.activeMediaType() && state.wantPlay) {
        this.armStuckCheck(type);
      }
    },

    retryMedia() {
      const type = this.activeMediaType();
      const el = this.$refs[this.mediaKey(type)];
      const state = this._media[type];
      if (!el || !state) return;
      clearTimeout(state.timer);
      state.timer = null;
      state.attempts = 0;
      state.wantPlay = true;
      if (
        this.fullOpening &&
        state.pendingSeek == null &&
        Number.isFinite(el.currentTime) &&
        el.currentTime > 0
      ) {
        state.pendingSeek = el.currentTime;
      }
      this.clearStuck();
      this.reloadMedia(type);
    },

    clampSeek(el) {
      if (this.fullOpening || !Number.isFinite(el.duration) || el.duration <= 0) return;
      const start = Math.min(CLIP_START, el.duration);
      const end = Math.min(CLIP_END, el.duration);
      if (el.currentTime < start || el.currentTime > end) {
        el.currentTime = Math.min(Math.max(el.currentTime, start), end);
      }
    },

    stopAtEnd(el) {
      if (this.fullOpening) return;
      if (el.currentTime >= CLIP_END) el.pause();
    },

    restartIfNearEnd(el) {
      if (this.fullOpening) return;
      if (el.currentTime >= CLIP_END - 2) {
        el.currentTime = Math.min(CLIP_START, el.duration || CLIP_START);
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
      const url = this.mediaUrl("video");
      if (!url) return;
      this.fullOpening = true;
      this.clearStuck();
      this.$refs.audioPlayer?.pause();
      const video = this.$refs.videoPlayer;
      const state = this._media.video;
      if (!video || !state) return;
      clearTimeout(state.timer);
      state.timer = null;
      state.attempts = 0;
      state.wantPlay = true;
      state.pendingSeek = 0;
      video.preload = "auto";
      this._players.video?.setClip(false);
      if (video.getAttribute("src") !== url) {
        video.setAttribute("src", url);
        video.play().catch(() => {});
        this.armStuckCheck("video");
      } else if (video.error || (video.readyState === 0 && video.networkState !== 2)) {
        video.load();
        this.armStuckCheck("video");
      } else if (video.readyState >= 1) {
        state.pendingSeek = null;
        video.currentTime = 0;
        video.play().catch(() => {});
      } else {
        this.armStuckCheck("video");
      }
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
      this.teardownPlayers();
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
        this.teardownPlayers();
        this.fullOpening = false;
        this.screen = "result";
        return;
      }
      this.resetRoundMedia();
      this.round++;
      this.current = this.rounds[this.round - 1];
      this.answered = false;
      this.guess = "";
      this.searchResults = [];
      this.invalidGuess = false;
      this.fullOpening = false;
      this.mode = "audio";
      this.videoUnlocked = false;
      this.coverUrl = null;
      this.prefetchNext();
    },

    backToMenu() {
      this.teardownPlayers();
      this.selectedGenres = [];
      this.fullOpening = false;
      this.screen = "menu";
    },
  }));
});
