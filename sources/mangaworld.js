class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    getHeaders(url) {
        return {
            "Referer": this.source.baseUrl + "/"
        };
    }

    parseStatus(statusText) {
        const s = String(statusText || "").trim().toLowerCase();
        if (s.includes("corso")) return 0;
        if (s.includes("finito") || s.includes("complet")) return 1;
        if (s.includes("pausa")) return 2;
        if (s.includes("dropp") || s.includes("cancell")) return 3;
        return 5;
    }

    async parseArchive(url, page) {
        const res = await this.client.get(url, this.getHeaders());
        const doc = new Document(res.body);
        const cards = doc.select("article.archive-card");
        const list = [];

        for (const card of cards) {
            const titleEl = card.selectFirst("h3.card-title a");
            const coverLink = card.selectFirst("a.card-cover");
            const imgEl = card.selectFirst("a.card-cover img");
            const name = (titleEl.text || coverLink.attr("title") || "").trim();
            const link = coverLink.getHref || titleEl.getHref;
            const imageUrl = imgEl.getSrc;
            const author = card.selectFirst("dl.fact-list dd a").text.trim();
            const status = this.parseStatus(card.selectFirst("a.status").text);
            if (name && link) {
                list.push({ name, imageUrl, link, author, status });
            }
        }

        const nextPage = (parseInt(page, 10) || 1) + 1;
        const hasNextPage = doc.select(`a.pg[href*='page=${nextPage}']`).length > 0;
        return { list, hasNextPage };
    }

    async getPopular(page) {
        const p = parseInt(page, 10) || 1;
        return await this.parseArchive(`${this.source.baseUrl}/archive?sort=most_read&page=${p}`, p);
    }

    async getLatestUpdates(page) {
        const p = parseInt(page, 10) || 1;
        return await this.parseArchive(`${this.source.baseUrl}/archive?sort=newest&page=${p}`, p);
    }

    async search(query, page, filters) {
        const p = parseInt(page, 10) || 1;
        const q = encodeURIComponent(String(query || "").trim());
        return await this.parseArchive(`${this.source.baseUrl}/archive?keyword=${q}&page=${p}`, p);
    }

    async getDetail(url) {
        const target = String(url || "").startsWith("http")
            ? url
            : `${this.source.baseUrl}${url}`;
        const res = await this.client.get(target, this.getHeaders());
        const doc = new Document(res.body);

        const name = doc.selectFirst("h1.manga-title").text.trim();
        const imageUrl = doc.selectFirst("meta[property='og:image']").attr("content")
            || doc.selectFirst(".manga-cover img, .thumb img").getSrc;
        const description = doc.selectFirst("p.manga-plot").text.trim();

        let author = "";
        let artist = "";
        let status = 5;

        for (const row of doc.select("dl.manga-facts > div")) {
            const dt = row.selectFirst("dt").text.toLowerCase();
            const dd = row.selectFirst("dd").text.trim();
            if (dt.includes("autore")) author = dd;
            else if (dt.includes("artista")) artist = dd;
            else if (dt.includes("stato")) status = this.parseStatus(dd);
        }

        const genre = doc.select("a[href*='archive?genre=']").map(a => a.text.trim()).filter(Boolean);

        const chapters = [];
        const seen = new Set();
        for (const a of doc.select("li.ch-row a.ch")) {
            const chUrl = a.getHref;
            if (!chUrl || seen.has(chUrl)) continue;
            seen.add(chUrl);
            const chName = (a.selectFirst("span.ch-name").text || a.text || "").trim();
            const dateText = a.selectFirst("span.ch-date").text.trim();
            let dateUpload = "";
            if (dateText) {
                const parsed = parseDates([dateText], "dd MMMM yyyy", "it_IT");
                if (parsed && parsed.length > 0) dateUpload = String(parsed[0]);
            }
            chapters.push({
                name: chName || "Capitolo",
                url: chUrl,
                dateUpload
            });
        }

        return {
            name,
            link: target,
            imageUrl,
            author,
            artist,
            description,
            genre,
            status,
            chapters
        };
    }

    async getPageList(url) {
        const baseTarget = String(url || "").startsWith("http")
            ? url
            : `${this.source.baseUrl}${url}`;
        const listUrl = baseTarget.includes("style=list")
            ? baseTarget
            : `${baseTarget}${baseTarget.includes("?") ? "&" : "?"}style=list`;

        const res = await this.client.get(listUrl, this.getHeaders());
        const doc = new Document(res.body);
        const pages = [];

        for (const img of doc.select("img.reader-page")) {
            const src = img.getSrc;
            if (src) {
                pages.push({
                    url: src,
                    headers: { "Referer": this.source.baseUrl + "/" }
                });
            }
        }
        return pages;
    }
}
