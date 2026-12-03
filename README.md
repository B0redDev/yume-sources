# Yume Sources

Source catalog for Yume, a native macOS manga reader. Each source is a JavaScript
adapter for Yume's JavaScriptCore runtime and can be updated independently of
the app.

## Install in Yume

Open **Fonti → Cataloghi**, add the catalog URL, then install **MangaFox** from
the source list.

```text
https://raw.githubusercontent.com/B0redDev/yume-sources/main/index.json
```

## Source updates

Keep adapters in `sources/` and their manifests in `index.json`. Bump the
manifest version when changing an adapter so Yume can offer the update. Verify
search, title details, chapter listing and image loading in Yume before adding
a source to the index.
