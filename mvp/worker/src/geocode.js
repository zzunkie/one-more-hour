// Same exact district, road, and building-number match as geocode.py.
import roads from "../../roads.json" with { type: "json" };

const addressPattern =
  /^(?:서울(?:특별시|시)?\s+)?([^\s,()]+구)\s+([^\s,()]+(?:로|길))\s+([0-9]+(?:-[0-9]+)?)(?=[\s,(]|$)/;

export function locate(address) {
  const m = address.trim().match(addressPattern);
  if (!m) return {};
  const p = roads[m[1] + " " + m[2]]?.[m[3]];
  return p ? { lat: (3700000 + p[0])/100000, lng: (12700000 + p[1])/100000 } : {};
}
