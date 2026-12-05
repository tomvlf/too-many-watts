/*
 * Bridge between the ride engine's stop confirmation and the platform UI. The engine asks
 * its yes/no stop questions through confirmStop; the platform registers a dialog
 * implementation at launch so the questions appear in the app's own dialog markup instead
 * of a native confirm box. Without a registered dialog (engine-only tests, embedded use)
 * the browser's confirm is used.
 */

let platformDialog = null;

/**
 * Register the platform's stop dialog. The callback receives the question text and resolves
 * with true for confirm and false for cancel.
 */
export function setStopDialog(open) {
    platformDialog = open;
}

/** Ask one stop-flow question through the platform dialog, falling back to confirm(). */
export function confirmStopDialog(message) {
    if(platformDialog) return platformDialog(message);
    return confirm(message);
}
