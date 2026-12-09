import { loadPool } from "./mal-pool.js";
import { readCache, writeEntry } from "./cover-cache.js";
import { fetchCover } from "./cover-fetch.js";
import { countGenres, filterPool, matchTitles, shuffle, titlesEqual } from "./pool-utils.js";
import { initPlyr as createPlyr, preloadPlyr, CLIP_START, CLIP_END } from "./plyr.js";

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
        }
      } catch (e) {
        this.listPool = [];
        this.listGenres = [];
        this.listError = e.message || "Failed to load anime list.";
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
      clearTimeout(this._stuckTimer);
      this._stuckTimer = setTimeout(() => {
        this.mediaStuck = true;
      }, 4000);
    },

    clearStuck() {
      clearTimeout(this._stuckTimer);
      this.mediaStuck = false;
    },

    retryMedia() {
      const isVideo = this.mode === "video" || this.fullOpening;
      this.$refs[isVideo ? "videoPlayer" : "audioPlayer"].load();
      this.initPlyr(isVideo ? "video" : "audio");
    },

    initPlyr(type) {
      this.clearStuck();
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
        el.preload = "auto"; // resetMedia() sets "none"; restore so clips buffer eagerly
        this.playerLoading = true;
        createPlyr(el, type, { clip: !this.fullOpening }).then(() => {
          this.playerLoading = false;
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
        this.mode = "audio";
        this.videoUnlocked = false;
        this.current = this.rounds[0];
        this.screen = "playing";
        this.loading = false;
        this.coverUrl = null;
        this.prefetchNext();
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
