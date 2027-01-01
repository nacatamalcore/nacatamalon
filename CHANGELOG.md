# Changelog

What changed in the current release of `nacatamalon`, and what is waiting for the next one. Earlier
releases are in [changelog/](./changelog/), one file each.

## Unreleased

### Changed

- **Models that keep still cost less**: where a model is and which way its surfaces face are worked out
  again only when it, or a box above it, has moved, and how it lands on the screen once a frame
  rather than twice. With 10,000 still models the processor's part of a frame is about a fifth
  shorter. Nothing to turn on, and it draws the same.
- **The card is sent only what changed**: a model that keeps still, seen by a camera that does too, is not
  judged on or off the screen again, nor its numbers written or sent again, unless nearly everything else moves.
  On WebGPU sprites that have not changed are not sent again either. With 20,000 models off the screen a
  frame takes about a quarter less of the processor. Nothing to tell the engine: it compares the numbers
  it draws with, so moving something is still just writing to it.
- **Models make far less memory every frame**: which lights reach each one, how its pictures are read and
  which way it faces are worked out without making anything new. 10,000 models make about 0.6 MB a frame
  instead of 2 to 4, so there is less to clean up while a game runs. The numbers are the same to the last bit.
- **Models drawn alike go together even when made by turns**: a tree, a rock, a tree used to be a draw
  each, and now all the trees are one and all the rocks another. 5,000 models of 8 shapes take 36 draws
  instead of some 5,000. Nothing to turn on: glass, `zIndex`, masks and models that touch keep their
  order. Only solid models are moved, and one with a texture counts when no pixel of it is see-through:
  painted with `createPixelTexture`, a file saved without an alpha, or a PNG of up to 256 by 256 that
  has one and does not use it. Save a bigger one without its alpha.
- **Shadows of models alike are drawn together**: what casts went into the shadow map one by one, and now
  a run of the same shape goes in one draw on WebGPU and up to 48 at a time on WebGL2. 169 cubes under a
  sun take 3 draws a frame instead of 171, and 9 instead of 174 on WebGL2. A shadow has no colour, so
  cubes of different colours and materials go together too. Nothing to turn on, and it draws the same. Models
  with bones, cut out of their texture (`alphaCutoff`) or moved by their own shader still cast one by one.

### Fixed

- **WebGL2 on Windows no longer goes blank with many models alike**: a scene with 17 or more of the
  same model side by side lost the graphics context a few seconds in, where the browser draws through
  Direct3D 11. Runs of models alike are now drawn up to 48 at a time, a size its compiler takes.

## 0.9.0 — 2026-12-22

### Added

- **A scene document takes props**: `change('Level1', { props: { level: 3 } })` lays them over the settings of
  the behaviours on the scene's top box, that time it is opened, and a restart gives them again. A
  rule's `scene` step takes them too: `{ do: 'scene', scene: 'Level1', props: { level: 3 } }`. The first scene takes
  them after its name: `createGame('#app')(scenes, 'Level1', { level: 3 })`.
- **UI that lays itself out** (`nacatamalon/ui`): `useUi(style)` makes a box part of a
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
- **Languages** (`nacatamalon/language`, experimental): a game says its words in the language it is
  in, and changes as it runs. `createGame({ languages: { files: ['languages/en.lang',
  'languages/es.lang'] } })` gives them, a `.lang` file each with the words by key, and the game opens
  in the player's last choice, their system's language or the main one. A text says a key with
  `textKey` (in `createText`, in a scene document, `setTextKey` as it runs), with gaps by name
  (`'{name} has won'`) and forms by number as each language counts (`{ "one": "{n} coin", "other":
  "{n} coins" }`); so do a binding (`format.textKey`), a selector's choices (`choiceKeys`) and a rule's
  `say`. A language can name its font and how it writes numbers, and a text it lacks is said in the main
  one. `useLanguage()` is the one it is in, the ones there are, `set` and `t`.
- **Buttons and the focus** (`nacatamalon/ui`): `useButton` makes a box a button pressed
  by a click and by `ui-accept`, with `disabled`, `toggle`/`selected`, `focusable`, named neighbours
  and an engine-drawn focus frame; the keys, the d-pad and the stick move the focus to the nearest
  button (`ui-up`, `ui-down`, `ui-left`, `ui-right`, repeated while held), shown only to a player on
  the keys or a pad. `useFocusScope` keeps the focus to a menu (`wrap`, `defaultFocus`) or makes a
  window over the rest (`modal`: nothing under it takes the pointer or the focus, which goes back
  where it was when it closes), and hears `ui-back`. Buttons tell `press`, `toggle`, `focus` and
  `blur`, scopes `back`. `focusUi(box)` focuses from code (a button not laid out yet, once it is), and `useUiFocus().takingInput` tells a game
  when the UI has the player. A button's `focusShown` says the focus is on it and shown, for a game
  that draws its own frame. Scene documents write them as `button` and `focus-scope` components.
- **More of a UI's layout** (`nacatamalon/ui`): `wrap` puts children that do not fit on
  another line (an inventory grid), with `rowGap`, `columnGap` and `alignContent`; `margin` keeps room
  around a box (below none pulls it over its neighbours); `position: 'absolute'` with `top`, `right`,
  `bottom` and `left` (pixels or a share) places a box from its parent's edges, out of the line (a
  badge, a close button); `aspectRatio` makes the size not given from the other. `fit` sizes a box's
  sprites to its room (`fill`, `contain`, `cover`, which cuts what is left over by its anchor), and
  `fitScale: 'whole'` keeps pixel art to whole steps. `getSafeInsets(box)` says where a phone's notch,
  corners and home bar cover the game's screen, and a pinned root with `safeArea: true` keeps clear of
  them; in a browser the page needs `viewport-fit=cover`.
- **Themes, bindings, controls and presentation for a UI** (`nacatamalon/ui`): a theme
  (a `.theme` file, `createUiTheme`, or the engine's own `'nacatamalon:default'`) says how boxes look,
  with colours, sizes and fonts by name and styles by kind of box (`button`, `panel`, `label`,
  `image`, `progress`, `slider`, `selector`) or by name (`useUi({ style })`, `basedOn`), each with how
  it looks `hover`, `pressed`, `focused`, `disabled` and `selected`, eased by a `transition`, and the
  sounds of the UI. A game gives one to all its UIs with `createGame`'s `uiTheme` and changes it with
  `useUiTheme().set`; a box can name its own. What a box says itself wins over its theme.
  `useUiBind` shows a field of a store on a box (its words, with a `format`; whether it is shown or
  can be used; a bar's value and most), and a slider's, a selector's and a toggle's go both ways.
  `useProgress`, `useSlider` and `useSelector` make the controls of an options menu, for the keys, a
  pad and the pointer. `offsetX`, `offsetY`, `scale`, `rotation`, `opacity` and `tint` draw a box
  moved, grown, turned or faded without laying anything out again: what states, tweens and motions
  move. A text's `reveal` shows its first letters, laid out whole, and `useTextReveal` plays it at a
  number of letters a second. Scene documents write them as `ui`, `bind`, `progress`, `slider` and
  `selector` components. A progress bar fills round too (`direction: 'clockwise'` or
  `'counterclockwise'`, `startAngle`, `sweep`, `thickness`): a cooldown ring or a half gauge. And
  `layoutTransition` makes a box slide to where a new layout puts it, without laying it out again.
- **Marks in a text** (`rich: true` in `createText`): `[color=gold]` for a word of
  another colour (a UI theme's by name too), `[size=2]` for a bigger one, with its line as tall as it
  needs, `[shake]` and `[wave]` for letters that move, `[icon=coin]` for a drawing among the words, from
  the text's `icons` or its UI theme's, and `[action=jump]` for the control that action is on, for the
  keyboard or the pad, whichever the player used last: its drawing, or its name. A mark that is not
  right is shown as it is written and the console says why; `[[` writes a bracket. Reveals, `letterAt`,
  `measureText` and a UI's layout all take them in. Scene documents write `rich` and `icons`.
- **Lists and grids in a UI** (`nacatamalon/ui`): `columns` lays children out in a grid
  of equal columns, and the focus finds its way into a last line that is not full. `useUiList` shows a
  list of a store, a box per item made by a component: the game changes the store and the boxes
  follow, each with its item when it is sorted (`key`), with the focus passing on when a row goes.
  `useUiBind({ from: 'row' })` shows or edits a field of the row's item, `to: 'image'` shows a
  picture, and the list tells which row was pressed (`onPress`, the report `row-press`). Scene
  documents write it as a `list` component, whose first box is what every row is made of.
- **UI over things of the world** (`nacatamalon/ui`): `useUiFollow` keeps a UI over the
  box it is in, another or a point, in 3D or 2D: a health bar, a name, the key of a door. It keeps its
  size in pixels, or gets smaller with distance (`scaleWithDistance`), and takes neither the turn nor the
  size of the model. `edge: 'stay'` keeps it at the edge of the screen while what it follows is out of
  view, with an `arrow` turned to it; `maxDistance` fades it away, measured from the camera or from the
  player (`distanceFrom`); `hideBehindWalls` hides it behind models. The nearest is in front, and all are
  under the screen's own UI. Scene documents write it as a `follow` component.
- **UI inside a 3D model**: a picture of `createSpriteTexture` is the screen of the UI in
  it (`'100%'` and anchors count from its size), and with `pointer: true` it is pressed on the models that
  show it, flat or curved: buttons, hover, sliders, scrolling, `useClick` and `usePointer`, in the
  picture's pixels. The game's own UI and nearer models cover it; `pointerThrough` names a tag that lets
  the pointer through (a glass) and `pointerDistance` how near it must be. With the mouse captured it is
  aimed from the middle of the screen, and `focusUi` takes the keys and the pad into it; the new
  `useUiFocus().blur()` takes them out. `fps` draws a picture fewer times a second. `castRay` gives `uv`, where on the picture the ray met the model. Models
  keep their picture coordinates in memory for this, 8 bytes a corner.
- **Lists in a `.store` file**: a field of type `list`, with typed `columns` and the rows it starts with.
- **A pack brings its stores**: `useLoadPack` makes the stores a pack carries (its `.store` files) when
  it lands, with what they saved, before anything of it is placed, so a game no longer calls
  `applyStoreDocs` on them itself. A store a file of the game's already shaped is never changed; one
  declared only in code gets the pack's file on top, as a project's does, and both are said.
  `pack.stores` lists their keys.

### Changed

- **What a mask's rectangle hides is not drawn at all**: a drawing wholly outside it is left out like
  one off the screen, so a long list costs little more than the rows it shows, and a UI where nothing
  changed is looked over faster. A still list of 500 rows went from 4 ms to 2.8 ms of a frame in the
  browser, and from 80 ms to 39 ms as a native game. Sets of shapes off the screen are left out too.
- **Many models alike are drawn together**: those with the same shape, pictures and material that come
  one after another go to the card in a single draw, on WebGPU and WebGL2, each still with its own
  place, colour and lights. Nothing to change in a game, and the picture is the same.
- **Views, lights and `perPixel` cost less**: a view of a big world no longer copies what it cannot
  see, choosing the lights of each model leaves nothing for the garbage collector, and a `perPixel`
  material no longer works out its light at the corners too.

### Fixed

- **Space, the arrows, Page Up, Page Down, Home and End no longer scroll the page while the game is in
  use** (its canvas was the last thing clicked, touched or focused). Clicking or focusing anything else
  gives them back to the page, and a field that is typed into always keeps them.
