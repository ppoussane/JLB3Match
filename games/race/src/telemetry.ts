// Live dashboard numbers. The game writes these every frame and the dashboard
// reads them in its own animation loop, so the gauges move smoothly without
// re-rendering React 60 times a second.

export const telemetry = {
  rpm: 0,
  redline: 6000,
  speedKmh: 0,
  gear: 'N',
  shifting: false,
};
