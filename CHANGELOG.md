# Changelog

What changed in the current release of `nacatamalon`, and what is waiting for the next one. Earlier
releases are in [changelog/](./changelog/), one file each.

## 0.8.9 — 2026-12-11

### Added

- **A game can let the page show through** (`transparent: true`, in `createGame` and in a project):
  for a game set into a web page. The canvas is see-through where nothing is drawn, as much as the
  background's alpha says; a game that says `transparent` and no background has none. Without it the
  screen is opaque as before, and the background's alpha still does not count. Chosen when the game
  starts, on WebGPU and WebGL2 alike. Its screen effects change only what is there, and a photo or a
  clip of it is see-through where the screen is.
- **`fade`, `dissolve` and `pixelate` cover in alpha too**: once whole, their colour hides what was
  see-through behind it (in a picture, or the page behind a `transparent` game). An opaque screen
  looks as before.

### Changed

- **Drawing costs much less of the frame**, with the same picture, pixel for pixel: 20,000 sprites
  went from 9.6 ms to 1.6 ms of a frame, 10,000 sprites each with its own `useUpdate` from 11.2 ms
  to 2.2 ms, and 2,000 identical models from 3.5 ms to 1.4 ms on WebGPU. WebGL2 gains the same with
  sprites, and its models now take a quarter to a third of what they took (2,000 of them, 14.4 ms
  to 3.7 ms).

### Fixed

- **WebGL2 no longer hides models behind 2D drawn before them in a frame with shadows**: the shadow
  pass left depth on, so a background with a negative `zIndex` wrote depth and the models vanished
  behind it.
