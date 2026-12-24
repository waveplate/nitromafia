Source: https://github.com/Antonio-R1/engine-sound-generator
Revision: c76c5adb9e63f5a54fb0def3b97e8e0ac1a7dea1
License: MIT (retained in LICENSE).

Only the engine/waveguide C++ core is included. Local changes initialize the
delay buffers and crank phase, and own delay/muffler buffers with vectors so
changing parameters releases the old buffers. Combustion and intake synthesis
retain the upstream behaviour. The custom worklet bridge preallocates its
audio buffers and skips synthesis while muted; it does not use Three.js or
the upstream positional-audio/Doppler wrapper for the player's own engine.

Rebuild with `node scripts/build-engine.mjs`. The output is one self-contained
WASM AudioWorklet in public/audio/engine-generator/engine-worklet.js.
Processor messages update the waveguide, cylinder and muffler parameters live.
