const crypto = require('crypto');
const { hmac, randomHex, seal, sha256, toHex, unseal } = require('./movies.load')()('phone/seal');

describe('the lock for the login', () => {
    it('is the same SHA-256 and HMAC everybody uses', () => {
        for (const length of [0, 1, 55, 56, 63, 64, 65, 200, 5000]) {
            const data = new Uint8Array(crypto.randomBytes(length));
            const key = new Uint8Array(crypto.randomBytes(length % 90));
            expect(toHex(sha256(data))).toBe(crypto.createHash('sha256').update(data).digest('hex'));
            expect(toHex(hmac(key, data))).toBe(crypto.createHmac('sha256', key).update(data).digest('hex'));
        }
    });

    it('opens with the right secret only', () => {
        const secret = randomHex(16);
        const sealed = seal(secret, 'a key, with ümlauts and more than thirty-two letters');
        expect(sealed).toMatch(/^[0-9a-f]+$/);
        expect(unseal(secret, sealed)).toBe('a key, with ümlauts and more than thirty-two letters');
        expect(unseal(randomHex(16), sealed)).toBe(null);
        expect(unseal(secret, sealed.replace(/.$/, (last) => last === '0' ? '1' : '0'))).toBe(null);
        expect(unseal(secret, 'ab')).toBe(null);
        expect(seal(secret, 'a')).not.toBe(seal(secret, 'a'));
    });
});
