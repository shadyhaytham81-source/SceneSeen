/**
 * Pages for one item (brand, episode, product, scene, show). Same layout as the rest of the site, but no loading.tsx
 * above them: the page decides "not found" before anything is sent, so a missing item answers HTTP 404, not 200.
 * Navigation feedback comes from the progress bar in the shared layout instead.
 */
export { default } from "../(site)/layout";
