const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const scoring = require("../js/scoring.js");
const model = require("../js/public-model.js");

test("public page renders live results and standings and refreshes without login", async () => {
    class Element {
        constructor() { this.value = ""; this.textContent = ""; this.children = []; this.handlers = {}; }
        replaceChildren(...children) { this.children = children; }
        appendChild(child) { this.children.push(child); }
        append(...children) { this.children.push(...children); }
        addEventListener(type, handler) { this.handlers[type] = handler; }
    }
    const html = readFileSync("live.html", "utf8");
    const elements = new Map([...html.matchAll(/id="([^"]+)"/g)].map((match) => [match[1], new Element()]));
    const snapshot = {
        event: { id: "e", name: "Wettkampf", format: "Einzel", rules: {} },
        nominations: [], jumps: [{ id: "j", revision: 1, round: 1, athlete: { id: "a", name: "Anna" },
            team: null, input: { mode: "manual", points: 120 } }],
        records: [{ id: "a", kind: "athletes", data: { name: "Anna" } },
            { id: "e", kind: "events", data: { name: "Wettkampf", format: "Einzel" } }],
        rules: [{ scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } }],
        season_jumps: [{ id: "j", revision: 1, event_id: "e", athlete_id: "a", team_id: null,
            round_number: 1, data: { mode: "manual", points: 120 } }]
    };
    const calls = [];
    const fetch = async (url, options) => {
        calls.push({ url, options });
        const data = url.includes("msc_seasons?") ? [{ id: "2026/27", name: "Saison 2026/27" }] :
            url.includes("tour_records?") ? [{ id: "e", data: { name: "Wettkampf" } }] : snapshot;
        return { ok: true, json: async () => data };
    };
    let tick;
    const context = { window: { MSC_SUPABASE: { url: "https://example.test", key: "public" },
        MSCScoring: scoring, MSCPublicModel: model },
    document: { getElementById: (id) => elements.get(id), createElement: () => new Element() },
    location: { search: "" }, URLSearchParams, fetch, setInterval: (fn) => { tick = fn; }, console };
    vm.runInNewContext(readFileSync("js/public-live.js", "utf8"), context);
    for (let i = 0; i < 4; i++) await new Promise(setImmediate);
    assert.equal(elements.get("event-name").textContent, "Wettkampf");
    assert.equal(elements.get("results").children[0].children[1].textContent, "Anna");
    assert.equal(elements.get("individual-ranking").children[0].children[2].textContent, "100");
    assert.equal(calls[0].options.headers.apikey, "public");
    await tick();
    assert.equal(calls.filter((call) => call.url.includes("msc_public_season_snapshot")).length, 2);
});
