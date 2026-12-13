# pty-live

A pi extension that runs bash commands in a pseudo-terminal and renders their
output through a headless VT emulator, so build systems and other TTY-aware
programs draw their progress the way they would in a terminal.

It vendors [pi-bash-live-view](https://github.com/lucasmeijer/pi-bash-live-view)
by Lucas Meijer (MIT, `vendored/LICENSE`), then changes three things: it drops the
temp-file output persistence, stops taking over the screen for interactive
`!` / `!!` commands, and replaces node-pty with `script(1)`.

## Why not node-pty

pi is a Bun binary. node-pty's native PTY read does not work under Bun. The
child spawns and runs, its output goes to a PTY master that Bun never reads, and
the command exits 0, so every command looks like it produced nothing. I confirmed
this with a five-line script that only calls `pty.spawn`: no `onData`, and
reading the master fd with `node:fs.read()` returns nothing either. Plain pipes
work fine under Bun.

So each command runs under `script(1)`, which puts it on a real PTY and returns
the output over a pipe. The program still sees a terminal, so colors, progress
bars, and TTY detection all behave normally.

## Install

The only dependency is `@xterm/headless`, the terminal emulator:

```sh
cd ~/.pi/agent/extensions/pty-live
npm install
```

There is no native build step. Commands run under `script(1)` from
util-linux, which is present on any mainstream Linux install.

The extension is auto-discovered at
`~/.pi/agent/extensions/pty-live/index.ts`. No `settings.json` entry is needed.

## Usage

The model opts in per call with `"usePTY": true`. Without it, the bash tool uses
pi's built-in piped execution. You can run one yourself:

```
/bash-pty npm run build
```

`!` and `!!` commands always use the PTY path.

There is no setting to turn this on for every model call, and the `/pty-live`
command from an earlier revision is gone. If the model needs the live view it has
to pass `usePTY`, which the tool description tells it about.

## Why an emulator instead of streaming bytes

A progress bar rewrites the same screen line hundreds of times a second. If you
append those bytes to the transcript you get every intermediate frame: dozens of
half-overwritten lines, and a transcript that scrolls past itself.

Feeding the bytes to a terminal instead means each frame replaces the previous
one. The widget always shows the current screen, and the text handed to the
model is the final state of each screen line rather than the raw byte stream.
`redraw-check.ts` asserts this: four progress frames collapse to one line.

Per-cell style is tracked too, so colors, bold, and dim survive the round trip
rather than being stripped.

A bare `\r` moves the cursor to column zero but does not clear the line, so a
frame shorter than the one before it would leave the old tail behind:
`"Done"` after `"Compiling a very long target"` would land in the transcript as
`"Done] Compiling a very long target"`. `expandCarriageReturns` in
`vendored/pty-session.ts` appends an erase-to-end-of-line after each CR, which is
what the screen already shows. A CR before LF is a line ending and is left alone.

## The two surfaces

Agent `bash` calls with `"usePTY": true` stream into a bordered widget above the
editor while the command runs, then settle to their final output in the tool row.

Interactive `!` / `!!` commands return `operations` from the `user_bash` event.
That matters: returning `operations` (rather than a `result`) keeps them in
pi's normal inline bash output. Returning a `result` is what made the screen get
taken over. The live view for `!` / `!!` is the same widget, not an overlay.

One consequence of the vendored design: `onData` fires once, when the command
finishes, rather than per chunk. The live output for `!` / `!!` comes from the
widget during the run, not from streaming into the bash row.

## Files

```
pty-live/
├── index.ts                 # extension entry: bash tool, user_bash, /bash-pty
├── package.json             # @xterm/headless
├── vendored/                # pi-bash-live-view, MIT (its index.ts is replaced
│   │                        # by the one here, which keeps ! / !! inline)
│   ├── pty-execute.ts       # runs a command, drives the widget, builds results
│   ├── pty-session.ts       # script(1) PTY wired to the emulator
│   ├── pty-kill.ts          # kill the command's process group
│   ├── terminal-emulator.ts # @xterm/headless wrapper, snapshot to ANSI
│   ├── truncate.ts          # result truncation (temp-file writing removed)
│   └── widget.ts            # the bordered live widget
├── tests/
│   ├── mock-provider.ts     # faux provider, so tests need no model server
│   ├── verify-pty.ts        # end-to-end check of the PTY path
│   └── redraw-check.ts      # checks redraw collapse through a real PTY
└── README.md
```

Nothing under `tests/` is loaded by pi. Discovery only reads `index.ts` from a
subdirectory, and there is no `index.ts` there.

`mock-provider.ts` scripts one bash call with `usePTY: true` from `MOCK_COMMAND`,
so the PTY path can be exercised by hand without a real model server:

```sh
MOCK_COMMAND='tput cols' pi --mode rpc --no-session \
   -e ./extensions/pty-live/index.ts \
   -e ./extensions/pty-live/tests/mock-provider.ts \
   --model mock/mock-model
```

## Changes from upstream

`vendored/truncate.ts` no longer writes the full output to a temp file in
`$TMPDIR` and print its path in the truncation notice. pi already stores the tool
result in the session, so the file duplicated it. The notice now says what is
shown without pointing at a path.

`vendored/widget.ts` types the widget factory's `tui` parameter as `TUI` and
`theme` as `Theme` instead of `tui: any`.

`vendored/*.ts` otherwise keeps upstream's single-quote style, so the diff
against upstream stays small. Files under `vendored/` are meant to stay
close to upstream; put new code in `index.ts` or a new top-level module.

## Testing

`verify-pty.ts` drives a bash call with `usePTY: true` through pi in RPC mode
against the mock provider, so no model server is involved, and checks the
emulated output arrives:

```sh
node ~/.pi/agent/extensions/pty-live/tests/verify-pty.ts
```

`redraw-check.ts` runs real commands through `script(1)`, pushes the bytes through
the emulator, and checks four redraw shapes: equal-length frames, a final frame
shorter than the one before it, plain lines, and color across a redraw. It needs
no pi and no model:

```sh
node ~/.pi/agent/extensions/pty-live/tests/redraw-check.ts
```

Both resolve their own paths from `import.meta.dirname`, so either can run from
any working directory.

Both tests fail if the CR handling in `expandCarriageReturns` is removed, so
neither one passes by accident.

## Gotchas

**There is no typechecker here.** pi strips types at runtime without checking
them, so a wrong type annotation runs fine until it throws. `node --check` on a
copy renamed to `.mts` catches syntax errors only.

**`script(1)` writes a log file unless told otherwise.** Its usage is
`script [options] [file]`, and with no file it logs the session to a file named
`typescript` in the working directory. `-q` silences the start/stop banner but
not the logging, so the session runs as `script -q -f -e -c <cmd> /dev/null`.

**`script(1)` must be on PATH.** It ships with util-linux. If it is missing the
spawn fails with ENOENT. That used to be swallowed: the session reported exit
code `null`, `executePtyCommand` treats `null` as "not a failure", and the model
got a successful result with no output. It now throws a message naming the
backend instead. There is deliberately no fallback to the piped path, because
`executePtyCommand` also throws for a nonzero exit, a timeout, and an abort, and
re-running a command that already ran would hide a real failure.

**The PTY starts at 0x0.** `script(1)` does not take a size flag, so the command
is wrapped in `stty cols N rows M` followed by `exec`. Setting the size after the
command starts would let a program read the wrong size on its first check.

**A PTY changes program behavior.** Programs that check `isatty()` turn on
colors, progress bars, and interactive prompts. Some print more or different
output under a TTY than under a pipe.

**The widget needs interactive mode.** In print, JSON, and RPC modes the PTY
still runs and the output is still emulated; there is just nothing to draw into.
`ctx.hasUI` gates it.

**The emulator is sized 100x15.** `DEFAULT_PTY_COLS` and `WIDGET_HEIGHT` in
`vendored/pty-execute.ts`. The widget renders at the width pi gives it, but the
program inside sees 100 columns, so wide output wraps against that width.

**Scrollback is 100k lines** (`XTERM_SCROLLBACK_LINES`), and the text given to
the model is truncated by pi's own limits after that.

**stdin is closed.** `script(1)` runs with `stdio: ['ignore', ...]`, so a command
that reads from stdin gets EOF immediately. Interactive commands that want typed
input will not get it.

**The size is fixed per run.** The PTY is 100x15 for the life of the command, set
once by the `stty` prefix. Resizing the terminal mid-run does not resize the
command's PTY, so a program that redraws on SIGWINCH will not see one.

**`stty` runs before `exec`, and its output is discarded.** The wrapper is
`stty cols N rows M 2>/dev/null; exec ...`. If `stty` is unavailable the size stays
at `script`'s 0x0 default and the command may misreport its width, but it still
runs.
