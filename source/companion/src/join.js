// "Watch along" on a friend's page leads here. The friend's link stands behind the #, so it is in no request
// but the one below, and is taken out of the address right away because the code is in it.
(() => {
    const byId = (id) => document.getElementById(id);
    let link = '';
    try {
        link = decodeURIComponent(location.hash.slice(1));
    } catch {
        // Not a link then.
    }
    history.replaceState(null, '', '/join');

    const tell = (title, text, again) => {
        byId('title').textContent = title;
        byId('text').textContent = text;
        byId('again').hidden = !again;
    };

    const open = async () => {
        if (!link) return tell('Nothing to join', 'Open the link from your friend again and press Watch along there.', false);
        tell('Opening Movies…', 'It asks there whether you want to join.', false);
        try {
            const answer = await fetch('/apps/movies/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link }) });
            if (answer.ok) tell('Movies is open', 'Press Join there. You can close this page. If you don\'t see Movies, click it in the taskbar.', false);
            else tell('That didn\'t work', await answer.text() || 'Movies could not be opened.', true);
        } catch {
            tell('That didn\'t work', 'The program behind Movies does not answer. Open Movies with its icon and try again.', true);
        }
    };

    byId('again').addEventListener('click', open);
    open();
})();
