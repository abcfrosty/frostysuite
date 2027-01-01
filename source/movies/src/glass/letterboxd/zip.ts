// Reads files out of a zip with what the browser has built in. Knows the two ways zips are really
// packed (stored and deflate), and takes only the files that are asked for.

type Entry = {
    path: string,
    method: number,
    encrypted: boolean,
    packedSize: number,
    offset: number,
};

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
// The end mark is 22 bytes plus a note of at most 65535.
const END_REACH = 22 + 0xFFFF;
const MAX_FILE = 64 * 1024 * 1024;

const isZip = (buffer: ArrayBuffer) => buffer.byteLength >= 22 && [LOCAL, END].includes(new DataView(buffer).getUint32(0, true));

const findEnd = (view: DataView) => {
    for (let at = view.byteLength - 22; at >= Math.max(0, view.byteLength - END_REACH); at--) {
        if (view.getUint32(at, true) === END) return at;
    }
    throw new Error('This zip file is not complete. Download it from Letterboxd again.');
};

const listEntries = (buffer: ArrayBuffer): Entry[] => {
    const view = new DataView(buffer);
    const end = findEnd(view);
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const entries: Entry[] = [];
    for (let index = 0; index < count; index++) {
        if (at + 46 > view.byteLength || view.getUint32(at, true) !== CENTRAL) {
            throw new Error('This zip file is damaged. Download it from Letterboxd again.');
        }
        const nameLength = view.getUint16(at + 28, true);
        entries.push({
            path: new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength)),
            method: view.getUint16(at + 10, true),
            encrypted: (view.getUint16(at + 8, true) & 1) === 1,
            packedSize: view.getUint32(at + 20, true),
            offset: view.getUint32(at + 42, true),
        });
        at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return entries;
};

// Stops when a file unpacks to far more than any export has.
const unpack = async (packed: Uint8Array<ArrayBuffer>) => {
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_FILE) {
            await reader.cancel();
            throw new Error('A file in this zip is too big.');
        }
        parts.push(value);
    }
    return new Blob(parts).text();
};

const readEntry = (buffer: ArrayBuffer, { path, method, encrypted, packedSize, offset }: Entry): Promise<string> => {
    const view = new DataView(buffer);
    if (encrypted || ![0, 8].includes(method) || offset + 30 > view.byteLength || view.getUint32(offset, true) !== LOCAL) {
        throw new Error(`${path} in this zip can't be read.`);
    }
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    if (start + packedSize > view.byteLength || packedSize > MAX_FILE) {
        throw new Error(`${path} in this zip is not complete.`);
    }
    const packed = new Uint8Array(buffer, start, packedSize);
    return method === 0 ? new Blob([packed]).text() : unpack(packed);
};

const readZip = async (buffer: ArrayBuffer, wanted: (path: string) => boolean): Promise<{ path: string, text: string }[]> => {
    const files = [];
    for (const entry of listEntries(buffer).filter(({ path }) => wanted(path))) {
        files.push({ path: entry.path, text: await readEntry(buffer, entry) });
    }
    return files;
};

export { isZip };
export default readZip;
