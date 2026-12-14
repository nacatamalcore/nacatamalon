# Changelog

What changed in the current release of `nacatamalon`, and what is waiting for the next one. Earlier
releases are in [changelog/](./changelog/), one file each.

## Unreleased

### Added

- **UI that lays itself out** (`nacatamalon/ui`, experimental): `useUi(style)` makes a box part of a
  UI, and the boxes with `ui` under it are laid out in a column or a row, like a small flexbox:
  sizes in pixels, `'50%'` or `'auto'`, limits, `padding`, `gap`, `justifyContent`, `alignItems`,
  `alignSelf`, `grow`, `shrink` and `basis`. A pinned top box of `'100%'` is the screen, laid out
  again when it changes size; a text that changes, a picture that loads or a child added or hidden
  lays it out again, and nothing else does. The layout never writes a `transform`: it puts the box's
  corner first and the transform is an extra on top. A nine-slice is stretched to its box, a text
  wraps in it, a sprite keeps its size, and a rectangle of shapes is stretched to it (a flat
  background). `overflow: 'clip'` cuts what does not fit at a box's edges; `'scroll'` cuts it and moves
  it inside with the wheel, a drag or `ui.scrollX`/`ui.scrollY`, and `followEnd` keeps a chat or a log
  at its end; `scrollAxis` limits it to one way, and its scroll bar (`scrollbar`, `scrollbarSize`,
  `scrollbarColor`, `scrollbarTrack`) is drawn over its edge and dragged, or given room of its own
  (`scrollbarSpace`). A drag let go slides on (`scrollInertia`, `scrollDeceleration`), `scrollBounce`
  lets it spring back from past an end, `scrollWheelSpeed` scales the wheel, and `pictureDrag:
  'across'` scrolls a row along and drags its pictures across. `scrollUiTo` scrolls a box
  to a place, at once or over a time, and `scrollUiToShow` brings a box inside one into view. In a
  column, a box of its own height never shrinks below what it holds. `getUiRect(box)` is where it
  went. Scene documents write it as a `ui` component.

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
