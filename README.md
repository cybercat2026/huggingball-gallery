# huggingball-gallery

The HuggingBall Moments gallery: finished occasion pieces, desktop widgets and wallpapers that the
companion shows on the right day, filled with what it knows about the user. The app compiles a
starter set in and downloads the rest from signed releases of this repository.

## Layout

```
occasions.json          the occasions the app watches for (dates, holidays, signals, calendar words)
packs/<id>/piece.json   manifest: surface, occasions, art, slots, regions, locales
packs/<id>/index.html   the piece (plus any local .js/.css/.svg it uses)
packs/<id>/sample.json  slots for the dev harness and the preview image
packs/<id>/preview.*    preview image (npm run previews)
shared/                 code packs may include (the particle stage)
harness/                dev server and a copy of the app's Studio kit
keys/<keyId>.pub.json   public signing keys compiled into the app
revoked.json            optional: { "revoked": ["<id>@<version>", "<id>"] }
```

## Surfaces

- `stage`: a full-window moment the companion opens for the user.
- `desktop`: a small window placed on the desktop (`size` gives its width and height).
- `wallpaper`: a full-screen background behind everything; keep it calm and leave room for windows.

## Slots

Each slot is either filled by the host (`from: "host"`, with one of the host fields: user.language,
character.name, date.*, bond.days, occasion.*, work.end, region) or written by the companion
(`from: "ai"`, with an `about` telling it what to write). The app injects the values as JSON in
`<script type="application/json" id="hb-piece">`; the piece reads them with
`hb.piece(defaults)` and picks its own copy with `hb.local({...})`.

## Quality bar

Every piece has its own medium and art direction: no shared template. It must be finished, work
in all seven locales, respect reduced motion, save its small state with `hb.store`, and tell the
companion about meaningful moments with `hb.say`.

## Working on packs

```sh
npm install --no-save playwright   # only for previews
npm run dev                        # http://localhost:4173, ?lang=zh-CN, ?fresh
npm run check                      # manifest, page and size rules
npm run previews                   # preview images from sample.json
npm run sync-kit                   # copy the Studio kit from ../cybercat-source
npm run bundle:app                 # write the starter set (app-bundle.json) into ../cybercat-source
```

## Releasing

1. Bump `version` in each changed `piece.json`.
2. Tag and push: `git tag v2026.12.04 && git push origin v2026.12.04`.
3. The Release workflow checks, builds and signs `dist/` with the `GALLERY_SIGNING_KEY` secret,
   attaches it to a GitHub Release and mirrors it to the `dist` branch for jsDelivr.

The app fetches `gallery-index.json` and `gallery-index.sig` from the latest release (falling back
to the jsDelivr mirror), checks the Ed25519 signature against the keys it was built with, and
accepts a bundle only if its SHA-256 matches the signed index.

### Signing key

`npm run keygen -- <secret-file-outside-the-repo>` creates a key, commits its public half under
`keys/`, and writes the secret to that file. Store the secret as the `GALLERY_SIGNING_KEY`
repository secret; never commit it. To rotate, add a new key, ship an app that trusts both, then
switch the secret.
