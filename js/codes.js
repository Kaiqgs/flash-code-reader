// Vehicle database. Each entry is self-contained: its flash-code scheme timing
// and its code->description map. Adding a new make/model is just another object
// here — nothing else in the app needs to change.
//
// `timing` feeds the decoder. The Mitsubishi scheme is "pulse-width":
//   long flash  = tens digit  (counted)
//   short flash = units digit (counted)
//   code = tens * 10 + units      e.g. 49 = 4 long + 9 short
// A long pulse runs ~2.5-3x a short one, so the threshold between them sits
// around 800 ms. Codes are separated by a long (~2.5 s+) gap and repeat in a loop.

export const VEHICLES = [
  {
    id: 'pajero-v78w-4m41',
    label: 'Mitsubishi Pajero V78W (4M41 3.2 DiD)',
    timing: {
      scheme: 'pulse-width',
      onLongThresholdMs: 800,   // ON >= this => long (tens); below => short (units)
      interCodeGapMs: 2200,     // OFF >= this => end of a code
      minPulseMs: 90,           // ignore flickers shorter than this
      heartbeatMs: 6000,        // uniform short blinks for this long => "no codes"
    },
    howTo:
      'Ignition ON, engine off. Ground the diagnostic connector to enter self-diagnosis, ' +
      'then aim the box at the Check Engine light. A long flash is the tens digit, a short ' +
      'flash is the units digit (e.g. 4 long + 9 short = code 49). Codes repeat in a loop.',
    codes: {
      11: 'Accelerator pedal position sensor (main) system',
      12: 'Boost pressure sensor system',
      13: 'Barometric sensor (built-in) system',
      14: 'Fuel temperature sensor system',
      15: 'Engine coolant temperature sensor system',
      16: 'Boost air temperature system',
      17: 'Vehicle speed sensor system',
      18: 'Engine speed sensor (backup) system',
      21: 'Engine speed sensor system',
      23: 'Idle switch (accelerator pedal position sensor built-in) system',
      25: 'Timer piston position sensor system',
      26: 'Control sleeve position sensor system',
      27: 'Accelerator pedal position sensor (sub) system',
      41: 'Main throttle solenoid valve system',
      43: 'Timing control valve system',
      46: 'Injection correction ROM system',
      48: 'GE actuator (control sleeve position sensor inoperative) system',
      49: 'Over boost (turbocharger waste gate malfunction)',
      54: 'Immobilizer system',
    },
  },
];
