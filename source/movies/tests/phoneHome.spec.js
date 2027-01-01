const { withHome, withoutHome } = require('./movies.load')()('phone/home');

const HOME = `${'a1'.repeat(32)}.0f0f`;

describe('the address of the icon on the home screen', () => {
    it('carries the way back in and gives the screen back', () => {
        for (const hash of ['#/', '#/library', '#/search?search=a%20b', '#/discover/x/y?genre=Drama&skip=1']) {
            const carried = withHome(hash, HOME);
            expect(carried).toContain(`home=${HOME}`);
            expect(withoutHome(carried)).toBe(hash);
            expect(withHome(carried, HOME)).toBe(carried);
        }
        expect(withHome('', HOME)).toBe(`#/?home=${HOME}`);
    });
    it('leaves a film alone', () => {
        expect(withHome('#/player/abc', HOME)).toBe('#/player/abc');
    });
});
