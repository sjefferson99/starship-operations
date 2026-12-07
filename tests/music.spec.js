// E2E coverage for music.js. As with sound.spec.js, audio output can't be
// asserted, so these check the decisions: which mood the game calls for,
// which track is asked to play, how tense things are, and that the server
// streams the tracks (Range requests) the way <audio> needs.
const { expect } = require('@playwright/test');
const { test, startNewGame } = require('./helpers.js');

const freeze = page => page.evaluate(() => window.game._stopTimer());
const music  = page => page.evaluate(() => {
    const m = window.sound.music;
    m.update();
    return { mood: m.mood, current: m.current, tension: m.tension };
});

test.describe('music', () => {
    test('the title card asks for the click that lets sound start, and the main menu then has its music', async ({ page }) => {
        await page.addInitScript(() => localStorage.removeItem('starshipOps.titleCardOff'));
        await page.goto('/');
        await expect(page.locator('#title-card')).toBeVisible();
        expect(await page.evaluate(() => !!window.sound.ctx)).toBe(false);

        await page.click('#title-card');
        await expect(page.locator('#title-card')).toHaveCount(0);
        const state = await page.evaluate(() => ({ ctx: !!window.sound.ctx, current: window.sound.music.current }));
        expect(state.ctx).toBe(true);
        expect(state.current).toMatch(/^audio\/music\/menu2?\.(mp3|ogg)$/);
        await expect(page.locator('#new-game-btn')).toBeVisible();
    });

    test('a key press gets past the title card too', async ({ page }) => {
        await page.addInitScript(() => localStorage.removeItem('starshipOps.titleCardOff'));
        await page.goto('/');
        await page.keyboard.press('Space');
        await expect(page.locator('#title-card')).toHaveCount(0);
        expect(await page.evaluate(() => !!window.sound.ctx)).toBe(true);
    });

    test('browser shortcuts pass the title card by, and keys that cannot start sound leave it up', async ({ page }) => {
        await page.addInitScript(() => localStorage.removeItem('starshipOps.titleCardOff'));
        await page.goto('/');

        // A shortcut's default isn't cancelled (the browser still gets Ctrl+R, F5…).
        const prevented = await page.evaluate(() => ['r', 'F5'].map(key => {
            const e = new KeyboardEvent('keydown', { key, ctrlKey: key === 'r', bubbles: true, cancelable: true });
            document.dispatchEvent(e);
            return e.defaultPrevented;
        }));
        expect(prevented).toEqual([false, false]);

        await page.keyboard.press('Escape');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift');
        await expect(page.locator('#title-card')).toBeVisible();

        await page.keyboard.press('Enter');
        await expect(page.locator('#title-card')).toHaveCount(0);
    });

    test('menu music before a game, then the track for wherever the ship is', async ({ page }) => {
        await page.goto('/');
        expect((await music(page)).mood).toBe('menu');

        await startNewGame(page);
        await freeze(page);
        expect(await music(page)).toMatchObject({ mood: 'yard', current: 'audio/music/yard.ogg' });

        await page.evaluate(() => { window.game.berth = 'port'; });
        expect(await music(page)).toMatchObject({ mood: 'port', current: 'audio/music/port.ogg' });

        await page.evaluate(() => { window.game.gamePaused = true; });
        const paused = await music(page);
        expect(paused.mood).toBe('menu');
        expect(paused.current).toMatch(/^audio\/music\/menu2?\.(mp3|ogg)$/);

        // Back from the pause menu: the same track as before, not the next.
        await page.evaluate(() => { window.game.berth = 'yard'; window.game.gamePaused = false; });
        await music(page);
        await page.evaluate(() => { window.game.gamePaused = true; });
        await music(page);
        await page.evaluate(() => { window.game.gamePaused = false; });
        expect(await music(page)).toMatchObject({ mood: 'yard', current: 'audio/music/yard2.ogg' });
    });

    test('a place with more than one track crossfades to the next every few minutes', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        const tracks = await page.evaluate(() => {
            const g = window.game, m = window.sound.music, out = [];
            const later = () => { m.startedAt -= m.ROTATE_MS; m.update(); out.push(m.current); };
            m.update(); out.push(m.current);
            later(); later();
            g.berth = 'port'; m.update(); out.push(m.current);
            later();
            return out;
        });
        expect(tracks).toEqual(['audio/music/yard.ogg', 'audio/music/yard2.ogg', 'audio/music/yard.ogg',
                                'audio/music/port.ogg', 'audio/music/port2.mp3']);
    });

    test('flights take the flight tracks in turn', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        const tracks = await page.evaluate(() => {
            const g = window.game, m = window.sound.music, out = [];
            for (let i = 0; i < 3; i++) {
                g.flight = { to: 'port', hoursLeft: 1, totalHours: 1 };
                m.update(); out.push(m.current);
                g.flight = null;
                m.update();
            }
            return out;
        });
        expect(tracks).toEqual(['audio/music/flight.mp3', 'audio/music/flight2.mp3', 'audio/music/flight.mp3']);
    });

    test('tension rises as the worst-off living crew member weakens', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        const levels = await page.evaluate(() => {
            const g = window.game, m = window.sound.music, out = [];
            const setAll = h => g.crewManifest.forEach(c => { c.health = h; c.dead = false; });
            setAll(100);                         out.push(m.tensionFor());
            g.crewManifest[0].health = 50;       out.push(m.tensionFor());
            g.crewManifest[0].health = 10;       out.push(m.tensionFor());
            g.crewManifest[0].dead = true;       out.push(m.tensionFor());  // the dead don't count
            g.gamePaused = true;                 out.push(m.tensionFor());  // nor does a paused game
            return out;
        });
        expect(levels).toEqual([0, 0.5, 1, 0, 0]);
    });

    test('the Music slider at zero stops the music, and the panel credits the tracks', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        await page.evaluate(() => window.sound.setLevel('music', 0));
        expect((await music(page)).current).toBeNull();

        await page.evaluate(() => window.sound.setLevel('music', 0.4));
        expect((await music(page)).current).toBe('audio/music/yard.ogg');

        await page.click('#sound-toggle');
        await expect(page.locator('.sound-row[data-channel="music"] .sound-slider')).toBeVisible();
        await expect(page.locator('#sound-music-credits')).toContainText('Magic Space');
    });

    test('the server streams tracks in ranges', async ({ request }) => {
        const part = await request.get('/audio/music/menu.mp3', { headers: { Range: 'bytes=0-99' } });
        expect(part.status()).toBe(206);
        expect(part.headers()['content-type']).toBe('audio/mpeg');
        expect(part.headers()['content-range']).toMatch(/^bytes 0-99\/\d+$/);
        expect((await part.body()).length).toBe(100);

        const whole = await request.get('/audio/music/yard.ogg');
        expect(whole.status()).toBe(200);
        expect(whole.headers()['accept-ranges']).toBe('bytes');
        expect(whole.headers()['content-type']).toBe('audio/ogg');

        const outside = await request.get('/audio/music/menu.mp3', { headers: { Range: 'bytes=999999999-' } });
        expect(outside.status()).toBe(416);

        // First byte after the last: an invalid range, ignored — the whole file.
        const backwards = await request.get('/audio/music/menu.mp3', { headers: { Range: 'bytes=500-10' } });
        expect(backwards.status()).toBe(200);
        const menuSize = (await (await request.get('/audio/music/menu.mp3')).body()).length;
        expect((await backwards.body()).length).toBe(menuSize);

        const tail = await request.get('/audio/music/menu.mp3', { headers: { Range: 'bytes=-10' } });
        expect(tail.status()).toBe(206);
        expect((await tail.body()).length).toBe(10);
    });

    test('a track the browser refused to start is asked to play again', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        const result = await page.evaluate(async () => {
            const m = window.sound.music;
            m.update();
            const deck = m.decks[m.current];
            while (deck.starting) await new Promise(r => setTimeout(r, 20)); // the first play() settles
            deck.el.pause();                  // as if play() had been refused
            let asked = 0;
            const real = deck.el.play.bind(deck.el);
            deck.el.play = () => { asked++; return real(); };
            m.update();
            return { asked, current: m.current };
        });
        expect(result).toEqual({ asked: 1, current: 'audio/music/yard.ogg' });
    });

    test('switching the music off and on keeps the same track, at the menu too', async ({ page }) => {
        await startNewGame(page);
        await freeze(page);

        const tracks = await page.evaluate(() => {
            const g = window.game, s = window.sound, m = s.music, out = [];
            g.gamePaused = true; m.update(); out.push(m.current);
            s.setLevel('music', 0); out.push(m.current);
            s.setLevel('music', 0.4); out.push(m.current);
            s.setEnabled(false); s.setEnabled(true); out.push(m.current);
            g.gamePaused = false; m.update(); out.push(m.current);
            s.setLevel('music', 0); s.setLevel('music', 0.4); out.push(m.current);
            return out;
        });
        expect(tracks[1]).toBeNull();
        expect(tracks[2]).toBe(tracks[0]);
        expect(tracks[3]).toBe(tracks[0]);
        expect(tracks[4]).toBe('audio/music/yard.ogg');
        expect(tracks[5]).toBe('audio/music/yard.ogg');
    });
});
