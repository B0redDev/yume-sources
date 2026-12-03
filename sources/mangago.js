class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    getHeaders() {
        return { Referer: this.source.baseUrl + "/" };
    }

    absoluteURL(url) {
        if (url.startsWith("//")) return "https:" + url;
        if (url.startsWith("/")) return this.source.baseUrl + url;
        return url;
    }

    async load(url, renderOptions = {}) {
        const res = await this.client.getRendered(this.absoluteURL(url), renderOptions);
        if (res.statusCode < 200 || res.statusCode >= 300) {
            throw new Error(`Mangago: HTTP ${res.statusCode}`);
        }
        return new Document(res.body);
    }

    manga(card) {
        const title = card.selectFirst("h3 a");
        const cover = card.selectFirst("a[href*='/read-manga/']:has(img)");
        const img = cover.selectFirst("img");
        const name = title.text || cover.attr("title") || img.attr("alt");
        const href = title.getHref || cover.getHref;
        if (!name || !href) return null;
        return {
            name: name.replace(/<[^>]+>/g, "").trim(),
            link: this.absoluteURL(href),
            imageUrl: this.absoluteURL(img.getSrc)
        };
    }

    async getPopular(page) {
        if (page > 1) return { list: [], hasNextPage: false };
        const doc = await this.load("/");
        return {
            list: doc.select("div:has(> div > h2:matches(^Popular Manga$)) > div + div li").map(card => this.manga(card)).filter(Boolean),
            hasNextPage: false
        };
    }

    async catalog(url, nextPageSelector) {
        const doc = await this.load(url);
        const list = doc.select(".box").map(card => this.manga(card)).filter(Boolean);
        const hasNextPage = doc.select(nextPageSelector).length > 0;
        return { list, hasNextPage };
    }

    async getLatestUpdates(page) {
        return this.catalog(
            `/list/latest/all/${page}/`,
            `a[href$='/list/latest/all/${page + 1}/']`
        );
    }

    async search(query, page) {
        return this.catalog(
            `/r/l_search/?name=${encodeURIComponent(query.trim())}&page=${page}`,
            `a[href*='/r/l_search/?'][href$='&page=${page + 1}']`
        );
    }

    async getDetail(url) {
        const doc = await this.load(url);
        const name = doc.selectFirst("h1").text;
        if (!name) throw new Error("Mangago: manga title unavailable");

        let author = "";
        let artist = "";
        let status = 5;
        for (const cell of doc.select("table.left td:has(> label)")) {
            switch (cell.selectFirst("label").text.trim()) {
            case "Author:":
                author = cell.select("a[href*='/l_search/']").map(a => a.text).join(", ");
                break;
            case "Artist:":
                artist = cell.select("a[href*='/l_search/']").map(a => a.text).join(", ");
                break;
            case "Status:":
                if (/completed/i.test(cell.text)) status = 1;
                if (/ongoing/i.test(cell.text)) status = 0;
                break;
            }
        }

        const chapters = doc.select("#chapter_table tr:has(a.chico)").map(row => {
            const link = row.selectFirst("a.chico");
            return {
                name: link.text,
                url: this.absoluteURL(link.getHref),
                dateUpload: row.selectFirst("td:last-child").text
            };
        });
        return {
            name,
            link: this.absoluteURL(url),
            imageUrl: doc.selectFirst("meta[property='og:image']").attr("content"),
            description: doc.selectFirst("meta[property='og:description']").attr("content"),
            genre: doc.select("table.left a[href*='/genre/']").map(a => a.text),
            author,
            artist,
            status,
            chapters
        };
    }

    collectImages(doc, images) {
        for (const img of doc.select("#pic_container img[id^='page'], img[data-yume-canvas-parent]")) {
            const page = Number((img.attr("data-yume-canvas-parent") || img.attr("id")).slice(4));
            const url = this.absoluteURL(img.getSrc);
            if (page > 0 && (url.startsWith("https://") || url.startsWith("data:image/jpeg;base64,"))) {
                images.set(page, url);
            }
        }
    }

    async getPageList(url) {
        const renderOptions = {
            contentSelector: "#pic_container, .dropdown-menu.page",
            canvasSelector: "#pic_container span[id^='page'] > canvas"
        };
        const first = await this.load(url, renderOptions);
        const images = new Map();
        this.collectImages(first, images);
        const links = new Map();
        let total = 0;
        for (const link of first.select(".dropdown-menu.page a[href]")) {
            const match = link.text.match(/^page (\d+) of (\d+)$/i);
            if (!match) continue;
            total = Number(match[2]);
            links.set(Number(match[1]), link.getHref);
        }
        if (total === 0 && images.size === 1 && images.has(1)) total = 1;
        const pages = Array.from({ length: total }, (_, index) => index + 1);
        while (true) {
            const missing = pages.filter(page => !images.has(page));
            if (missing.length === 0) break;
            // Each reader page can also carry a preloaded image for the following page.
            const batch = missing.slice(0, 8).filter((_, index) => index % 2 === 0);
            await Promise.all(batch.map(async page => {
                const link = links.get(page);
                if (link) this.collectImages(await this.load(link, renderOptions), images);
                if (!images.has(page)) throw new Error(`Mangago: page ${page} unavailable`);
            }));
        }
        if (!pages.length || new Set(pages.map(page => images.get(page))).size !== total) {
            throw new Error("Mangago: incomplete chapter");
        }
        return pages.map(page => ({ url: images.get(page), headers: this.getHeaders() }));
    }
}
