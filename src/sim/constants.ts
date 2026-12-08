/** Physical constants and unit helpers. All simulation values are SI (m, s, kg) in float64. */

export const G = 6.6743e-11;
export const C = 299_792_458;
export const G0 = 9.80665;
export const AU = 1.495978707e11;
export const DAY = 86_400;
export const YEAR = 365.25 * DAY;
export const LIGHT_HOUR = C * 3600;

/** The Old Sun. Defaults to solar values; both are tuning parameters (see design-spec §5). */
export const SUN_GM = 1.32712440018e20;
export const SUN_RADIUS = 6.957e8;

export const DEG = Math.PI / 180;
export const TWO_PI = Math.PI * 2;

/** Solar luminosity (W); sail pressure P(r) = L / (4π r² c). */
export const SUN_LUMINOSITY = 3.828e26;
