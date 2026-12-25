# turbo-screens: a screen as data

The core decides what is on a screen; each platform only draws the parts. This crate is the format between them. It knows no app and no platform, so it can become an engine module.

- **The core** builds a `Screen` (tabs, sections, parts) from its state and gives it as JSON. Every word a person reads is in it, already formatted.
- **The painter** draws each kind of `Part` once, with the platform's own kit. It decides how a part looks and moves, never what it says or does.
- **Using a part** sends `{act, of, value, fields}` back (see `Act`). The core answers with a list of *deeds*: things only the platform can do (write a setting down, open the file picker, show a message). The painter does them and asks for the screen again.
- **Facts** the core cannot know (which look the kit has, whether something is running, whether a permission was given) go along when the screen is asked for, as plain data.

## Nothing is forgotten
The names of all parts, tones, icons and deeds are written as Kotlin enums by a test (`core/tests/screens.rs`), into `Kinds.kt`. The test fails when that file is out of date, and the painter's `when` over an enum does not compile while a name is missing. So a new kind of part breaks the build of every painter that cannot draw it. Rewrite the file with `WRITE=1 cargo test -p tv-core --test screens`.

## What belongs here
A part is worth adding when a second screen needs it. Things only one platform can draw (the video, Shorts, YouTube's own pages) stay platform code. Leave a screen as it is when describing it makes it worse, and say so.

## Adding a screen
1. In the core: a function that builds the `Screen`, and one that turns an `Act` into deeds. State that only matters while the app runs (the tab, a filter) lives in the core too.
2. Name it in `Core::run` under `screen` and `act`. A painter then shows it with one line (`DescribedPage(m, "name", room)`).
3. In `core/tests/screens.rs`: every action on the screen must be answered, and every kind of part must appear somewhere.
