/** The live engine's two switches: on or off, and threats instead of its moves. Threats show only while it is on. */
export interface LiveSwitch {
  on: boolean;
  threat: boolean;
}

/** Switching the engine off ends the threats too, so the next time it starts with its moves. */
export const switchLive = (s: LiveSwitch, on = !s.on): LiveSwitch => ({ on, threat: on && s.threat });

/** Threats need the engine: asking for them switches it on. */
export const switchThreat = (s: LiveSwitch, threat = !(s.on && s.threat)): LiveSwitch => ({
  on: s.on || threat,
  threat,
});
