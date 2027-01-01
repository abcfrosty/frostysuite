# How the pages are made

Every app has one folder here. The pages are written by `make.py`, so never edit a `README.md` by hand.

```
apps/<id>/app.json     what the app is (see below)
apps/<id>/changes.md   what is new, newest version first
apps/<id>/pictures/    demo pictures, about 1600 wide
apps/<id>/README.md    made by itself
```

`app.json`:

| Name | What goes in |
|---|---|
| `name`, `line`, `tint` | Exactly as in the installer (`setup/src/apps.rs`), otherwise `make.py` stops |
| `version` | The version that is out, or `null` while there is none |
| `about` | One or two sentences: what somebody gets from it |
| `install` | Steps, only what is special about this app |
| `can` | `[{"name": "Watch", "points": ["..."]}]`, short points |
| `demo` | `{"file": "tour.webp", "text": "..."}`, the moving picture on top of its page and on the front page, under 10 MB |
| `pictures` | `[{"file": "home.png", "text": "The home screen"}]`, two beside each other |
| `keys` | Optional: `[{"does": "Save a clip", "key": "Alt + F8"}]` |
| `know` | Honest things to know before installing |
| `licence` | One or two sentences |

`changes.md`:

```
## 1.1.0
- One line for each thing somebody notices
```

## A new app, or an update

1. New app: one entry in `setup/src/apps.rs`, a picture in `setup/ui/icons/<id>.png` and a folder here.
2. `python make.py` writes all pages and banners, and checks that everything fits together.
3. `setup/release.ps1` makes the files of the release, `setup/publish.ps1` puts it out: source, files, the text from `changes.md`, and the pages with the new versions.

The pictures show made-up titles and clips only. No names, accounts, folders or other people's film posters.
