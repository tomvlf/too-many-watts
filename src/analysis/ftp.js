/*
 * ftp.js: FTP estimates from observed best efforts (95% of the best 20-minute power, the classic
 * estimate), with a per-month history like Dreeve's FtpHistory chart. Pure functions; setting
 * the profile FTP stays a separate explicit user action.
 */

import { bestEffortForDuration, bestEffortsByMonth } from './best-efforts.js';

export const FTP_TEST_SECONDS = 1200;
export const FTP_TEST_SHARE = 0.95;

/** Estimated FTP from a best-efforts curve: 95% of the best 20-minute effort, or null. */
export function estimateFtp(activities, seconds = FTP_TEST_SECONDS, share = FTP_TEST_SHARE) {
    const effort = bestEffortForDuration(Array.isArray(activities) ? activities : [], seconds);
    if(effort.watts == null || !(share > 0 && share < 1)) return null;
    return {watts: effort.watts * share, testSeconds: seconds, share,
        sourceDate: effort.date, sourceActivityId: effort.activityId};
}

/** Per-month FTP estimate history (best 20-minute effort that month x 0.95). */
export function ftpHistory(activities, months = 12) {
    const rows = bestEffortsByMonth(activities, FTP_TEST_SECONDS)
        .map(row => ({month: row.month, ftp: row.watts * FTP_TEST_SHARE, date: row.date}));
    return months > 0 ? rows.slice(-months) : rows;
}
