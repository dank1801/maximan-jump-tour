const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

test("public API returns computed competition, standings and provisional bonuses", async () => {
    const eventId = "11111111-1111-4111-8111-111111111111";
    const snapshot = {
        event: { id: eventId, name: "Einzel", format: "Einzel", rules: {} }, updated_at: "2026-01-01T00:00:00Z",
        records: [
            { id: "a", kind: "athletes", data: { name: "Anna" } },
            { id: "t", kind: "tours", data: { name: "Tour" } },
            { id: eventId, kind: "events", data: { format: "Einzel", tour: "t" } }
        ],
        rules: [
            { scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { scope: "tour", target_id: "t", data: { individualMode: "rank", bonusTable: [40] } }
        ],
        season_jumps: [{ id: "j", revision: 1, event_id: eventId, athlete_id: "a", team_id: null,
            round_number: 1, data: { mode: "manual", points: 120 } }]
    };
    let handler;
    let activeSnapshot = snapshot;
    const context = { console, URL, URLSearchParams, Request, Response,
        Deno: { env: { get: (name) => name === "SUPABASE_URL" ? "https://example.test" : "public-key" },
            serve: (fn) => { handler = fn; } },
        fetch: async (url) => {
            assert.match(url, /rpc\/msc_public_season_snapshot/);
            return Response.json(activeSnapshot);
        } };
    vm.createContext(context);
    vm.runInContext(readFileSync("js/scoring.js", "utf8"), context);
    vm.runInContext(readFileSync("js/public-model.js", "utf8"), context);
    const source = readFileSync("supabase/functions/live-standings/index.ts", "utf8").replace(/^import .*;$/gm, "");
    vm.runInContext(source, context);
    const response = await handler(new Request(`https://example.test/live-standings?season=2026%2F27&event=${eventId}`));
    const json = await response.json();
    assert.equal(response.status, 200);
    assert.equal(json.competition.results[0].points, 120);
    assert.equal(json.rankings.individual[0].points, 140);
    assert.equal(json.rankings.individual[0].name, "Anna");
    const report = context.MSCPublicModel.archive(snapshot);
    activeSnapshot = { ...snapshot, archived_at: "2028-01-01T00:00:00Z", archive_report: report,
        season_jumps: [] };
    const archived = await (await handler(new Request(`https://example.test/live-standings?season=2026%2F27&event=${eventId}`))).json();
    assert.equal(archived.archived_at, "2028-01-01T00:00:00Z");
    assert.equal(archived.competition.results[0].points, 120);
    assert.equal((await handler(new Request("https://example.test/live-standings"))).status, 400);
    assert.equal((await handler(new Request("https://example.test/live-standings?season=2026%2F27", { method: "POST" }))).status, 405);
});
