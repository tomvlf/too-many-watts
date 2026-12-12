/**
 * Wraps IndexedDB, the browser's on-device filing cabinet for larger records such as workouts and
 * FIT files. A store is one collection, and a transaction is a group of reads or writes. Older
 * convenience methods log failures and return an empty result; methods ending in Checked instead
 * report failure to their caller.
 */


import { print,  exists, existance, empty, } from '../functions.js';
import { uuid } from './uuid.js';
import { runMainDatabaseMigrations } from './migrations.js';

/**
 * Turn a browser request with success/error callbacks into a Promise, so callers can wait for its
 * result with await.
 */
function promisify(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = function(event) {
            return resolve(request.result);
        };
        request.onerror = function(event) {
            return reject(request.error);
        };
    });
}

/**
 * Create a database helper with its own open connection. The returned methods share that
 * connection; start must run before reading or writing.
 */
function IDB(args = {}) {
    let db;
    let databaseName = '';
    let databaseVersion = 1;
    let databaseStoreNames = [];
    let openPromise = null;
    let openPromiseKey = '';

    function setDB(idb) {
        db = idb;
    }

    /**
     * Check that a database name was supplied, then open it and create or update its collections
     * when required.
     */
    async function start(database = '', version = 1, stores = []) {
        if(!exists(database)) {
            throw new Error(`:idb idb.start() needs database name!`);
        };
        if(empty(database)) {
            throw new Error(`:idb idb.start() called with empty name!`);
        };
        await open(database, version, stores);
    }

    async function ensureOpen() {
        if(db) return db;
        if(!databaseName) throw new Error('IndexedDB database is not initialized.');
        return open(databaseName, databaseVersion, databaseStoreNames);
    }

    function close() {
        if(db) {
            const closing = db;
            db = undefined;
            closing.close();
        }
    }

    /**
     * Open the requested database version. Migrations live in migrations.js and are filtered by
     * version explicitly, so an older database receives every intervening update there.
     */
    async function open(name, version, storeNames = []) {
        print.log(`:idb :open :db '${name}' :store-name '${storeNames}' ...`);
        databaseName = name;
        databaseVersion = version;
        databaseStoreNames = [...storeNames];
        const key = JSON.stringify([name, version, databaseStoreNames]);
        if(db && db.name === name && db.version === version) return db;
        if(openPromise && openPromiseKey === key) return openPromise;
        if(openPromise) await openPromise;
        if(db && (db.name !== name || db.version !== version)) {
            close();
        }

        openPromiseKey = key;
        openPromise = new Promise((resolve, reject) => {
            let openReq = window.indexedDB.open(name, version);
            openReq.onupgradeneeded = function(e) {
                setDB(openReq.result);
                print.log(`:idb :version ${db.version} :old ${e.oldVersion}`);

                runMainDatabaseMigrations({
                    oldVersion: e.oldVersion,
                    newVersion: db.version,
                    createStore,
                    storeNames,
                });
            };
            openReq.onerror = function() {
                console.error(`:idb :error :open :db '${name}'`, openReq.error);
                return reject(openReq.error);
            };
            // A version upgrade blocked by another tab's open connection never completes on its
            // own; reject instead of leaving startup waiting forever.
            openReq.onblocked = function() {
                const error = new Error(`:idb :open :db '${name}' is blocked by another browser tab; close that tab and reload`);
                console.error(error.message);
                return reject(error);
            };
            openReq.onsuccess = function() {
                const opened = openReq.result;
                setDB(opened);
                print.log(`:idb :version ${db.version}`);
                // Release the connection when a newer tab needs to upgrade, so it is not blocked.
                opened.onversionchange = event => {
                    if(db === opened) db = undefined;
                    if(Number.isFinite(event?.newVersion)) databaseVersion = event.newVersion;
                    opened.close();
                };
                return resolve(opened);
            };
        });
        try {
            return await openPromise;
        } finally {
            openPromise = null;
            openPromiseKey = '';
        }
    }

    function deleteStore(name) {
        let deleteReq = db.deleteObjectStore(name);

        return promisify(deleteReq).then(res => {
            print.log(`:idb :delete-store '${name}'`);
            return res;
        }).catch(err => {
            console.error(`:idb :error :delete-store '${name}'`, err);
            return {};
        });
    }

    /**
     * Create a collection if absent. keyPath identifies the field, usually id, used to distinguish
     * records.
     */
    function createStore(name, keyPath = 'id') {
        if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, {keyPath: keyPath});
            print.log(`:idb :create-store '${name}'`);
        } else {
            console.warn(`:idb :error :createStore 'trying to create store with existing name: ${name}'`);
        }
    }

    /**
     * Run one named database operation. A missing collection returns undefined; a request failure
     * is logged and returns an empty array. Use the Checked write/delete methods when callers must
     * distinguish failure from success. Use the Checked read methods when unavailable storage
     * must not be mistaken for empty data.
     */
    async function transaction(storeName, method, param = undefined, type = 'readonly') {
        await ensureOpen();
        if(!db.objectStoreNames.contains(storeName)) return undefined;

        let transaction = db.transaction(storeName, type);
        let store = transaction.objectStore(storeName);
        let req;

        if(param === undefined) {
            req = store[method]();
        } else {
            req = store[method](param);
        }

        return promisify(req).then(res => {
            print.log(`:idb :${method} :store '${storeName}' :success`);
            return res;
        }).catch(err => {
            console.error(`:idb :error :${method} :store '${storeName}'`, err);
            return [];
        });
    }

    /**
     * Read one or more records and reject if the request or its transaction cannot complete.
     * Critical restoration flows use this instead of the legacy empty-array fallback.
     */
    function readChecked(storeName, method, param = undefined) {
        return new Promise((resolve, reject) => {
            let result;
            let request;
            let transaction;
            ensureOpen().then(() => {
                if(!db?.objectStoreNames.contains(storeName)) {
                    reject(new Error(`IndexedDB store is unavailable: ${storeName}`));
                    return;
                }
                try {
                    transaction = db.transaction(storeName, 'readonly');
                    const store = transaction.objectStore(storeName);
                    request = param === undefined ? store[method]() : store[method](param);
                    request.onsuccess = () => { result = request.result; };
                    request.onerror = () => reject(request.error ||
                        new Error(`Unable to read IndexedDB store: ${storeName}`));
                    transaction.oncomplete = () => resolve(result);
                    transaction.onabort = () => reject(transaction.error ||
                        new Error(`Unable to read IndexedDB store: ${storeName}`));
                    transaction.onerror = () => reject(transaction.error || request.error ||
                        new Error(`Unable to read IndexedDB store: ${storeName}`));
                } catch(error) {
                    transaction?.abort();
                    reject(error);
                }
            }).catch(reject);
        });
    }

    function getChecked(storeName, key) {
        return readChecked(storeName, 'get', key);
    }

    function getAllChecked(storeName) {
        return readChecked(storeName, 'getAll');
    }

    function getAllKeysChecked(storeName) {
        return readChecked(storeName, 'getAllKeys');
    }

    /**
     * The basic add/put/get/getAll/remove/clear helpers select the operation and read/write mode
     * for transaction. add requires a new key; put also replaces an existing key.
     */
    function add(storeName, item) {
        return transaction(storeName, 'add', item, 'readwrite');
    }

    function put(storeName, item) {
        return transaction(storeName, 'put', item, 'readwrite');
    }

    /**
     * Save one record and resolve with that record only after the whole database write has
     * committed.
     */
    function putChecked(storeName, item) {
        return putManyChecked([[storeName, item]]).then(() => item);
    }

    /**
     * Save related records in one transaction: either every write commits or the transaction is
     * cancelled. Reject on failure so the UI can report that data was not saved.
     */
    async function putManyChecked(entries) {
        await ensureOpen();
        return new Promise((resolve, reject) => {
            const write = db.transaction([...new Set(entries.map(([name]) => name))], 'readwrite');
            write.oncomplete = () => resolve();
            write.onabort = () => reject(write.error || new Error('Unable to save device data.'));
            write.onerror = () => reject(write.error || new Error('Unable to save device data.'));
            try {
                for(const [name, item] of entries) write.objectStore(name).put(item);
            } catch(error) {
                write.abort();
                reject(error);
            }
        });
    }

    function get(storeName, key) {
        return transaction(storeName, 'get', key, 'readonly');
    }

    function getAll(storeName) {
        return transaction(storeName, 'getAll', undefined, 'readonly');
    }

    function remove(storeName, id) {
        return transaction(storeName, 'delete', id, 'readwrite');
    }

    /**
     * Delete one record and report success only after the deletion commits; reject if the write
     * fails.
     */
    async function removeChecked(storeName, id) {
        await ensureOpen();
        return new Promise((resolve, reject) => {
            const write = db.transaction(storeName, 'readwrite');
            write.oncomplete = () => resolve();
            write.onabort = () => reject(write.error || new Error('Unable to delete device data.'));
            write.onerror = () => reject(write.error || new Error('Unable to delete device data.'));
            try {
                write.objectStore(storeName).delete(id);
            } catch(error) {
                write.abort();
                reject(error);
            }
        });
    }

    /** Delete related records in one transaction and resolve only after the whole batch commits. */
    async function removeManyChecked(storeName, ids) {
        await ensureOpen();
        return new Promise((resolve, reject) => {
            if(!ids.length) {
                resolve();
                return;
            }
            const write = db.transaction(storeName, 'readwrite');
            write.oncomplete = () => resolve();
            write.onabort = () => reject(write.error || new Error('Unable to delete device data.'));
            write.onerror = () => reject(write.error || new Error('Unable to delete device data.'));
            try {
                const store = write.objectStore(storeName);
                for(const id of ids) store.delete(id);
            } catch(error) {
                write.abort();
                reject(error);
            }
        });
    }

    function clear(storeName) {
        return transaction(storeName, 'clear', undefined, 'readwrite');
    }

    /**
     * Keep an existing record ID, otherwise attach the supplied ID or generate a new one. This
     * changes the passed-in record.
     */
    function setId(item, id = undefined) {
        if(!exists(item.id)) {
            if(!exists(id)) {
                id = uuid();
            };
            item.id = id;
            print.log(`:idb :setId`, id);
        }
        return item;
    }

    return Object.freeze({
        start,
        open,
        close,
        createStore,
        deleteStore,
        add,
        put,
        putManyChecked,
        putChecked,
        get,
        getChecked,
        getAll,
        getAllChecked,
        getAllKeysChecked,
        remove,
        removeChecked,
        removeManyChecked,
        clear,
        setId,
    });
}

const idb = IDB();

export { idb, IDB };
