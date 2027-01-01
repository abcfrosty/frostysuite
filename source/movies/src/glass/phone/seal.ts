// Locks a short text with a secret, so it can go over the plain connection at home. The secret only travels inside the
// QR picture. Browsers keep their own crypto away from pages without https, which the phone's page is, so the one
// building block (SHA-256) is written out here. The rest is the usual: HMAC in counter mode, then HMAC over the result.

const K: number[] = [];
const H: number[] = [];

// The first 32 bits behind the point of the square and cube roots of the first primes.
for (let n = 2; K.length < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (!prime) continue;
    const part = (root: number) => ((root - Math.floor(root)) * 2 ** 32) >>> 0;
    if (H.length < 8) H.push(part(Math.sqrt(n)));
    K.push(part(Math.cbrt(n)));
}

const join = (...parts: Uint8Array[]) => {
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    parts.reduce((at, part) => (all.set(part, at), at + part.length), 0);
    return all;
};

const sha256 = (data: Uint8Array) => {
    const padded = new Uint8Array(((data.length + 8 >> 6) + 1) * 64);
    padded.set(data);
    padded[data.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 4, data.length * 8);
    const state = [...H];
    const w = new Uint32Array(64);
    const turn = (x: number, by: number) => x >>> by | x << 32 - by;
    for (let block = 0; block < padded.length; block += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
        for (let i = 16; i < 64; i++) {
            const a = turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3;
            const b = turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10;
            w[i] = w[i - 16] + a + w[i - 7] + b;
        }
        let [a, b, c, d, e, f, g, h] = state;
        for (let i = 0; i < 64; i++) {
            const one = h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
            const two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
            [h, g, f, e, d, c, b, a] = [g, f, e, d + one | 0, c, b, a, one + two | 0];
        }
        [a, b, c, d, e, f, g, h].forEach((value, i) => state[i] = state[i] + value | 0);
    }
    const out = new DataView(new ArrayBuffer(32));
    state.forEach((value, i) => out.setInt32(i * 4, value));
    return new Uint8Array(out.buffer);
};

const hmac = (key: Uint8Array, data: Uint8Array) => {
    const block = new Uint8Array(64);
    block.set(key.length > 64 ? sha256(key) : key);
    return sha256(join(block.map((byte) => byte ^ 0x5c), sha256(join(block.map((byte) => byte ^ 0x36), data))));
};

const bytes = (text: string) => new TextEncoder().encode(text);
const toHex = (data: Uint8Array) => [...data].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));

const randomHex = (length: number) => toHex(crypto.getRandomValues(new Uint8Array(length)));

const mix = (key: Uint8Array, nonce: Uint8Array, data: Uint8Array) => {
    const out = new Uint8Array(data.length);
    for (let at = 0; at < data.length; at += 32) {
        const stream = hmac(key, join(nonce, Uint8Array.of(at >>> 21, at >>> 13 & 255, at >>> 5 & 255)));
        for (let i = 0; i < 32 && at + i < data.length; i++) out[at + i] = data[at + i] ^ stream[i];
    }
    return out;
};

const keys = (secret: string) => [hmac(bytes(secret), bytes('movies lock')), hmac(bytes(secret), bytes('movies check'))];

const seal = (secret: string, text: string) => {
    const [lock, check] = keys(secret);
    const nonce = fromHex(randomHex(16));
    const hidden = join(nonce, mix(lock, nonce, bytes(text)));
    return toHex(join(hidden, hmac(check, hidden)));
};

// Nothing when it was changed on the way or the secret is another one.
const unseal = (secret: string, sealed: string): string | null => {
    const data = fromHex(sealed);
    if (data.length < 48) return null;
    const [lock, check] = keys(secret);
    const hidden = data.subarray(0, -32);
    const wanted = hmac(check, hidden);
    if (data.subarray(-32).reduce((difference, byte, i) => difference | byte ^ wanted[i], 0) !== 0) return null;
    return new TextDecoder().decode(mix(lock, hidden.subarray(0, 16), hidden.subarray(16)));
};

export { hmac, randomHex, seal, sha256, toHex, unseal };
