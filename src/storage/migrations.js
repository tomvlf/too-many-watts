/**
 * Named IndexedDB migrations for the main Too Many Watts database.
 * Keeping migrations explicit makes upgrades reviewable and avoids fallthrough switch behavior.
 */
export const mainDatabaseMigrations = Object.freeze([
    {
        version: 1,
        name: 'create-session-workouts-activity',
        apply({createStore, storeNames}) {
            for(const storeName of storeNames) createStore(storeName);
        },
    },
    {version: 2, name: 'preserve-session-workouts-activity', apply() {}},
    {version: 3, name: 'preserve-session-workouts-activity-latest', apply() {}},
    {
        version: 4,
        name: 'add-activity-data-store',
        apply({createStore}) {
            // Full synced activity data (streams, GPS route, route signature) lives beside the
            // recent-FIT cache. Kept out of the v1 store list so fresh installs don't double-create.
            createStore('activity-data');
        },
    },
    {
        version: 5,
        name: 'add-segments-store',
        apply({createStore}) {
            // User-defined segments (named GPS route stretches with recorded efforts).
            createStore('segments');
        },
    },
    {
        version: 6,
        name: 'add-auto-backups-store',
        apply({createStore}) {
            // Automatic verified snapshots of the data in this database. Kept in the same
            // database they protect: they guard against corruption and bugs, not against
            // clearing site data, which only a downloaded backup survives.
            createStore('auto-backups');
        },
    },
    {
        version: 7,
        name: 'add-segment-efforts-store',
        apply({createStore}) {
            // Precalculated segment/climb effort summaries (the effort ledger). Derived from
            // segments + activity-data at store time, so the segments and climbs pages never
            // re-match routes on load. Rebuildable, therefore not included in backups.
            createStore('segment-efforts');
        },
    },
    {
        version: 8,
        name: 'add-activity-climbs-store',
        apply({createStore}) {
            createStore('activity-climbs');
        },
    },
]);

/**
 * Current schema version of the main database. Every opener (app startup in db.js, backup/restore
 * in backup.js) must use this constant: opening an existing database at a lower version fails with
 * a VersionError, so a second hardcoded version silently breaks backup on upgraded installs.
 */
export const MAIN_DB_VERSION = mainDatabaseMigrations[mainDatabaseMigrations.length - 1].version;

/**
 * Apply every named migration the current database has not received yet, in version order. The
 * browser's upgrade event supplies the old and new versions.
 */
export function runMainDatabaseMigrations({oldVersion, newVersion, createStore, storeNames = []}) {
    for(const migration of mainDatabaseMigrations) {
        if(migration.version <= oldVersion || migration.version > newVersion) continue;
        migration.apply({createStore, storeNames});
    }
}
