/**
 * Jest global setup, running in the main process before the test workers spawn. Pins the
 * timezone to UTC — the timezone of the CI runners — unless TZ is already set, so
 * date-dependent tests behave the same locally and in CI. Setting it here (not in
 * jest-setup.js) makes both Date and Intl pick it up in every worker; the CI date-boundary
 * leg of the quality job sets TZ itself and is left untouched by ||=.
 */
export default async () => {
    process.env.TZ ||= 'UTC';
};
