/** Folder the static site is served from ('' locally, '/IDH-IM-CASE-TRACKER' on GitHub Pages). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

/** Address of a file in public/ (next/link and the router add the base path themselves; plain src/href do not). */
export const asset = (path: string) => `${BASE_PATH}${path}`;

/** Full address of an app page, for links that leave the app and come back (email links). */
export const absoluteUrl = (path: string) => `${window.location.origin}${BASE_PATH}${path}`;

export const caseHref = (id: string) => `/cases/view?id=${encodeURIComponent(id)}`;
export const caseEditHref = (id: string) => `/cases/edit?id=${encodeURIComponent(id)}`;
