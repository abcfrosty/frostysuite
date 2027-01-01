// What happens in each demo. All films in them are made up (art.py).
const named = (name) => `[...document.querySelectorAll('[title="${name}"],[aria-label="${name}"]')].find(e=>e.getClientRects().length)`;
const text = (words) => `[...document.querySelectorAll('body *')].reverse().find(e=>e.getClientRects().length&&e.textContent.trim()===${JSON.stringify(words)})`;
const NEXT = `(${named('Next')})||[...document.querySelectorAll('[class*="hero"] button')].at(-2)`, GRIP = named('Pull up or down to resize'), PLAYS = `document.querySelector('video')?.currentTime>.3`;
const home = async (go) => { await go.open(); await go.until(text('Watch')); await go.wait(2500); };
const watch = async (go, id = 'tt9010000') => { await go.open(); await go.run(`location.hash='#/metadetails/movie/${id}/${id}'`); await go.until(text('Play')); await go.wait(1000); await go.run(`(${text('Play')}).click()`); await go.until(PLAYS); };
module.exports = {
  // The big one on top of the page: from Home into a film
  tour: async (go) => { await home(go); await go.still('home'); await go.film('tour', async () => {
    await go.wait(500); await go.click(NEXT, 800); await go.wait(1000); await go.click(text('Watch'), 800); await go.until(text('Play')); await go.wait(900); await go.click(text('Play'), 700); await go.until(PLAYS); await go.wait(900);
    await go.move(660, 420, 500); await go.wait(300); await go.pull(GRIP, [60, -18, 0], 900); await go.wait(300); await go.move(640, 330, 600); await go.wait(900); }); },
  home: async (go) => { await home(go); await go.film('home', async () => { await go.wait(300); await go.move(330, 560, 600); await go.wheel(520, 900); await go.wait(300); for (const x of [330, 520, 720, 900]) { await go.move(x, 380, 420); await go.wait(300); } await go.wait(400); await go.wheel(-620, 900); await go.wait(500); }); },
  pick: async (go) => { await home(go); await go.film('pick', async () => { await go.wait(300); await go.click(text('Pick for me'), 700); await go.wait(600); for (const one of ['Any', 'Tense']) { await go.click(text(one), 500); await go.wait(250); } await go.still('pick'); await go.click(text('Show me 3'), 500); await go.wait(2600); await go.still('three'); await go.click(named('Rolls a mood and a length for you'), 600); await go.wait(2400); }); },
  player: async (go) => { await watch(go); await go.wait(1500); await go.pull(GRIP, [12, 0], 300); await go.move(640, 380, 300); await go.wait(300); await go.still('player'); await go.click(named('More')); await go.wait(700); await go.still('more'); },
  search: async (go) => { await home(go); await go.film('search', async () => { await go.wait(300); await go.click(text('Search'), 700); await go.wait(700); await go.type('thriller'); await go.wait(2200); await go.move(300, 420, 500); await go.wait(700); await go.still('search'); }); },
  title: async (go) => { await go.open(); await go.run(`location.hash='#/metadetails/movie/tt9010000/tt9010000'`); await go.until(text('Play')); await go.wait(2000); await go.still('title'); },
};
