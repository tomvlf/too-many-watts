/**
 * Legacy external-service labels and state-token helpers retained for older callers. OAuth is an
 * account-authorization flow used by the removed server integration; the current browser-only app
 * uses a direct Intervals.icu API key instead. These definitions do not restore login, Strava or
 * TrainingPeaks connectivity.
 */


const DialogMsg = {
    noAuth: ':no-auth',
};


export {
    DialogMsg,
}

