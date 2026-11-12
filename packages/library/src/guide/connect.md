# Working without a host

A notebook is a file, so you need no account and no server to write one. Three things work on the
file itself: the check, the run, and Typerion's local app. A host may offer more, such as an MCP
server to connect your agent to. Its own instructions say how.

## Check it

    npx --yes @typerionlabs/check@latest notebook.typerion.md --json

It type-checks the file with the editor's checkers, and runs no cell. See `checking-and-publishing`.

## Run it

    npx --yes @typerionlabs/run@latest notebook.typerion.md --json

It runs every cell in a headless browser on this machine and reports how each one ended. Controls
keep their default values, and nothing is clicked.

Neither is on npm yet. If `npx` can't find them, give the author the file unchecked, and say so.

## Open it in Typerion

Typerion's local app opens a notebook file in the browser: on its front page, choose or drop the file
under Open notebook. It opens as a new draft, kept in that browser only, where its cells run.
Download saves it as a new `.typerion.md` file, named for its title, with its lock.
