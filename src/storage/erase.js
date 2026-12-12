/**
 * Erase everything this app keeps for this origin: the ride/workout database, coaching history,
 * settings, calendar, integration credentials and offline caches. The caller must confirm with the
 * athlete first. This is local deletion, not a server request.
 */
import { accountDatabase } from './account.js';
import { heatmapCacheReset } from './heatmap-cache.js';
import { openCoachingStorage } from '../coaching/storage.js';
import { MISTRAL_CHAT_DATABASE, openMistralChatStorage } from './mistral-chat.js';

/** Close any open coaching connection before deleting its database. */
async function closeCoachingDatabase() {
    try {
        const storage = await openCoachingStorage(window.indexedDB);
        storage.close();
    } catch {
        // A missing or blocked database still needs to be deleted below.
    }
}

/** Close an open Mistral chat connection before the erase transaction deletes its database. */
async function closeMistralChatDatabase() {
    try {
        const storage = await openMistralChatStorage(window.indexedDB);
        storage.close();
    } catch {
        // A missing or blocked database still needs to be deleted below.
    }
}

/** Delete one IndexedDB database, resolving even when another tab blocks the request. */
function deleteDatabase(name) {
    return new Promise(resolve => {
        const request = window.indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
        request.onblocked = () => resolve(false);
    });
}

/** Delete the app's offline shell cache entries for this origin. */
async function clearCaches() {
    try {
        if(!globalThis.caches) return;
        for(const key of await caches.keys()) await caches.delete(key);
    } catch {
        // Cache deletion is best-effort; site data is what matters most.
    }
}

/**
 * Remove all app data. Local and session storage belong to this standalone origin, so both are
 * cleared completely, including the Intervals.icu API key. Returns the names of any databases
 * that could not be deleted (for example blocked by another open tab), so the caller can warn
 * instead of reporting a full erase.
 */
export async function eraseLocalData() {
    await closeCoachingDatabase();
    await closeMistralChatDatabase();
    // Include legacy account-scoped databases as well as the current names.
    const names = new Set([accountDatabase(), 'too-many-watts-coaching', MISTRAL_CHAT_DATABASE]);
    try {
        for(const database of await window.indexedDB.databases?.() ?? []) {
            if(database.name) names.add(database.name);
        }
    } catch {
        // Fall back to the known names when enumeration is unavailable.
    }
    const failed = [];
    for(const name of names) {
        if(!await deleteDatabase(name)) failed.push(name);
    }
    window.localStorage.clear();
    window.sessionStorage.clear();
    heatmapCacheReset();
    await clearCaches();
    return {failed};
}
