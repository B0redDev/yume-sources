# Yume Library

Source catalog for Yume, a native macOS manga reader. Each source is a JavaScript
adapter for Yume's JavaScriptCore runtime and can be updated independently of
the app.

## Install in Yume

Yume includes this catalog by default. In older versions, open **Fonti → Cataloghi**
and add the URL below to install MangaFox, MangaWorld (IT), MangaDex (IT/EN), and Manganato (EN).
Mangago requires a Yume build with rendered page support.

```text
https://raw.githubusercontent.com/B0redDev/yume-sources/main/index.json
```

## Source updates

Keep adapters in `sources/` and their manifests in `index.json`. Bump the
manifest version when changing an adapter so Yume can offer the update. Verify
search, title details, chapter listing and image loading in Yume before adding
a source to the index.

`Client.getRendered(url, { contentSelector, canvasSelector })` loads an HTTPS page
on the source's host in an isolated WebKit session. The options can limit the HTML
to matching elements and include the first visible matching canvas as an image
with a `data-yume-canvas-parent` attribute.
