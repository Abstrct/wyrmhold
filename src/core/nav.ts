/* Where the warden is. Every screen lives in the path (/hold/, /bestiary/stone-troll), so each is a
 * real page that search engines index and link cards draw. Routes are written from the app's root
 * ('/', '/hold', '/hold/1-1000'); url() puts the site's base in front, and h() does that for every
 * href it is given. Old '#/hold' links (shared before the sky had paths) still land. */

const BASE = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : import.meta.env.BASE_URL + '/';
/** The event every move fires on window (links, Back and Forward, go()). */
export const ROUTE_EVENT = 'wyrm:route';
const EVENT = ROUTE_EVENT;
/** Sections whose sub-routes are built pages of their own (/bestiary/stone-troll). Any other
 * sub-route names a warden, and rides as ?warden= on its section's page (/hold/?warden=1-1000):
 * a static host has no page for every warden, and a link card needs one that answers. */
const PAGED = new Set(['bestiary']);

/** The route the warden is on: '/', '/hold', '/hold/1-1000'. */
const keys = new Map(Object.entries({ brood:'challenge', hearth:'game', rookery:'room', muster:'isle', coven:'watch', eyrie:'coven', oaths:'seal' }));
const paramKey = (section: string) => keys.get(section) ?? 'warden';
export function here(): string {
  let p: string;
  try { p = decodeURI(location.pathname); } catch { return '/'; }
  const rel = p.startsWith(BASE) ? p.slice(BASE.length) : p.replace(/^\/+/, '');
  const route = '/' + rel.replace(/\/index(\.html)?$|\.html$/, '').replace(/^index$/, '').replace(/\/+$/, '');
  const warden = new URLSearchParams(location.search).get(paramKey(route.slice(1)));
  return warden && route !== '/' && route.split('/').length === 2 ? `${route}/${warden}` : route;
}

/** The address of a route. A section ('/hold') ends in a slash, as its built page does. */
export function url(route: string): string {
  // Older event IDs may end with a slash or contain repeated slashes.
  if (route.startsWith('/rookery/event-')) return BASE + 'rookery/?room=' + encodeURIComponent(route.slice('/rookery/'.length));
  const parts = route.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (!parts.length) return BASE;
  const [section, ...rest] = parts;
  if (!rest.length) return BASE + encodeURIComponent(section) + '/';
  if (PAGED.has(section)) return BASE + parts.map(encodeURIComponent).join('/');
  return BASE + encodeURIComponent(section) + '/?' + paramKey(section) + '=' + encodeURIComponent(rest.join('/'));
}

const tell = () => window.dispatchEvent(new Event(EVENT));

/** Go to a route; going where the warden already is does nothing (as a hash did), unless `again`. */
export function go(route: string, opts: { replace?: boolean; again?: boolean } = {}) {
  const same = (route.startsWith('/rookery/event-') ? route : route.replace(/\/+$/, '')) === here() || (route === '/' && here() === '/');
  if (same && !opts.again) return;
  if (!same) history[opts.replace ? 'replaceState' : 'pushState'](null, '', url(route));
  // Phones scroll the document. A new road starts at the top, while
  // Back, Forward and an in-place mark retain their own scroll position.
  if (window.scrollY || window.scrollX) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  tell();
}

/** Show the route in the address bar without moving (a screen choosing within itself). */
export function mark(route: string) { history.replaceState(history.state, '', url(route)); }

/** Hear every move: links, Back and Forward, go(). Returns a disposer. */
export function onRoute(fn: () => void) {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

/** An old '#/hold/…' address becomes its path, in place. True if it did. */
function fromHash(): boolean {
  if (!/^#\//.test(location.hash)) return false;
  history.replaceState(history.state, '', url(location.hash.slice(1)));
  return true;
}

let started = false;
/** Start listening: Back/Forward, old hash links, and clicks on the game's own links. */
export function startNav() {
  if (started) return;
  started = true;
  fromHash();
  window.addEventListener('popstate', tell);
  window.addEventListener('hashchange', () => { if (fromHash()) tell(); });
  // a plain click on a link to one of the game's own pages moves without reloading the sky
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.hasAttribute('data-reload')) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin || !to.pathname.startsWith(BASE) || /\.\w+$/.test(to.pathname)) return;
    if (to.pathname === location.pathname && to.search === location.search && to.hash && !to.hash.startsWith('#/')) return;   // an anchor within the page
    e.preventDefault();
    const path = decodeURI(to.pathname.slice(BASE.length)).replace(/\/+$/, '');
    const param = to.searchParams.get(paramKey(path));
    go('/' + path + (param ? '/' + param : ''));
  });
}
