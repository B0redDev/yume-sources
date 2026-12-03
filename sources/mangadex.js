class DefaultExtension extends MProvider {
    constructor() {
        super();
        this.client = new Client();
    }
    getHeaders(url) {
        return {
            "user-agent": this.getPreference("custom_user_agent")
        };
    }
    async getPopular(page) {
        const offset = 20 * (page - 1);
        const url = `${this.source.apiUrl}/manga?limit=20&offset=${offset}&hasAvailableChapters=true&availableTranslatedLanguage[]=${this.source.lang}&includes[]=cover_art&contentRating[]=safe&contentRating[]=suggestive${this.preferenceOriginalLanguages()}&order[followedCount]=desc`;
        const response = await this.client.get(url, this.getHeaders());
        return this.mangaRes(response.body);
    }
    async getLatestUpdates(page) {
        const offset = 20 * (page - 1);
        const url = `${this.source.apiUrl}/chapter?limit=20&offset=${offset}&translatedLanguage[]=${this.source.lang}&includeFutureUpdates=0&order[publishAt]=desc&includeFuturePublishAt=0&includeEmptyPages=0&includeExternalUrl=0`;
        const response = await this.client.get(url, this.getHeaders());
        const mangaIds = Array.from(
            new Set(
                (JSON.parse(response.body).data || [])
                    .flatMap(item => item.relationships || [])
                    .filter(rel => rel.type === "manga")
                    .map(rel => rel.id)
            )
        );
        if (mangaIds.length === 0) {
            return { list: [], hasNextPage: false };
        }
        const mangaIdss = mangaIds.map(id => `&ids[]=${id}`).join("");
        const newUrl = `${this.source.apiUrl}/manga?includes[]=cover_art&limit=${mangaIds.length}&contentRating[]=safe&contentRating[]=suggestive${this.preferenceOriginalLanguages()}${mangaIdss}`;
        const newResponse = await this.client.get(newUrl, this.getHeaders());
        return this.mangaRes(newResponse.body);
    }
    async search(query, page, filters) {
        const offset = 20 * (page - 1);
        const q = encodeURIComponent(String(query || "").trim());
        let url = `${this.source.apiUrl}/manga?includes[]=cover_art&offset=${offset}&limit=20&title=${q}`;

        (filters || []).forEach(filter => {
            if (filter.type === "HasAvailableChaptersFilter") {
                if (filter.state) {
                    url += `${this.ll(url)}hasAvailableChapters=true`;
                    url += `${this.ll(url)}availableTranslatedLanguage[]=${this.source.lang}`;
                }
            } else if (filter.type === "OriginalLanguageList" || filter.type === "ContentRatingList" || filter.type === "DemographicList" || filter.type === "StatusList") {
                (filter.state || []).filter(e => e.state).forEach(val => {
                    url += `${this.ll(url)}${val.value}`;
                });
            } else if (filter.type === "SortFilter") {
                const value = filter.state.ascending ? "asc" : "desc";
                url += `${this.ll(url)}order[${filter.values[filter.state.index].value}]=${value}`;
            } else if (filter.type === "TagsFilter") {
                (filter.state || []).forEach(tag => {
                    url += `${this.ll(url)}${tag.values[tag.state].value}`;
                });
            } else if (filter.type === "FormatFilter" || filter.type === "GenreFilter" || filter.type === "ThemeFilter") {
                (filter.state || []).filter(e => e.state === 1).forEach(val => {
                    url += `${this.ll(url)}includedTags[]=${val.value}`;
                });
                (filter.state || []).filter(e => e.state === 2).forEach(val => {
                    url += `${this.ll(url)}excludedTags[]=${val.value}`;
                });
            }
        });

        const response = await this.client.get(url, this.getHeaders());
        return this.mangaRes(response.body);
    }
    async getDetail(url) {
        const detailUrl = `${this.source.apiUrl}${url}?includes[]=cover_art&includes[]=author&includes[]=artist`;
        const response = await this.client.get(detailUrl, this.getHeaders());
        const data = JSON.parse(response.body).data;
        const manga = {};
        const coverRel = (data.relationships || []).find(rel => rel.type === "cover_art");
        if (coverRel && coverRel.attributes && coverRel.attributes.fileName) {
            manga.imageUrl = `https://uploads.mangadex.org/covers/${data.id}/${coverRel.attributes.fileName}`;
        }
        const authors = (data.relationships || [])
            .filter(rel => rel.type === "author")
            .map(rel => rel.attributes.name);
        manga.author = authors.join(", ");
        manga.description = (data.attributes.description && (data.attributes.description[this.source.lang] || data.attributes.description.en)) || "";
        manga.genre = (data.attributes.tags || []).map(tag => tag.attributes.name.en);
        if (data.attributes.contentRating && data.attributes.contentRating !== "safe") {
            manga.genre.push(data.attributes.contentRating);
        }
        if (data.attributes.publicationDemographic && data.attributes.publicationDemographic !== "null") {
            manga.genre.push(data.attributes.publicationDemographic);
        }
        manga.status = ({ "ongoing": 0, "completed": 1, "hiatus": 2, "cancelled": 3 }[data.attributes.status]) ?? 5;
        const mangaId = url.split("/").pop();
        manga.chapters = await this.fetchPaginatedChapters(mangaId, this.source.lang);
        return manga;
    }
    async fetchPaginatedChapters(mangaId, lang) {
        const chapters = [];
        let offset = 0;
        let hasMoreResults = true;

        while (hasMoreResults) {
            const url = `${this.source.apiUrl}/manga/${mangaId}/feed?limit=500&offset=${offset}&includes[]=user&includes[]=scanlation_group&order[volume]=desc&order[chapter]=desc&translatedLanguage[]=${lang}&includeFuturePublishAt=0&includeEmptyPages=0&includeExternalUrl=0&contentRating[]=safe&contentRating[]=suggestive`;
            const res = await this.client.get(url, this.getHeaders());
            const paginatedData = JSON.parse(res.body);
            const limit = paginatedData?.limit ?? 0;
            const total = paginatedData?.total ?? 0;
            chapters.push(...this.extractChapters(paginatedData));
            offset += limit;
            hasMoreResults = limit > 0 && offset < total;
        }
        return chapters;
    }
    extractChapters(paginatedData) {
        const chaptersList = [];
        const dataList = paginatedData.data ?? [];
        for (const res of dataList) {
            let scan = "";
            const groups = (res?.relationships ?? []).filter(
                rel => rel.id !== "00e03853-1b96-4f41-9542-c71b8692033b"
            );
            for (const group of groups) {
                const groupData = group?.attributes ?? {};
                if (groupData?.name) scan += groupData.name;
                if (scan === "" && groupData?.username) scan += `Uploaded by ${groupData.username}`;
            }
            if (scan === "") scan = "No Group";
            const attributes = res?.attributes ?? {};
            const volume = attributes?.volume;
            const chapter = attributes?.chapter;
            let title = attributes?.title ?? "";
            if (volume === null && chapter === null && title === "") title = "Oneshot";
            const chapName = `${volume ? `Vol.${volume} ` : ""}${chapter ? `Ch.${chapter} ` : ""}${title}`.trim();
            chaptersList.push({
                name: chapName,
                url: res?.id ?? "",
                scanlator: scan,
                dateUpload: new Date(attributes?.publishAt).valueOf().toString()
            });
        }
        return chaptersList;
    }
    async getPageList(url) {
        const pageUrl = `${this.source.apiUrl}/at-home/server/${url}`;
        const response = await this.client.get(pageUrl, this.getHeaders());
        const bodyJson = JSON.parse(response.body);
        const host = bodyJson.baseUrl;
        const chapter = bodyJson.chapter;
        if (!host || !chapter) return [];
        const hash = chapter.hash;
        const useFull = Array.isArray(chapter.data) && chapter.data.length > 0;
        const files = useFull ? chapter.data : (chapter.dataSaver || []);
        const folder = useFull ? "data" : "data-saver";
        return files.map(file => `${host}/${folder}/${hash}/${file}`);
    }
    getFilterList() {
        return [
            {
                type_name: "CheckBox",
                type: "HasAvailableChaptersFilter",
                name: "Has available chapters",
                state: true,
                value: ""
            }
        ];
    }
    mangaRes(res) {
        const parsed = JSON.parse(res);
        const data = parsed.data || [];
        const total = parsed.total ?? 0;
        const offset = parsed.offset ?? 0;
        const limit = parsed.limit ?? data.length;
        return {
            list: data.map(e => ({
                name: this.findTitle(e, this.source.lang),
                imageUrl: this.getCover(e),
                link: `/manga/${e.id}`
            })),
            hasNextPage: offset + limit < total
        };
    }
    findTitle(data, lang) {
        const titles = data.attributes.title || {};
        const altTitles = data.attributes.altTitles || [];
        if (titles[lang]) return titles[lang];
        if (titles.en) return titles.en;
        const altInLang = altTitles.find(t => t[lang]);
        if (altInLang) return altInLang[lang];
        const altInEn = altTitles.find(t => t.en);
        if (altInEn) return altInEn.en;
        const firstKey = Object.keys(titles)[0];
        return firstKey ? titles[firstKey] : "";
    }
    getCover(data) {
        const coverArt = (data.relationships || []).find(r => r.type === "cover_art");
        return coverArt && coverArt.attributes?.fileName
            ? `https://uploads.mangadex.org/covers/${data.id}/${coverArt.attributes.fileName}`
            : "";
    }
    preferenceOriginalLanguages() {
        const originalLanguages = this.getPreference("original_languages", []);
        return Array.isArray(originalLanguages) && originalLanguages.length ? `&${originalLanguages.join("&")}` : "";
    }
    getPreference(key, defaultValue) {
        const preferences = new SharedPreferences();
        return preferences.get(key, defaultValue);
    }
    ll(url) {
        return url.includes("?") ? "&" : "?";
    }
    getSourcePreferences() {
        return [
            {
                "key": "cover_quality",
                "listPreference": {
                    "title": "Cover quality",
                    "summary": "Select the quality of the covers to load",
                    "valueIndex": 0,
                    "entries": ["Original", "Medium", "Low"],
                    "entryValues": ["", ".512.jpg", ".256.jpg"]
                }
            },
            {
                "key": "original_languages",
                "multiSelectListPreference": {
                    "title": "Filter original languages",
                    "summary": "",
                    "entries": ["Japanese", "Chinese", "Korean"],
                    "entryValues": [
                        "originalLanguage[]=ja",
                        "originalLanguage[]=zh&originalLanguage[]=zh-hk",
                        "originalLanguage[]=ko"
                    ],
                    "values": []
                }
            },
            {
                "key": "custom_user_agent",
                "editTextPreference": {
                    "title": "Set custom User-Agent",
                    "summary": "",
                    "value": "Dalvik/2.1.0 (Linux; U; Android 14; 22081212UG Build/UKQ1.230917.001)",
                    "dialogTitle": "Set custom User-Agent",
                    "dialogMessage": ""
                }
            }
        ];
    }
}
