class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
        this.origin = "https://fanfox.net";
        this.readerOrigin = "https://m.fanfox.net";
    }

    get supportsLatest() {
        return true;
    }

    getHeaders(referer = this.origin + "/") {
        return { Referer: referer, "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" };
    }

    getFilterList() {
        return [];
    }

    async getPopular(page) {
        return this.browse("/directory/" + (page > 1 ? page + ".html" : ""));
    }

    async getLatestUpdates(page) {
        return this.browse("/releases/" + (page > 1 ? page + ".html" : ""));
    }

    async search(query, page) {
        return this.browse("/search?title=" + encodeURIComponent(query) + "&page=" + page);
    }

    async browse(path) {
        const document = await this.loadHTML(this.origin + path);
        const list = [];
        for (const card of document.select(".manga-list-1-list > li, .manga-list-4-list > li")) {
            const link = card.selectFirst("a[title][href^='/manga/']");
            const name = link.attr("title").trim();
            const href = link.attr("href");
            if (name && href) {
                list.push({
                    name,
                    link: this.origin + href,
                    imageUrl: this.imageURL(card.selectFirst("img"))
                });
            }
        }
        const hasNextPage = document.select(".pager-list-left a").some(link =>
            link.text.trim() === ">" && link.attr("href").startsWith("/")
        );
        return { list, hasNextPage };
    }

    async getDetail(url) {
        const link = this.origin + this.seriesPath(url);
        const document = await this.loadHTML(link);
        const name = document.selectFirst(".detail-info-right-title-font").text.trim();
        if (!name) throw new Error("FanFox did not return a manga detail page");

        const statuses = { ongoing: 0, completed: 1 };
        const status = document.selectFirst(".detail-info-right-title-tip").text.trim().toLowerCase();
        const chapters = document.select("#chapterlist .detail-main-list a[href]").map(anchor => ({
            name: anchor.selectFirst(".title3").text.trim() || anchor.attr("title"),
            url: this.origin + anchor.attr("href"),
            dateUpload: anchor.selectFirst(".title2").text.trim()
        }));

        return {
            name,
            link,
            imageUrl: this.imageURL(document.selectFirst(".detail-info-cover-img")),
            author: document.select(".detail-info-right-say a").map(anchor => anchor.text.trim()).join(", "),
            description: document.selectFirst(".fullcontent").text.trim() ||
                document.selectFirst(".detail-info-right-content").text.trim(),
            genre: document.select(".detail-info-right-tag-list a").map(anchor => anchor.text.trim()),
            status: statuses[status] ?? 5,
            chapters
        };
    }

    async getPageList(url) {
        const path = this.seriesPath(url).replace(/\/\d+\.html$/, "/1.html");
        const firstURL = this.readerOrigin + path;
        const firstDocument = await this.loadHTML(firstURL);
        const firstPage = this.readerPage(firstDocument, firstURL);
        const chapterPath = path.slice(0, path.lastIndexOf("/") + 1);
        const pageURLs = [];
        for (const option of firstDocument.select("select.mangaread-page option")) {
            const candidate = option.attr("value");
            const index = Number(option.text.trim());
            const expected = this.readerOrigin + chapterPath + index + ".html";
            if (index > 1 && this.absoluteURL(candidate, this.readerOrigin) === expected) {
                pageURLs.push(expected);
            }
        }

        const pages = [firstPage];
        for (let offset = 0; offset < pageURLs.length; offset += 4) {
            const batch = await Promise.all(pageURLs.slice(offset, offset + 4).map(async pageURL =>
                this.readerPage(await this.loadHTML(pageURL), pageURL)
            ));
            pages.push(...batch);
        }
        return pages;
    }

    readerPage(document, url) {
        const image = this.imageURL(document.selectFirst("#viewer img"), this.readerOrigin);
        if (!image) throw new Error("FanFox did not return an image for " + url);
        return { url: image, headers: this.getHeaders(url) };
    }

    async loadHTML(url) {
        const response = await this.client.get(url, this.getHeaders());
        if (response.statusCode < 200 || response.statusCode >= 300) {
            throw new Error("FanFox returned HTTP " + response.statusCode);
        }
        return new Document(response.body);
    }

    seriesPath(url) {
        const path = url.replace(/^https:\/\/(?:m\.)?fanfox\.net(?=\/)/, "");
        if (!path.startsWith("/manga/")) throw new Error("Invalid FanFox manga URL");
        return path;
    }

    imageURL(element, origin = this.origin) {
        return this.absoluteURL(element.getSrc, origin).replace(/^http:/, "https:");
    }

    absoluteURL(url, origin) {
        if (url.startsWith("//")) return "https:" + url;
        if (url.startsWith("/")) return origin + url;
        return url;
    }
}
