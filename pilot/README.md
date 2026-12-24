# Kaneo on Calque

This branch is [Kaneo](https://github.com/usekaneo/kaneo) at `dbe13ef8` with
its project board served by [Calque](https://github.com/calque-sh/calque). It
is an example of putting Calque in an existing application, maintained by
Calque's author and not by the Kaneo project. Report problems with it on
Calque's repository.

A page holds every row of the workspace that its member may read, and the board
is a local query over them. A change in PostgreSQL reaches the open pages. A
member who loses a project loses its rows, without a reload for anyone else.
The rest of Kaneo still uses its own API, and every write goes through it.

## Run it

You need Docker, Node.js 24 and pnpm. The ports are 1337, 5173, 8797 and 25491.

```sh
pnpm install
pnpm build:dependencies # Kaneo's own packages
./pilot/setup.sh      # a disposable PostgreSQL and the keys
./pilot/api.sh        # Kaneo's API, in its own terminal; creates the tables
./pilot/prepare.sh    # what Calque needs in the database, accounts and tasks
./pilot/calque.sh     # in its own terminal
./pilot/web.sh        # in its own terminal
```

Open <http://localhost:5173> and sign in as `ada@example.test`, who owns the
workspace, or `bob@example.test`, who may open one of its three projects. The
password of both is `pilot-pass-1`. `WITHOUT_CALQUE=1 ./pilot/web.sh` runs the
same page on Kaneo's API alone.

To remove it all, run `docker rm -f -v kaneo-on-calque-pg` and delete
`~/.local/state/kaneo-on-calque`.

## What the port changes

- `pilot/schema.sql`: every table a page holds gets one column that says which
  workspace or project a row belongs to, filled by triggers. A link between two
  tasks gets one row per end, so it can cross projects.
- `apps/api/src/calque`: signs a grant naming the projects a member may open,
  and revokes the member's grants when their access changes.
- `apps/web/src/calque`: opens the client, reads the board, and puts it in the
  query cache the page already used.
- `packages/libs/src/hono.ts`: after a write, waits until the page's rows hold
  it, so a read that follows sees it.
- `pilot/calque.config.json`: the tables and columns pages may hold.

## Browser checks

With everything running and Google Chrome installed:

```sh
PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs node pilot/access.mjs
```

`access.mjs` moves tasks, links and access between projects. `own-writes.mjs`
reads right after writing, and `torn.mjs` reads the board under constant
writes, looking for a change it holds only half of. `live.mjs` and `drag.mjs`
cover a change from elsewhere and a dragged card.
