# @typerionlabs/typerion

Run Typerion's notebook editor on your own machine. Notebooks are files in a folder you name, and
each one's cells run in a sandbox on `localhost`. Nothing is sent to a Typerion service.

## Quick start

With Node 22 or later:

```sh
mkdir -p ~/notebooks
npx @typerionlabs/typerion ~/notebooks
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

## Notebooks without a folder

Leave the folder out to keep notebooks in the browser's storage for `http://127.0.0.1:<port>`. Use
**Open…** to load a `.typerion.md` file and **Download** to save one.

## A folder of notebooks

Name a folder that exists to keep notebooks as files in it, or `.` for the current one.

- **Listing.** The sidebar lists every `*.typerion.md` file in the folder and its subfolders, after
  any drafts in the browser. It skips `node_modules` and folders whose names start with a dot. A row
  shows the file's front matter `title`, or its file name. Notebooks that share a title also show
  their file's path.
- **New notebooks** are files named from their title, such as `bright-stars.typerion.md`. Until you
  rename a file yourself, it follows the notebook's title.
- **Live.** Adding, removing or renaming a file outside the app, in an editor, Finder or git, updates
  the sidebar. An open notebook with nothing unsaved shows a change made on disk. One with unsaved edits
  says the notebook changed, and lets you keep your version, download it, or take the one on disk.
- **Saving** replaces the file whole, so another program never reads half of it.
- **Deleting** a notebook moves its file to the system's trash.
- **History.** Each notebook's versions, including ones made outside the app, are kept in the cache
  folder below, not in the notebook folder, so a folder under git gains no files.
- **Safety.** Only the app's own page, at `http://127.0.0.1:<port>`, can read or write the folder.
  Notebook sandboxes and other sites can't, and no path reaches outside the folder.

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
bun packages/typerion/dist/cli.js
```

`bun run --cwd packages/typerion test:packed` packs the tarball, installs it into a temporary folder
and runs it under Node and Bun.
