import { AU, C, G0 } from "../sim/constants";
import { formatDuration } from "../sim/time";

/** People, compactly: "2.41 bn", "13.2 M", "450 k". */
export const fmtPop = (p: number) =>
  p >= 1e9
    ? `${(p / 1e9).toFixed(2)} bn`
    : p >= 1e6
      ? `${(p / 1e6).toFixed(1)} M`
      : `${Math.round(p / 1000)} k`;

export const fmtAU = (m: number, digits = 3) => `${(m / AU).toFixed(digits)} AU`;
export const fmtKm = (m: number) =>
  m >= 1e6 ? `${(m / 1e3).toExponential(2).replace("e+", "·10^")} km` : `${(m / 1e3).toFixed(2)} km`;
export const fmtSci = (x: number, unit: string) => {
  const [mant, exp] = x.toExponential(2).split("e");
  return `${mant}·10${superscript(Number(exp))} ${unit}`;
};
export const fmtG = (a: number) => `${(a / G0).toFixed(2)} g`;
export const fmtLight = (m: number) => formatDuration(m / C);

const SUP: Record<string, string> = {
  "-": "⁻",
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};
function superscript(n: number): string {
  return String(n)
    .split("")
    .map((ch) => SUP[ch] ?? ch)
    .join("");
}
