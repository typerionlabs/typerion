# @typerionlabs/typerion

Run Typerion's notebook editor on your own machine. Notebooks stay in your browser, and each one's
cells run in a sandbox on `localhost`. Nothing is sent to a Typerion service.

This package is private until its first release. The commands below show how it will run once
published.

## Quick start

With Node 22 or later:

```sh
npx @typerionlabs/typerion
```

The command prints the app's address, `http://127.0.0.1:5280`, and opens it in your browser. Press
Ctrl+C to stop it.

## Options

| Option          | What it does                                                                       |
| --------------- | ---------------------------------------------------------------------------------- |
| `--port <port>` | Serves the app on another port. Its sandboxes and runtime files take the next two. |
| `--no-open`     | Prints the address without opening a browser.                                      |
| `--version`     | Prints the package version.                                                        |
| `--help`        | Prints usage.                                                                      |

A taken port stops the command with a message rather than moving to another, since your browser keeps
notebooks per address: the same port finds the same notebooks next time.

## Notebooks and files

Notebooks are kept in the browser's storage for `http://127.0.0.1:<port>`. Use **Open…** to load a
`.typerion.md` file and **Download** to save one.

## Network use

The editor, checking and TypeScript cells work offline. Python and R download their runtimes from
their CDNs the first time a notebook uses them. The command keeps those files, checked against their
pinned hashes, in your cache folder, so later runs start them with no network:

| System  | Folder                                       |
| ------- | -------------------------------------------- |
| macOS   | `~/Library/Caches/typerion`                  |
| Linux   | `~/.cache/typerion`                          |
| Windows | `%USERPROFILE%\AppData\Local\typerion\Cache` |

Packages that a notebook imports, such as npm modules and Python wheels, still download from their
registries.

## Try it from a checkout

```sh
bun install
bun run --cwd packages/typerion build
node packages/typerion/dist/cli.js
```

`bun run --cwd packages/typerion test:packed` packs the tarball, installs it into a temporary folder
and runs it under Node and Bun.
