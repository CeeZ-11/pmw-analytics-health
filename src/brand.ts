/* Names shown in the page title and headings. The portfolio demo uses a
 * neutral product name so it never reads as the internal PMW tool. */

export const APP_NAME = __DEMO__ ? 'Tagwatch' : 'PMW Analytics Health';

/** "Site name · App name" for document.title. */
export const pageTitle = (what?: string): string => (what ? `${what} · ${APP_NAME}` : APP_NAME);
