// A small box in this browser for things too big for localStorage. Nothing in it leaves the PC.
const NAME = 'glass-home';
const STORE = 'box';

let opened: Promise<IDBDatabase> | null = null;

const open = () => opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
        request.result.onversionchange = () => {
            request.result.close();
            opened = null;
        };
        resolve(request.result);
    };
    request.onerror = () => {
        opened = null;
        reject(request.error);
    };
});

const run = async <T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const transaction = (await open()).transaction(STORE, mode);
    return new Promise((resolve, reject) => {
        const request = ask(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
        transaction.onerror = () => reject(transaction.error);
    });
};

// Private windows may have no storage at all. Everything here works without, it only forgets.
export const readBox = async <T>(key: string): Promise<T | null> => {
    try {
        return await run('readonly', (store) => store.get(key)) ?? null;
    } catch (error) {
        console.warn('Kept data could not be read', error);
        return null;
    }
};

export const writeBox = async (key: string, value: unknown): Promise<boolean> => {
    try {
        await run('readwrite', (store) => (value === null ? store.delete(key) : store.put(value, key)) as IDBRequest<unknown>);
        return true;
    } catch (error) {
        console.warn('Data could not be kept', error);
        return false;
    }
};
