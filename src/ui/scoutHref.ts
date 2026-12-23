import type { Scout } from '../db/schema';

/** The scouting page with this player filled in. It fetches nothing by itself. */
export const scoutHref = (platform: Scout['platform'], name: string) =>
  `/scout?${new URLSearchParams({ site: platform, name })}`;
