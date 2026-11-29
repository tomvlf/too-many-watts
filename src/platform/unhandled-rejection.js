/**
 * Last-resort handler for rejected promises that no feature awaited, such as a background storage
 * write or a provider request whose caller forgot to handle failure. It logs the reason for
 * diagnosis and shows one non-fatal toast so a silent failure becomes visible without interrupting
 * a ride. A burst of rejections replaces the toast instead of stacking.
 */

const TOAST_ID = 'unhandled-rejection-toast';
const TOAST_DURATION_MS = 8000;

let hideTimer = null;

/**
 * Remove the toast and its pending auto-hide timer. Exposed because the toast's click handler and
 * tests need the same dismissal path.
 */
export function dismissUnhandledRejectionToast() {
    if(hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
    }
    document.getElementById(TOAST_ID)?.remove();
}

/**
 * Reuse a single toast element: update its message and restart the auto-hide timer so repeated
 * failures stay on screen without stacking copies over the ride controls.
 */
function showToast(message) {
    let toast = document.getElementById(TOAST_ID);
    if(!toast) {
        toast = document.createElement('div');
        toast.id = TOAST_ID;
        toast.className = 'toast';
        // Polite live region: report the failure without stealing focus during a ride.
        toast.setAttribute('role', 'status');
        toast.addEventListener('click', dismissUnhandledRejectionToast);
        document.body.append(toast);
    }
    // textContent only: the message may embed data from any failed operation.
    toast.textContent = message;
    if(hideTimer !== null) clearTimeout(hideTimer);
    hideTimer = setTimeout(dismissUnhandledRejectionToast, TOAST_DURATION_MS);
}

/**
 * Register the window-level rejection listener exactly once. Call from the browser entry point
 * before async startup work begins so early failures are covered too.
 */
let registered = false;
export function registerUnhandledRejection() {
    if(registered) return;
    registered = true;
    window.addEventListener('unhandledrejection', event => {
        const reason = event.reason;
        console.error('Unhandled promise rejection:', reason);
        showToast(reason instanceof Error ? reason.message : String(reason));
    });
}
