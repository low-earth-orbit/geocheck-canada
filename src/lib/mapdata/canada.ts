/**
 * The view the maps open on: the provinces and the mainland territories, west to east.
 * The high Arctic islands are left out on purpose. Web Mercator stretches them so much that fitting
 * them (up to 83° N) shrinks the rest of the country to a strip at the bottom of the map.
 */
export const CANADA_VIEW: [[number, number], [number, number]] = [[-141, 41.7], [-52.6, 70]];
