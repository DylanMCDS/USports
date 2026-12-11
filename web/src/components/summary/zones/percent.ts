export type Zones = { paint: number; midrange: number; three: number };
export type ZonePercents = { paint: number; midrange: number; three: number };

export function zonePercents(_z: Zones): ZonePercents {
  return { paint: 0, midrange: 0, three: 0 };
}
