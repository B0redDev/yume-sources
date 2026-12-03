// SPDX-License-Identifier: Apache-2.0
// Adapted for Yume from Mangayomi's MangaBox extension (https://github.com/tympanicblock61/mangayomi-extensions).
class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }

    get supportsLatest() {
        return true;
    }

    getHeaders() {
        return { Referer: this.source.baseUrl + "/" };
    }

    getPopular(page) {
        return this.browse(`/search?sort=views&page=${page}`, page);
    }

    getLatestUpdates(page) {
        // The homepage previews the latest titles; the full listing starts at page one.
        return page === 1 ? this.browse("/", 1) : this.browse(`/manga-list/latest-manga?page=${page - 1}`, page - 1);
    }

    search(query, page, filters = []) {
        const term = query.trim();
        if (term) return this.browse(`/search?q=${encodeURIComponent(term)}&page=${page}`, page);

        const options = [];
        const params = { SortFilter: "sort", StatusFilter: "status", GenreListFilter: "genres" };
        for (const filter of filters) {
            const param = params[filter.type];
            const value = filter.values?.[filter.state]?.value;
            if (param && value && value !== "all") options.push(`${param}=${encodeURIComponent(value)}`);
        }
        if (!options.length || (options.length === 1 && options[0] === "sort=latest")) {
            return this.getLatestUpdates(page);
        }
        return this.browse(`/search?${options.join("&")}&page=${page}`, page);
    }

    getFilterList() {
        const select = (type, name, options) => ({
            type_name: "Select", type, name, state: 0,
            values: options.map(([name, value]) => ({ name, value }))
        });
        const genres = "All,Action,Adult,Adventure,Comedy,Cooking,Doujinshi,Drama,Ecchi,Fantasy,Gender bender,Harem,Historical,Horror,Isekai,Josei,Manhua,Manhwa,Martial arts,Mature,Mecha,Medical,Mystery,One shot,Psychological,Reincarnation,Romance,School life,Sci fi,Seinen,Shoujo,Shounen,Slice of life,Smut,Sports,Supernatural,Survival,System,Thriller,Tragedy,Webtoons,Yaoi,Yuri";
        return [
            select("SortFilter", "Order by", [["Latest", "latest"], ["Newest", "newest"], ["Top read", "views"]]),
            select("StatusFilter", "Status", [["All", "all"], ["Completed", "completed"], ["Ongoing", "ongoing"]]),
            select("GenreListFilter", "Category", genres.split(",").map(name => [name, name.toLowerCase().replaceAll(" ", "-")]))
        ];
    }

    async browse(path, page) {
        const document = new Document(await this.load(this.absoluteURL(path)));
        const homepage = path === "/";
        const catalog = homepage ? document.selectFirst('section[data-home-section="latest"]') : document;
        const list = [];
        for (const card of catalog.select("div.grid > div.group")) {
            const title = card.selectFirst("h3 a[href]");
            const name = title.text.trim();
            const link = this.absoluteURL(title.getHref);
            if (name && link) {
                list.push({ name, link, imageUrl: this.absoluteURL(card.selectFirst("img").getSrc) });
            }
        }
        const hasNextPage = homepage
            ? catalog.select('a[href="/manga-list/latest-manga"]').length > 0
            : document.select('nav[aria-label="Pagination"] a[href]').some(anchor =>
                anchor.attr("href").match(/[?&]page=(\d+)(?:&|$)/)?.[1] === String(page + 1)
            );
        return { list, hasNextPage };
    }

    async getDetail(url) {
        const link = this.absoluteURL(url);
        const document = new Document(await this.load(link));
        const info = document.selectFirst("div.relative.overflow-hidden:has(h1)");
        const name = info.selectFirst("h1").text.trim();
        if (!name) throw new Error("Manganato: title details not found");

        const author = info.select("aside span:containsOwn(Author) + span").map(span => span.text.trim()).join(", ");
        const genre = info.select("a[href^='/genre/']").map(anchor => anchor.text.trim()).filter(Boolean);
        const status = info.selectFirst("aside span:containsOwn(Status) + span").text.trim().toLowerCase();
        const alternative = info.selectFirst("h1 + p").text.trim();
        const summary = document.selectFirst(".prose-summary").text.trim().replace(/^summary\s*:?\s*/i, "");
        return {
            name,
            link,
            imageUrl: this.absoluteURL(info.selectFirst("img").getSrc),
            author,
            genre,
            status: ({ ongoing: 0, completed: 1 })[status] ?? 5,
            description: [summary, alternative && `Alternative title: ${alternative}`].filter(Boolean).join("\n\n"),
            chapters: await this.chapters(link)
        };
    }

    async chapters(link) {
        const series = link.match(/^(https?:\/\/[^/]+)(\/manga\/([^/?#]+))\/?(?:[?#]|$)/i);
        if (!series) throw new Error("Manganato: invalid series URL");
        const [, origin, path, slug] = series;
        const payload = JSON.parse(await this.load(`${origin}/api/manga/${slug}/chapters?limit=-1`, {
            Accept: "application/json", Referer: link
        }));
        if (!payload.success || !Array.isArray(payload.data?.chapters)) {
            throw new Error("Manganato: chapter list unavailable");
        }
        return payload.data.chapters.filter(chapter => chapter.chapter_name && chapter.chapter_slug).map(chapter => {
            const timestamp = Date.parse(chapter.updated_at?.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/, "$1T$2Z"));
            return {
                name: chapter.chapter_name,
                url: origin + path + "/" + encodeURIComponent(chapter.chapter_slug),
                dateUpload: Number.isFinite(timestamp) ? String(timestamp) : undefined
            };
        });
    }

    async getPageList(url) {
        const chapter = this.absoluteURL(url);
        const document = new Document(await this.load(chapter));
        const headers = { Referer: chapter };
        const pages = document.select("div[data-page] > img, .container-chapter-reader > img, .panel-read-story > img")
            .map(image => this.absoluteURL(image.getSrc, chapter))
            .filter(Boolean)
            .map(url => ({ url, headers }));
        if (!pages.length) throw new Error("Manganato: no chapter images found");
        return pages;
    }

    async load(url, headers = this.getHeaders()) {
        const response = await this.client.get(url, headers);
        if (response.statusCode < 200 || response.statusCode >= 300) {
            throw new Error(`Manganato: HTTP ${response.statusCode}`);
        }
        return response.body;
    }

    absoluteURL(value, base = this.source.baseUrl) {
        const url = value.trim();
        if (/^https?:\/\//i.test(url)) return url;
        if (url.startsWith("//")) return "https:" + url;
        if (url.startsWith("/")) return base.match(/^https?:\/\/[^/]+/i)[0] + url;
        return "";
    }
}
