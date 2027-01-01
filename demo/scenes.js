// What happens in each demo. All films in them are made up (art.py).
const named = (name) => `[...document.querySelectorAll('[title="${name}"],[aria-label="${name}"]')].find(e=>e.getClientRects().length)`;
const text = (words) => `[...document.querySelectorAll('body *')].reverse().find(e=>e.getClientRects().length&&e.textContent.trim()===${JSON.stringify(words)})`;
const NEXT = `(${named('Next')})||[...document.querySelectorAll('[class*="hero"] button')].at(-2)`, SLIDER = `document.querySelector('[aria-label="Size of the player bar"]')`, PLAYS = `document.querySelector('video')?.currentTime>.3`;
const home = async (go) => { await go.open(); await go.until(text('Watch')); await go.wait(2500); };
const watch = async (go, id = 'tt9010000') => { await go.open(); await go.run(`location.hash='#/metadetails/movie/${id}/${id}'`); await go.until(text('Play')); await go.wait(1000); await go.run(`(${text('Play')}).click()`); await go.until(PLAYS); };
module.exports = {
  // The big one on top of the page: from Home into a film
  tour: async (go) => { await home(go); await go.still('home'); await go.film('tour', async () => {
    await go.wait(500); await go.click(NEXT, 800); await go.wait(1000); await go.click(text('Watch'), 800); await go.until(text('Play')); await go.wait(900); await go.click(text('Play'), 700); await go.until(PLAYS); await go.wait(900);
    await go.move(660, 420, 500); await go.click(named('Size'), 600); await go.wait(350); await go.drag(SLIDER, .55, [.03, .9, .5], 1000); await go.wait(350); await go.key('Escape', 27); await go.wait(900); }); },
  home: async (go) => { await home(go); await go.film('home', async () => { await go.wait(300); await go.move(330, 560, 600); await go.wheel(520, 900); await go.wait(300); for (const x of [330, 520, 720, 900]) { await go.move(x, 380, 420); await go.wait(300); } await go.wait(400); await go.wheel(-620, 900); await go.wait(500); }); },
  pick: async (go) => { await home(go); await go.film('pick', async () => { await go.wait(300); await go.click(text('Pick for me'), 700); await go.wait(600); for (const one of ['Two hours', 'Keep me on edge']) { await go.click(text(one), 500); await go.wait(250); } await go.click(text('Genre'), 500); await go.wait(900); await go.still('pick'); await go.key('Escape', 27); await go.wait(400); await go.click(text('Show me three'), 500); await go.wait(2600); await go.still('three'); }); },
  player: async (go) => { await watch(go); await go.wait(1500); await go.move(640, 380, 300); await go.wait(300); await go.still('player'); await go.click(named('Speed')); await go.wait(700); await go.still('speed'); },
  search: async (go) => { await home(go); await go.film('search', async () => { await go.wait(300); await go.click(text('Search'), 700); await go.wait(700); await go.type('thriller'); await go.wait(2200); await go.move(300, 420, 500); await go.wait(700); await go.still('search'); }); },
  title: async (go) => { await go.open(); await go.run(`location.hash='#/metadetails/movie/tt9010000/tt9010000'`); await go.until(text('Play')); await go.wait(2000); await go.still('title'); },
};
