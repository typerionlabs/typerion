# Working without a host

A notebook is a file, so you need no account and no server to write one. Check the file on your
machine, then open it in Typerion's local app. A host may offer more, such as an MCP server to
connect your agent to. Its own instructions say how.

## Check it

    npx --yes @typerionlabs/check@latest notebook.typerion.md --json

It type-checks the file with the editor's checkers, and runs no cell. See `checking-and-publishing`.

## Open it in Typerion

Typerion's local app opens a notebook file in the browser: on its front page, choose or drop the file
under Open notebook. It opens as a new draft, kept in that browser only, where its cells run.
Download saves it as a new `.typerion.md` file, named for its title, with its lock.
