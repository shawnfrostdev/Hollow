# Contributing

Found a bug? [Open an issue](https://github.com/shawnfrostdev/Hollow/issues/new/choose)
with the link you tried. For anything bigger than a small fix, open an issue
before you write code. Hollow uses the [MIT license](LICENSE), and so will
anything you contribute.

## Set up

Follow [Development](README.md#development) in the README. For the extension:

```bash
cd apps/extension
npm install
npm run package
```

Then load `apps/extension/dist/hollow-extension` in Chrome.

## Check your change

CI runs these on every push and pull request:

| Folder | Commands |
| :--- | :--- |
| `apps/api` | `.venv/bin/python -m pytest` |
| `apps/extension` | `npm run typecheck` and `npm test` |
| `apps/web` | `npm run lint` and `npm run build` |

If you changed the extension, run `npm run package` and commit the new zip in
`apps/web/public`. CI fails when it is out of date.

The tests don't contact the real sites, so also try a real link from each site
your change affects. Sites change without notice.

## Commits

- One change per commit, and every commit should work.
- Write the subject as an instruction, in 50 characters or fewer:
  "Keep non-Latin titles in file names".
- Use the body to say what was wrong and why this is the fix.
- Never commit `.env` or cookie files.

If users will notice the change, add a line under **Unreleased** in the
[changelog](CHANGELOG.md).

## Release

Only the owner can release, because updates are signed with a private key kept
in `~/.config/hollow/update-key.pem`.

1. In the changelog, move the unreleased lines under a new heading, such as
   `## [1.1.0] - 2027-01-15`, and update the links at the bottom. Raise the
   middle number for new features and the last one for fixes only. The link uses
   the tag, which is a plain number that goes up by one: `v2`, then `v3`.
2. Commit and push to `main`.
3. Run `setup/publish.sh`.

The script runs the tests, builds and signs the setup file, and creates the
GitHub release. Installed copies pick it up within four hours. A release goes to
everyone, so try the change yourself first.

> [!WARNING]
> Back up the key. Without it, installed copies refuse new versions and each Mac
> has to be set up by hand again.
