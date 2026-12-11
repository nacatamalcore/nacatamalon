# Changelog

What changed in the current release of `nacatamalon`, and what is waiting for the next one. Earlier
releases are in [changelog/](./changelog/), one file each.

## Unreleased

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

## 0.8.8 — 2026-12-03

### Added

- **`setText(box, text)` changes what a box says**: every text the box is laid out with (a word and
  its shadow change as one), not the letters a behaviour made on it. A behaviour that finds the
  "GAME OVER" box by name writes in it with one call, as a rule's `say` step does. A box with no text
  is warned about, once, and it answers `false`.
- **The free side of `keep` has limits**: `minWidth` and `maxWidth` with `keep: 'height'`,
  `minHeight` and `maxHeight` with `'width'`, in game pixels, in `createGame` and in a project. Past
  the most the game stops seeing more world and the rest is bars, placed by `align`; under the fewest
  it is drawn smaller so they all fit, which makes them the safe zone. `computeCanvasLayout` takes
  them as its last argument (`TCanvasLimits`).
- **A box pinned to the screen can count its place from an edge** (`anchorTo`, in a scene document
  too): `{ x: 1, y: 0 }` is the top-right corner, and a score at `x: -80` stays 80 pixels in from the
  right on any width. `transform` stays as written; what it draws, what the pointer touches, its
  hitboxes and `worldPlacementOf` count the point in. `TEditorHandle.setScreenSize2d` gives a tool the screen size it counts from, for a view
  bigger than the game's screen.
- **A camera says where a screen of another shape shows its extra world** (`spare`, on `useCamera2d`
  and on an orthographic `useCamera3d`, in a scene document too): `0`, the default, all of it on the
  right and below, as always; `0.5`, as much to the left as to the right, so what was laid out in the
  middle of the game's own screen stays in the middle of every phone. `transform` then counts from the
  corner of the game's own screen, wherever it falls: at `0.5`, following with `hero.x - width / 2`
  (the game's `width`, at zoom 1) keeps the hero in the middle of any screen. The picture, the
  pointer, parallax, `useCameraFollow`, mirrors, the listener and a photo's boxes all count it; a view
  drawn into a picture of its own size does not.

### Fixed

- **A perspective camera keeps how wide it sees in a game that keeps its width** (`keep: 'width'`): its
  `fov` is what it sees on the game's own screen, and a taller screen now sees more above and below.
  It kept the height's angle, so a taller phone saw less to the sides, the opposite of what the game
  keeps. `fov` was documented as how wide the view is: it is how tall.
- **`scaling: 'integer'` is crisp on Retina screens and phones at 2× and 3×**: above a density of
  1.5 the canvas now comes out a whole number of CSS pixels where a scale near the largest allows it,
  as browsers paint a pixelated canvas evenly only then (Chromium drew a game 382.5 CSS pixels wide
  at a density of 2 with columns of 2 and 3 of the screen's pixels). At 2, 3 and 4 it always does
  from 1× up, unless `minWidth` or `minHeight` holds the free side or it has room for only a few
  pixels (3 rows at 12.25× at a density of 4 are 36.75 CSS); at densities such as 2.625 it
  seldom can without drawing the game much smaller, and keeps the largest scale as before. It never
  goes from 1× or more to under it for that. 255 pixels at a density of 2 take 3× rather than 3.5×; 160 still
  take 3.5×. The free side of `keep` is made whole the same way, a few pixels short of `maxWidth` or
  `maxHeight` if it must, so it can fill a few CSS pixels less of the container than before.
- **`scaling: 'integer'` never takes a smaller scale in a bigger window**: at 125% a game a pixel too
  big for 1× was drawn at its exact fit (0.99×) and one that just fitted at 0.8×. The exact fit is now
  only for when not even one of the screen's pixels a game pixel fits, so on a screen of more than
  one a game bigger than its window is drawn crisp at one of them a game pixel (0.5× at a density of
  2, 0.8× at 125%) where it was drawn at its exact fit.
- **The free side of `keep` sees all the world that fits**: a floating-point rounding lost a column
  (7 game pixels at 9/7× in 9 came out 6).
- **`scaling: 'fill'` stays inside a container with fractions**: it was rounded up, half a pixel past
  it; now down to the screen's pixels, as the other modes.
