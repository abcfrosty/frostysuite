import { MIME_SIGNATURES } from 'stremio/common/CONSTANTS';

const SIGNATURES = MIME_SIGNATURES as Record<string, string[]>;

// Caption files start with a number, a mark for the text encoding or an empty line, and Windows calls them whatever
// the last installed program said. Their times look the same in all of them.
const CAPTION_TIME = /\d+:\d{2}[,.:]\d{2,3}\s*-->/;

const isSubRip = (buffer: ArrayBuffer) => {
    const start = new TextDecoder('latin1').decode(buffer.slice(0, 4096)).replace(/\0/g, '');
    return CAPTION_TIME.test(start) && !/^\W*WEBVTT/.test(start);
};

const isFileType = (buffer: ArrayBuffer, type: string) => {
    if (type === 'application/x-subrip' && isSubRip(buffer)) return true;

    const signatures = SIGNATURES[type];

    return signatures.some((signature) => {
        const array = new Uint8Array(buffer);
        const signatureBuffer = Buffer.from(signature, 'hex');
        const bufferToCompare = array.subarray(0, signatureBuffer.length);

        return Buffer.compare(signatureBuffer, bufferToCompare) === 0;
    });
};

const isFileTypeSupported = (buffer: ArrayBuffer) => {
    return Object.keys(SIGNATURES).some((type) => isFileType(buffer, type));
};

export {
    isFileType,
    isFileTypeSupported,
};
