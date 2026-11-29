/**
 * Shared small markup builders for platform pages: cards, links, empty states and stats.
 * Callers pass fragments produced by `html`; text is escaped automatically.
 */

import { html } from '../html.js';
import { mobileDetails } from './format.js';

export const card = (title, body, className = '', compact = false) => html`<section class="panel ${className}">${compact
    ? mobileDetails(title, title, html`<h2 class="desktop-section-title">${title}</h2>${body}`)
    : html`<h2>${title}</h2>${body}`}</section>`;
export const link = (route, text, className = '') => html`<a class="${className}" href="#/${route}">${text}</a>`;
export const empty = (text, route = 'library', action = 'Browse workouts') =>
    html`<div class="empty-state"><p>${text}</p>${link(route, action, 'button secondary')}</div>`;
export const stat = (label, value, unit = '') => html`<div class="stat"><span>${label}</span><strong>${value}<small>${unit}</small></strong></div>`;
