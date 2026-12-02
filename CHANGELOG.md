# Changelog

What changed in the current release of `nacatamalon`, and what is waiting for the next one. Earlier
releases are in [changelog/](./changelog/), one file each.

## Unreleased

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

## 0.8.7 — 2026-11-26

### Added

- **A state machine can have a name**: `useStateMachine('rest', states, { name: 'life' })`. A saved
  scene writes it with the machine's state (`machine` in its `data` entry) and finds the state again
  by it, so a `useData` added before the machine never takes it. A file from before names still opens
  as it did. `parent` without `state` (or the other way round) is now a type error again.
- **A state machine written as a file** (`.machine`): its states, the arrows between them and the
  steps on the way, for a tool to draw as boxes and arrows. `useLoadMachine({ src })` loads it and
  `useStateMachine(file, { walk: { onUpdate } }, { name: 'life' })` runs it, the code giving only what
  happens each frame. An arrow waits for what a rule waits for (a report, an action, a click), for a
  time in the state (`after`, or a range drawn from the game's random numbers) or, with neither, is
  looked at every frame; it holds by a rule's `if`, goes to a state, to one of several by weight or
  back, and does a rule's steps on the way, as `enter` and `exit` do. `any` arrows leave from every
  state. The file names itself (`DOCUMENTS.MACHINE`); `parseMachineDoc` reads it, saying what it
  refuses, and `serializeMachineDoc` (`nacatamalon/authoring`) writes it back. A behaviour's setting
  can be `type: 'machine'`, so each copy of a box runs a file of its own. A file saved while the game
  runs (an editor's `updateMachine`) is taken on the machine's next frame, in the same state if the
  file still has it. A scene document or a pack lists one as `{ type: 'machine', key, src }`, loaded
  with the rest, and a saved scene lists those its behaviours ran.
- **A tool can see what the state machines are doing**, from `nacatamalon/extend`.
  `stateMachinesOf(box)` lists an object's machines: name, the behaviour that made it, its states, the
  one it is in and for how long, the machine it lives inside, the `.machine` it is made from (`file`),
  and the machine itself, whose `go` sends
  it elsewhere. `onStateMachineChange(store, listener)` is told every change as it happens, `from:
  null` for a machine coming in and `to: null` for one going out or destroyed.
- **The speech voice reads English.** `renderSpeech({ text: 'Hello, player!' })` is read by rules and
  a list of words of our own, in an American accent, with its soft t, its unstressed vowels and its
  questions. Words between `<emphasis>` tags stand out in it too.
- **A word that stands out when text is read aloud**: `<emphasis>` and `</emphasis>` around it,
  with `level="strong"`, `"moderate"` (the default) or `"reduced"`. It is louder, longer and rises
  early. Any other tag in a text throws, and says which.
- **What a store saved is loaded when the game starts.** `applyStoreDocs` loads what each store with
  a file saved, and `createGame` waits for it before the first scene, so a game opened again goes on
  where it was left with nothing to await. A store in `'manual'` mode is left to the game, which loads
  it when it says. One that cannot be read in five seconds does not hold the game: it starts without
  it, and that save is left as it is. A store its code declares late keeps what it holds.
- **Rules that wait for the player**: `{ on: 'action', action }` when one of the game's actions is
  pressed (or let go, `phase: 'released'`), on whatever it is bound to, and `{ on: 'click', box }` or
  `{ on: 'click', tag }` when a box, or anything inside it, is clicked or touched.
- **WebGPU: a graphics card that is lost and comes back.** Another device is asked for and everything
  is made again on it, as WebGL2 does, and the game goes on without hearing of it. `error` is told
  only when no device can be had, or it is lost again and again. A picture that was drawn into comes
  back empty until it is drawn again. Decoded pictures are kept in memory for it.
- **Collision shapes: a body made of several shapes, or of one turned apart from its object.** A
  shape can now be an object of its own under the body's, with `useCollisionShape2d` /
  `useCollisionShape3d` (in a scene, the `collision-shape-2d` / `collision-shape-3d` components). The
  object places it: where it is, how it is turned and how big it is, relative to the body, so it is
  moved, turned and sized like anything else, and a capsule can lie across a ring. It belongs to the
  nearest body above it, or on its own object, and the whole moves as one. Its surface is the body's
  unless it says otherwise (a rubber wheel on a metal cart says only its bounce). A body's own shape
  stays for the common case of one; `collider: null` is a body whose shapes are all under it. Two
  bodies touching by several shapes meet once: `onEnter` when the first pair touches, `onExit` when
  the last parts. A shape is placed once, when it is made; its object destroyed takes it away.
- **`useLoadModel` reads Wavefront files (`.obj`)**, with the material files they name (`.mtl`) and
  their pictures. The model is the same one a glTF gives: `createModel`, `node`, `shading`,
  `textures` and a scene's `mesh` work on it as they do on a glTF. Its objects and groups are its
  pieces, and a piece painted in two materials is two parts. From the material file it takes colour,
  picture, glow and see-through (`Kd`, `map_Kd`, `Ke`, `map_Ke`, `d`/`Tr`, and `map_d` as a
  cut-out); no bones or movements, which the format does not have. The file is told apart from a
  glTF by what it holds, not by its name.
- **A behaviour says what it reports and what it can be told to do.** `registerScript` takes
  `reports` (what it sends with `useReport`: `health`'s `dead`, and `hurt` with the lives left) and
  `actions` (functions of the api it returns: a door's `open`), each with a label and the fields
  that come with it, written like its settings. A tool reads them with `getScriptReports` and
  `getScriptActions` (`nacatamalon/authoring`) and can offer to listen to one or to call one. Like
  `requires`, they only say: nothing runs differently. An action the api does not have as a function
  is said once.
- **Rules: when something happens, if these hold, do these, written as data.** `useRules`, and a
  scene's `rules` component, give a box rules (`TRule`): when a box reports something (`health`'s
  `dead`, from one box, every box of a name or every box carrying a tag, those made later too) or
  when the scene starts; if a
  store's field or what came with the report compares as it says; call an action a behaviour
  declares, destroy, show or hide a box, say words on the texts a box is laid out with (`{key}` taking
  what came with the report, the one in front in a colour if given), play a sound the box or one
  inside it carries (by its file, its id or that box's name), set or add to a store's field,
  report, go to another
  scene or wait. A rule hears a report without taking it from whoever listens with `onReport`. What it
  cannot do (a box that is not there, an action nobody has) is said once and passed by, and a
  condition it cannot read is kept as written and never holds; rules that
  set one another off for ever stop at 32 deep. They run when the game is played, not while a scene
  is edited, and a copy's rules mean its own pieces. A tool sees what they do with `watchRules`
  (`nacatamalon/authoring`): each rule in the game and waiting (`armed`), fired, held by a condition
  (and what it read), done once already, and each step done, passed by (and why) or thrown.
- **`findBoxRef(self, value)`: the box a `'box'` setting points at**, by its id or, failing that,
  its name, looked for nearest first (the box and what it holds, then its parent's, up to the scene),
  so each copy of a reusable box finds its own pieces. An editor writes the id, which a rename does
  not break; a name written by hand works as before. A copy made while the game runs
  (`objectFromDoc`, `copyObject`) gives a behaviour's setting that names one of its pieces by id the
  copy's piece, as it already did a mask's shape.
- **A walking character can be said in the scene**: a `character-body-3d` component (`TCharacter3d`,
  made with `createCharacter3d`) keeps its capsule (`collider`, a capsule with its whole height),
  where it sits (`offset`), the steepest ground it stands on (`slopeLimit`), how fast it falls
  (`gravity`, `null` for the world's) and its layers. The 3D physics puts it in the world with the
  scene, and the behaviour that walks it calls `useCharacterBody3d()` with nothing and gets that one.
  Passing a capsule still works, and now writes the same component on the object, so a scene written
  in code is saved with its character; on an object that has one in its scene, what is passed is not
  used, and it says so once. The object keeps it (`box.character`) whether or not anything simulates,
  so a tool shows the capsule of a scene it only opened. A physics provider is handed it through
  `createCharacter3d`.
- **The debug mode draws the walking characters in 3D**: `useGame().setDebugEnabled(true)` shows each
  `useCharacterBody3d`'s capsule where the world solves it, in the colour of what the game drives
  (`DEBUG_COLORS.driven`). A character keeps no collider on its object, so until now it was the one
  thing in a world the debug mode left out. The one the game is seen from inside (a player in the
  first person) is left out, as from inside its capsule is only a line across the screen.
- **A shape can be turned inside its object** (`rotation`, three angles in radians read as an
  object's own turn, on `physics-body-3d` and `collision-shape-3d` and on `usePhysicsBody3d` /
  `useCollisionShape3d`): a ramp's box tilted under a model that is not, a capsule at a slant. It
  turns about its middle (`offset`), under its object's turn, and grows with its object along its own
  sides; the debug mode draws it so, and a scene writes it only when it is turned. A hull or a mesh
  made of a collision shape is placed about its offset the same way, which is the same place as before.
- **A capsule collider can lie along X or Z** (`axis: 'x' | 'z'` on `TCollider3d`'s capsule, `'y'`
  left out): a bus, a barrel on its side or a pipe is one field, not a shape on a child turned a
  quarter. Its height grows with its object's scale on that axis and its radius with the larger of
  the other two; the debug mode draws it so, and a scene writes it only when it lies down. A
  character's capsule always stands.
- **The debug mode draws mesh colliders as their triangles** and hull colliders as the box about
  their points, from a shape the game loaded or every piece of a model file once it is here (a level
  made in a modelling program). A level is a wire over every face it collides with: the floor, the
  ramps and the walls where they really are, each edge once, worked out once and placed again only
  when its object moves. They were left out before.

### Changed

- **The speech voice's language is English unless `language` says otherwise**, for text, sung lyrics
  and `.vocal` files: what is written in Spanish now says `language: 'es'`. `language` also tells how
  `phonemes` are said, so those with none are said as English; `'none'` says them just as they are,
  as they were before.
- **Spanish text read aloud sounds like Spanish.** b, d and g are soft between vowels, p, t and k have
  almost no air after them, k and g follow their vowel, words run together, and the pitch tells a
  comma, a statement, an exclamation, and a question that asks what from one that asks for a yes or a
  no. Numbers are read. It sounds and lasts differently from before; sounds written as `phonemes`
  are said as they were in language `'none'`.
- **Singing sounds more like someone singing.** Vowels keep near one loudness from low notes to high,
  a note is slid into from before it begins, vibrato goes on through a syllable held over several
  notes, and the singers of a part are each a little unlike the others instead of one voice several
  times over. A line several sing is as loud as one sung alone. Every sung part, `.vocal` files too,
  sounds different from before, and one sung alone can be a little louder or softer under its song.
- **A picture's 3D camera is on its object.** The camera of a picture that looks at the world
  (`createSpriteTexture({ sees: '3d' })` or `'world'`; the `camera-3d` on a `sprite-texture`'s box in
  a scene) is now placed and turned by that object, as anything else on it is: its own `transform` is
  where it is from the object, and moving or turning the object, or what holds it, takes the camera
  along. A security camera is an object placed and aimed like any other. A picture whose object stays
  at the world's origin, unturned, as every one written so far does, sees what it saw before; one whose
  object was placed elsewhere now looks from there. A picture that is a world of its own (`'inside'`)
  is as it was. A `'3d'` picture inside another picture is placed in that one's world, which starts
  at its object; a `'world'` view films the whole scene, and is placed from the top wherever it is.

### Fixed

- **A motion let go of while its file was on its way stays let go of**: the file arriving after
  `releaseAsset` is thrown away, as a picture's is, rather than coming back as ready.
- **The speech voice reads Spanish text better**: a colon, a dash and a parenthesis pause; marks that
  come together ("...", "!...") are one pause, and one before the first word is none; a c that ends a
  word is hard ("Isaac") and "sc" is one s ("discípulo"); accents written as a letter and a mark are
  read. `renderSinging` with no notes says where its beat lands, and a `.vocal` whose singer is not a
  voice is refused when it is read.
- **A detailed shape as a 3D hull collider collides.** The simulation takes a hull of so many edges
  and no more, and a round piece made in detail (a turned chess piece, a model) went over it: the body
  was left with no shape at all and sat still, with only the simulation's own line in the console.
  Such a shape is now wrapped by its outermost points in 44 directions, which always fits and keeps
  its silhouette.

- **A model lit at every pixel (`perPixel`) takes the fog at every pixel too.** It was still worked out
  at the corners and smeared, so a big floor of two triangles whose corners all reach past the fog's
  `far` was lost in it whole, the part under the camera included, and in a fog the colour of the
  background it seemed not to be drawn at all. A model lit at the corners keeps its fog at the
  corners, the way the era did it.
