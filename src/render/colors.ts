import type { HabitatType, LaneClass } from "../sim/habitat";

export const TYPE_COLOR: Record<HabitatType, string> = {
  cylinder: "#6fb7ff",
  rock: "#d8a868",
  swallower: "#c08cff",
  bauble: "#5fe3b0",
};

export const LANE_COLOR: Record<LaneClass, string> = {
  disc: "#4f7fb8",
  inclined: "#e0a050",
  retrograde: "#e06a5a",
  eccentric: "#e8d060",
};
