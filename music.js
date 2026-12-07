// Background music that follows the ship: looping tracks for each setting,
// crossfaded as she moves, plus a synthesised "tension" drone that fades in
// as the crew's health falls. A setting with more than one track crossfades
// to the next every ROTATE_MS; a stop at the pause menu picks up the same
// track again, so pausing doesn't skip the music on.
//
// Owned by SoundManager (sound.js), and an observer in the same way: nothing
// in the game calls it. SoundManager calls update() from its state poll and
// attach() once its AudioContext exists (after the first user gesture).
// Music is a viewing preference, not game state, so none of it is saved or
// rewound.
//
// Tracks are streamed through <audio> elements routed into Web Audio
// (a MediaElementSource each), rather than decoded whole into AudioBuffers:
// a four-minute track decoded is ~80 MB of samples, streamed it is next to
// nothing. Only the track playing, and one fading out, are ever running.
// server.js answers Range requests so the browser can stream and loop them.

class MusicPlayer {
    constructor(sound) {
        this.sound = sound;

        // The tracks for each mood, taken in turn. `level` (0–1) trims tracks
        // mastered at different loudness to sit at a similar level — tune by
        // ear. Credits are in CREDITS.md.
        const T = 'audio/music/';
        this.TRACKS = {
            menu:   [{ src: T + 'menu.mp3',    level: 1 },      // main menu and pause menu
                     { src: T + 'menu2.ogg',   level: 1 }],
            yard:   [{ src: T + 'yard.ogg',    level: 1 },      // berthed at Harlow's Salvage
                     { src: T + 'yard2.ogg',   level: 0.9 }],
            port:   [{ src: T + 'port.ogg',    level: 0.85 },   // berthed at Port Carrow
                     { src: T + 'port2.mp3',   level: 0.85 }],
            flight: [{ src: T + 'flight.mp3',  level: 0.85 },   // in flight between them
                     { src: T + 'flight2.mp3', level: 0.8 }],
        };
        // Shown in the Sounds panel. All CC0 except Through Space (CC-BY-SA 3.0),
        // which must stay credited. `artist` is null where the file names none.
        this.CREDITS = [
            { title: 'Crystal Cave',       artist: null,             use: 'Menus' },
            { title: 'Galactic Temple',    artist: 'YD',             use: 'Menus' },
            { title: 'Observing The Star', artist: 'YD',             use: 'Salvage yard' },
            { title: 'Insistent Background Loop', artist: null,             use: 'Salvage yard' },
            { title: 'Through Space',      artist: 'Maxstack',       use: 'Port' },
            { title: 'Sirens in Darkness', artist: 'The Cynic Project', use: 'Port' },
            { title: 'Magic Space',        artist: null,             use: 'Flight' },
            { title: 'Creepy',             artist: null,             use: 'Flight' },
        ];

        this.FADE_S = 3;            // crossfade between tracks
        this.ROTATE_MS = 4 * 60 * 1000; // real time on one track before the next, where there's a choice
        this.PAUSE_AFTER_MS = 4000; // a faded-out track is paused once it's silent

        // Tension: none while every living crew member is at or above the
        // warning line (80%), full by the unconscious line (20%).
        this.TENSION_FROM_HEALTH = 80;
        this.TENSION_FULL_HEALTH = 20;
        this.TENSION_DUCK = 0.35;   // the track drops this much under full tension

        this.ctx   = null;
        this.out   = null;   // the music channel's gain → SoundManager's master
        this.decks = {};     // track src → { el, gain, level, pauseTimer }
        this.turn  = {};     // mood → index of the track it last played
        this.mood    = null; // what the game calls for right now
        this.playingMood = null; // the mood being played (null = silent)
        this.current = null; // src of the track being played (null = silent)
        this.startedAt = 0;  // Date.now() when the current track was chosen
        this.place = null;   // { mood, track } last played outside the menu
        this.last  = null;   // { mood, track } last played at all (for coming back from silence)
        this.tension = 0;
    }

    // ── What to play ────────────────────────────────────────────────────────

    moodFor(game = this.sound.game) {
        if (!game.gameActive || game.gamePaused) return 'menu';
        if (game.logistics.isFlying()) return 'flight';
        return game.logistics.berth() === 'port' ? 'port' : 'yard';
    }

    // 0–1 from the worst-off living crew member. The dead don't count: the
    // drone is about the crew who can still be saved.
    tensionFor(game = this.sound.game) {
        if (!game.gameActive || game.gamePaused) return 0;
        const living = (game.crewManifest || []).filter(m => !m.dead);
        if (!living.length) return 0;
        const worst = Math.min(...living.map(m => m.health ?? 100));
        const span  = this.TENSION_FROM_HEALTH - this.TENSION_FULL_HEALTH;
        return Math.max(0, Math.min(1, (this.TENSION_FROM_HEALTH - worst) / span));
    }

    // Music is off when sound is, or when its own slider is at zero.
    audible() {
        return this.sound.enabled && this.sound.settings.music > 0;
    }

    // ── Plumbing ────────────────────────────────────────────────────────────

    attach(ctx, master) {
        this.ctx = ctx;
        this.out = ctx.createGain();
        this.out.gain.value = this.sound.channelGain('music');
        this.out.connect(master);
        this._buildTension();
        this.update();
    }

    // The next of a mood's tracks, taking them in turn.
    _nextTrack(mood) {
        const list = this.TRACKS[mood];
        const i = ((this.turn[mood] ?? -1) + 1) % list.length;
        this.turn[mood] = i;
        return list[i];
    }

    // The track for arriving in a mood: the one that was playing there if the
    // music was only switched off and on (the slider, or sounds off) or we are
    // only back from the menu; otherwise the next in turn (so each visit to the
    // menu itself plays the other menu track).
    _trackFor(mood) {
        if (this.playingMood === null && this.last?.mood === mood) return this.last.track;
        if (mood !== 'menu' && this.place?.mood === mood) return this.place.track;
        return this._nextTrack(mood);
    }

    _switchTo(mood, track) {
        if (this.current && this.current !== track?.src) this._fadeOut(this.current);
        if (track) this._fadeIn(track);
        this.playingMood = mood;
        this.current     = track ? track.src : null;
        this.startedAt   = Date.now();
        if (track) this.last = { mood, track };
        if (track && mood !== 'menu') this.place = { mood, track };
    }

    _deck(track) {
        if (this.decks[track.src]) return this.decks[track.src];
        const el = new Audio(track.src);
        el.loop    = true;
        el.preload = 'auto';
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        this.ctx.createMediaElementSource(el).connect(gain).connect(this.out);
        return (this.decks[track.src] = { el, gain, level: track.level, pauseTimer: null });
    }

    _fadeIn(track) {
        const deck = this._deck(track);
        clearTimeout(deck.pauseTimer);
        deck.pauseTimer = null;
        this._play(deck);
        this._setDeckLevel(track.src, this.FADE_S / 3);
    }

    // play() is refused until the page has had a click or key press that
    // counts as one (and on some browsers for a new element made outside one),
    // so update() keeps asking while the current track stands paused.
    _play(deck) {
        if (deck.starting) return;
        deck.starting = true;
        deck.el.play()
            .catch(() => { /* not allowed yet, or no file — asked again on the next poll */ })
            .finally(() => { deck.starting = false; });
    }

    _fadeOut(src) {
        const deck = this.decks[src];
        if (!deck) return;
        deck.gain.gain.setTargetAtTime(0, this.ctx.currentTime, this.FADE_S / 3);
        clearTimeout(deck.pauseTimer);
        deck.pauseTimer = setTimeout(() => { deck.el.pause(); deck.pauseTimer = null; }, this.PAUSE_AFTER_MS);
    }

    _setDeckLevel(src, timeConstant) {
        const deck = this.decks[src];
        if (!deck) return;
        const level = deck.level * (1 - this.TENSION_DUCK * this.tension);
        deck.gain.gain.setTargetAtTime(level, this.ctx.currentTime, timeConstant);
    }

    // Called on every SoundManager poll and whenever the mix changes.
    update() {
        const game = this.sound.game;
        this.mood    = this.moodFor(game);
        this.tension = this.tensionFor(game);
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        this.out.gain.setTargetAtTime(this.sound.channelGain('music'), now, 0.05);

        const want = this.audible() ? this.mood : null;
        if (want !== this.playingMood) {
            this._switchTo(want, want ? this._trackFor(want) : null);
        } else if (want && this.TRACKS[want].length > 1 && Date.now() - this.startedAt >= this.ROTATE_MS) {
            this._switchTo(want, this._nextTrack(want));
        } else if (want) {
            const deck = this.decks[this.current];
            if (deck && deck.el.paused) this._play(deck); // refused earlier: try again
            this._setDeckLevel(this.current, 1.5);        // follow the tension duck
        }
        this._applyTension(want ? this.tension : 0);
    }

    // ── Tension drone ───────────────────────────────────────────────────────
    // A low pair a semitone apart (they beat against each other, slowly and
    // uneasily) through a lowpass that opens as tension rises, plus a faint
    // high pair doing the same. A slow swell keeps it breathing. Built once,
    // always running, faded by level — silent at zero tension.

    _buildTension() {
        const ctx = this.ctx;
        this.tensionOut = ctx.createGain();
        this.tensionOut.gain.value = 0;

        const swell = ctx.createGain();
        swell.gain.value = 0.8;
        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.frequency.value = 0.07;
        lfoDepth.gain.value = 0.2;
        lfo.connect(lfoDepth).connect(swell.gain);
        lfo.start();

        this.tensionFilter = ctx.createBiquadFilter();
        this.tensionFilter.type = 'lowpass';
        this.tensionFilter.frequency.value = 250;
        this.tensionFilter.Q.value = 0.7;

        [[55, 1, 'triangle'], [58.27, 0.9, 'triangle'], [110, 0.35, 'sawtooth'],
         [1244.5, 0.04, 'sine'], [1318.5, 0.035, 'sine']].forEach(([freq, level, type]) => {
            const osc = ctx.createOscillator();
            const g   = ctx.createGain();
            osc.type = type;
            osc.frequency.value = freq;
            g.gain.value = level;
            // The high shimmer skips the lowpass, or it would never be heard.
            osc.connect(g).connect(freq > 1000 ? swell : this.tensionFilter);
            osc.start();
        });
        this.tensionFilter.connect(swell);
        swell.connect(this.tensionOut).connect(this.out);
    }

    _applyTension(level) {
        if (!this.tensionOut) return;
        const now = this.ctx.currentTime;
        this.tensionOut.gain.setTargetAtTime(level * 0.12, now, 2);
        this.tensionFilter.frequency.setTargetAtTime(250 + level * 650, now, 2);
    }
}
