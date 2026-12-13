import { spawn, type ChildProcess } from 'node:child_process';
import { createTerminalEmulator } from './terminal-emulator.ts';
import { killProcessTree } from './pty-kill.ts';

export type PtyTerminalSessionOptions = {
  command: string;
  cwd: string;
  cols: number;
  rows: number;
  scrollback: number;
  shell: string;
  shellArgs: string[];
  env?: Record<string, string | undefined>;
};

type TerminalEmulator = ReturnType<typeof createTerminalEmulator>;

type ExitListener = (exitCode: number | null) => void;

/**
 * A bare CR only moves the cursor to column zero; it does not clear the line. A
 * terminal paints over what follows, so a program that redraws a shorter frame,
 * "Compiling a very long target" then "Done", would leave the tail of the
 * previous frame behind in the transcript. Erase to end of line after each CR,
 * which is what the eye sees on screen.
 *
 * A CR immediately before LF is a line ending and needs nothing. script(1) also
 * rewrites the LF of a CRLF pair into a second CR, so a run of CRs ending in LF
 * counts as a line ending too.
 */
export function expandCarriageReturns(text: string): string {
  return text.replace(/\r+(\n?)/g, (match, newline: string) =>
    newline === '\n' ? match : `${match}\x1b[K`);
}

/**
 * A command running on a real pseudo-terminal.
 *
 * pi is a Bun binary, and node-pty's native read does not work under Bun: the
 * child spawns and runs, but no output is ever delivered, so every command
 * looks like it produced nothing. Bun reads ordinary pipes fine, so the command
 * runs under `script(1)`, which puts it on a PTY while returning the output
 * over a pipe.
 *
 * `script(1)` flags: -q silences its start/stop banner, -f flushes each write
 * so progress updates arrive live instead of at exit, and -e propagates the
 * child's exit status and signal. Without -e it always reports success.
 *
 * The PTY starts at 0x0, so the size is set with stty before the command runs.
 * Doing it afterwards would let a program read the wrong size at startup.
 */
export class PtyTerminalSession {
  private readonly child: ChildProcess;
  private readonly terminalEmulator: TerminalEmulator;
  private readonly startedAt = Date.now();
  private readonly exitListeners = new Set<ExitListener>();
  private _exited = false;
  private _exitCode: number | null = null;
  private _spawnError: Error | undefined;
  private disposed = false;

  constructor(options: PtyTerminalSessionOptions) {
    const { command, cwd, cols, rows, scrollback, shell, shellArgs, env } = options;

    this.terminalEmulator = createTerminalEmulator({ cols, rows, scrollback });

    // Run `stty` first so the command sees the intended size from its first
    // read, then hand the terminal to the real command with exec.
    const sizedCommand =
      `stty cols ${cols} rows ${rows} 2>/dev/null; ` +
      `exec ${shellQuote(shell)} ${[...shellArgs, command].map(shellQuote).join(' ')}`;

    // The trailing /dev/null is the typescript file. script(1) logs the session
    // to a file named `typescript` in the working directory when no path is
    // given, and -q only silences the banner, not the logging.
    this.child = spawn('script', ['-q', '-f', '-e', '-c', sizedCommand, '/dev/null'], {
      cwd,
      // Lead a new process group, so kill() takes down the command and
      // everything it started.
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
      },
    });

    const decoder = new TextDecoder();
    let pending = '';

    const flush = () => {
      if (pending === '') return;
      const text = pending;
      pending = '';
      void this.terminalEmulator.consumeProcessStdout(text, {
        elapsedMs: Date.now() - this.startedAt,
      });
    };

    const onData = (chunk: Buffer) => {
      pending += expandCarriageReturns(decoder.decode(chunk, { stream: true }));
      flush();
    };

    this.child.stdout?.on('data', onData);
    this.child.stderr?.on('data', onData);

    this.child.on('exit', (code) => {
      pending += decoder.decode();
      flush();
      this._exited = true;
      this._exitCode = code;
      void this.whenIdle().then(() => this.notifyExit());
    });

    // A spawn failure (script(1) missing, for example) is not the same as a
    // command that ran and failed. Report it as an error so the model is told
    // what happened instead of seeing an empty successful result.
    this.child.on('error', (err) => {
      this._exited = true;
      this._exitCode = null;
      this._spawnError = err;
      void this.whenIdle().then(() => this.notifyExit());
    });
  }

  private notifyExit() {
    for (const listener of [...this.exitListeners]) {
      listener(this._exitCode);
    }
  }

  get exitCode() {
    return this._exitCode;
  }

  /** Set when the process never started, such as a missing script(1). */
  get spawnError() {
    return this._spawnError;
  }

  get rows() {
    return this.terminalEmulator.rows;
  }

  addExitListener(listener: ExitListener): () => void {
    this.exitListeners.add(listener);
    if (this._exited) {
      void this.whenIdle().then(() => {
        if (this.exitListeners.has(listener)) {
          listener(this._exitCode);
        }
      });
    }
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  whenIdle(): Promise<void> {
    return this.terminalEmulator.whenIdle();
  }

  getViewportSnapshot() {
    return this.terminalEmulator.getViewportSnapshot();
  }

  getStrippedTextIncludingEntireScrollback() {
    return this.terminalEmulator.getStrippedTextIncludingEntireScrollback();
  }

  subscribe(listener: (payload: { elapsedMs: number; snapshot: ReturnType<TerminalEmulator['getViewportSnapshot']>; inAltScreen: boolean; inSyncRender: boolean }) => void): () => void {
    return this.terminalEmulator.subscribe(listener);
  }

  kill() {
    if (this._exited) return;
    killProcessTree(this.child);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.kill();
    this.terminalEmulator.dispose();
    this.exitListeners.clear();
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
