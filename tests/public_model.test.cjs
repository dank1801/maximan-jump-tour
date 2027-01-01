const test = require("node:test");
const assert = require("node:assert/strict");
const { calculate, archive } = require("../js/public-model.js");

test("public rankings include team individual points and leave tied tour bonuses unresolved", () => {
    const records = [
        { id: "a", kind: "athletes", data: { name: "Anna" } },
        { id: "b", kind: "athletes", data: { name: "Bea" } },
        { id: "team", kind: "teams", data: { name: "Team" } },
        { id: "tour", kind: "tours", data: { name: "Serie" } },
        { id: "e", kind: "events", data: { format: "Team", tour: "tour" } }
    ];
    const rules = [
        { scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
        { scope: "tour", target_id: "tour", data: { individualMode: "rank", bonusTable: [40, 20], teamSeries: true } }
    ];
    const season_jumps = ["a", "b"].map((id, index) => ({ id: `j${index}`, revision: 1, event_id: "e",
        athlete_id: id, team_id: "team", round_number: 1, data: { mode: "manual", points: 100 } }));
    const result = calculate({ event: { id: "e" }, records, rules, season_jumps });
    assert.deepEqual(result.rankings.individual.map(({ name, points }) => [name, points]), [["Anna", 100], ["Bea", 100]]);
    assert.deepEqual(result.rankings.team.map(({ name, points }) => [name, points]), [["Team", 400]]);
    assert.equal(result.rankings.tours[0].individual.length, 2);
    assert.match(result.warnings.join(" "), /Hochrechnung/);
    assert.match(result.warnings.join(" "), /Gleichstand/);
});

test("archive freezes rankings and every event result independently of later scoring changes", () => {
    const snapshot = {
        event: null,
        records: [{ id: "a", kind: "athletes", data: { name: "Anna" } },
            { id: "e", kind: "events", data: { format: "Einzel", name: "Finale" } }],
        rules: [{ scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { scope: "event", target_id: "e", data: { final: true } }],
        season_jumps: [{ id: "j", revision: 1, event_id: "e", athlete_id: "a", team_id: null,
            round_number: 1, data: { mode: "manual", points: 120 } }]
    };
    const report = archive(snapshot);
    snapshot.rules[0].data.worldCup[0] = 1;
    snapshot.season_jumps[0].data.points = 5;
    const result = calculate({ ...snapshot, event: { id: "e" }, archive_report: report });
    assert.equal(result.rankings.individual[0].points, 100);
    assert.equal(result.competition.results[0].points, 120);
});

test("archive standings stay separate when a season has no live rules", () => {
    const records = [{ id: "h", kind: "standings", data: { classification: "Weltcup 2025/26",
        participant: "Kino", rank: "1", points: "1322", note: "Archiv" } }];
    const result = calculate({ event: null, records, rules: [], season_jumps: [] });
    assert.equal(result.rankings, null);
    assert.deepEqual(result.historical, [{ classification: "Weltcup 2025/26", participant: "Kino",
        rank: 1, points: 1322, note: "Archiv" }]);
});
