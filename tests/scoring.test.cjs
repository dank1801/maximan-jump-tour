const test = require("node:test");
const assert = require("node:assert/strict");
const { jumpPoints, rank, eventResults, pointsForRank, nominationsForEvent, calculateStandings } = require("../js/scoring.js");

test("manual and component input produce a jump score", () => {
    assert.equal(jumpPoints({ mode: "manual", points: "123.4" }), 123.4);
    assert.equal(jumpPoints({
        mode: "components", distance: 100, marks: [18, 19, 17.5, 18.5, 20], wind: -2, gate: 3
    }, { kPoint: 100, base: 60, perMeter: 1.8 }), 116.5);
});

test("component scores require configured hill values and valid judges", () => {
    const jump = { mode: "components", distance: 100, marks: [18, 18, 18, 18, 18], wind: 0, gate: 0 };
    assert.throws(() => jumpPoints(jump, {}), /K-Punkt/);
    assert.throws(() => jumpPoints({ ...jump, marks: [18, 18, 18, 18, 20.1] }, { kPoint: 100, base: 60, perMeter: 1.8 }), /Haltungsnoten/);
});

test("rank preserves ties and skips the next rank", () => {
    assert.deepEqual(rank([{ points: 20 }, { points: 10 }, { points: 20 }]).map((r) => r.rank), [1, 1, 3]);
    assert.equal(pointsForRank([100, 80], 3), 0);
    assert.throws(() => pointsForRank([100, -1], 2), /negativ/);
});

test("team results add actual participants' jumps and reject duplicate rounds", () => {
    const event = { id: "e", format: "Team" };
    const jumps = [
        { event: "e", athlete: "a", team: "t", round: 1, mode: "manual", points: 100 },
        { event: "e", athlete: "b", team: "t", round: 1, mode: "manual", points: 90 },
        { event: "e", athlete: "c", team: "u", round: 1, mode: "manual", points: 180 }
    ];
    const result = eventResults(event, jumps);
    assert.deepEqual(result.entries.map((entry) => [entry.id, entry.points, entry.rank]), [["t", 190, 1], ["u", 180, 2]]);
    assert.throws(() => eventResults(event, [...jumps, jumps[0]]), /mehrere Sprünge/);
    assert.throws(() => eventResults(event, [...jumps, { ...jumps[0], round: 2, team: "u" }]), /mehrere Teams/);
});

test("team participants receive full individual points and final bonuses wait for completion", () => {
    const tour = { id: "tour", individualMode: "rank", teamMode: "split", bonusTable: [40, 32],
        momentum: { event: "e1", points: 15 } };
    const common = { tour: "tour", pointsTable: [100, 80], multiplier: 1, winnerBonus: 0 };
    const events = [
        { ...common, id: "e1", format: "Einzel", countWorldCup: true, final: true },
        { ...common, id: "e2", format: "Team", countTeam: false, final: false }
    ];
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 110 },
        { event: "e2", athlete: "a", team: "t", round: 1, mode: "manual", points: 120 },
        { event: "e2", athlete: "b", team: "t", round: 1, mode: "manual", points: 110 }
    ];
    const live = calculateStandings({ events, tours: [tour], jumps });
    assert.equal(live.provisional, true);
    assert.deepEqual(live.tourStandings.get("tour").map((s) => [s.id, s.points]), [["a", 200], ["b", 180]]);
    assert.deepEqual(live.individual.map((s) => [s.id, s.points]), [["a", 200], ["b", 180]]);
    events[1].final = true;
    const final = calculateStandings({ events, tours: [tour], jumps });
    assert.equal(final.provisional, false);
    assert.deepEqual(final.individual.map((s) => [s.id, s.points]), [["a", 255], ["b", 212]]);
});

test("every team and super-team participant gets the configured full individual points by team rank", () => {
    for (const [type, size] of [["Team", 4], ["Super-Team", 2]]) {
        const event = { id: "e", tour: "t", block: "Block", format: type, pointsTable: [400, 350, 300, 250, 200, 150, 100],
            multiplier: 1, winnerBonus: 0, countTeam: true, final: true };
        const tour = { id: "t", individualMode: "rank", bonusTable: [] };
        const expected = [100, 70, 50, 40, 30, 25, 20];
        const jumps = expected.flatMap((points, index) => Array.from({ length: size }, (_, athlete) => ({
            event: "e", athlete: `a${index}-${athlete}`, team: `t${index}`, round: 1,
            mode: "manual", points: 200 - index * 10
        })));
        const result = calculateStandings({ events: [event], tours: [tour], jumps });
        expected.forEach((points, index) => {
            for (let athlete = 0; athlete < size; athlete++) {
                const id = `a${index}-${athlete}`;
                assert.equal(result.individual.find((entry) => entry.id === id).points, points);
                assert.equal(result.tourStandings.get("t").find((entry) => entry.id === id).points, points);
                assert.equal(result.blockStandings.get("Block").individual.find((entry) => entry.id === id).points, points);
            }
        });
        const custom = calculateStandings({ events: [{ ...event, teamIndividualTable: [77] }], tours: [tour], jumps,
            season: { teamIndividual: [88] } });
        assert.equal(custom.individual.find((entry) => entry.id === "a0-0").points, 77);
        const independent = calculateStandings({ events: [{ ...event, worldCup: false }], tours: [tour], jumps });
        assert.deepEqual(independent.individual, []);
        assert.equal(independent.tourStandings.get("t").find((entry) => entry.id === "a0-0").points, 100);
    }
});

test("live projection includes current series bonuses without changing the official standings", () => {
    const tour = { id: "tour", individualMode: "rank", teamMode: "none", bonusTable: [40, 20],
        momentum: { event: "e2", points: 15 }, mastery: { rank: 1, points: 20 },
        power: { points: 18, series: true, worldCup: true } };
    const common = { tour: "tour", pointsTable: [100, 80], multiplier: 1, winnerBonus: 0,
        format: "Einzel", countWorldCup: true };
    const events = [{ ...common, id: "e1", final: true }, { ...common, id: "e2", final: false }];
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 130 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 110 },
        { event: "e2", athlete: "b", round: 0, mode: "manual", points: 500 }
    ];
    const official = calculateStandings({ events, tours: [tour], jumps });
    const projected = calculateStandings({ events, tours: [tour], jumps, projectedTourBonuses: true, provisionalEventId: "e2" });
    assert.deepEqual(official.individual.map(({ id, points }) => [id, points]), [["a", 100], ["b", 80]]);
    assert.deepEqual(projected.individual.map(({ id, points }) => [id, points]), [["a", 178], ["b", 100]]);
    assert.deepEqual(projected.tourStandings.get("tour").map(({ id, points }) => [id, points]), [["a", 138], ["b", 80]]);
    assert.match(projected.warnings.join(" "), /Hochrechnung/);
    jumps.push({ event: "e2", athlete: "b", round: 1, mode: "manual", points: 150 });
    jumps.push({ event: "e2", athlete: "a", round: 1, mode: "manual", points: 120 });
    const updated = calculateStandings({ events, tours: [tour], jumps, projectedTourBonuses: true, provisionalEventId: "e2" });
    assert.equal(updated.results.get("e2").entries[0].id, "b");
    assert.equal(updated.results.get("e2").entries[0].points, 150);
    assert.ok(updated.individual.some((entry) => entry.id === "b" && entry.points >= 195));
});

test("independent tours keep their own results and bonuses without affecting either world cup", () => {
    const tour = { id: "t", worldCup: false, individualMode: "rank", teamMode: "split",
        bonusTable: [40], momentum: { event: "i", points: 15 },
        mastery: { rank: 1, points: 20 }, power: { points: 18, series: true, worldCup: true } };
    const base = { tour: "t", worldCup: true, pointsTable: [100], multiplier: 1, winnerBonus: 0, final: true };
    const events = [
        { ...base, id: "i", format: "Einzel", countWorldCup: true },
        { ...base, id: "team", format: "Team", countTeam: true }
    ];
    const jumps = [
        { event: "i", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "team", athlete: "a", team: "club", round: 1, mode: "manual", points: 110 }
    ];
    const result = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(result.individual, []);
    assert.deepEqual(result.team, []);
    assert.deepEqual(result.tourStandings.get("t").map((entry) => [entry.id, entry.points]), [["a", 253]]);
    assert.equal(result.results.get("i").entries[0].id, "a");
});

test("independent competitions do not affect world cup totals, tie-breaks or tour bonuses", () => {
    const common = { pointsTable: [100, 80], multiplier: 1, winnerBonus: 0, final: true,
        format: "Einzel", countWorldCup: true, hillType: "large", finalissimo: false };
    const events = [
        { ...common, id: "wc", tour: "", worldCup: true },
        { ...common, id: "ind", tour: "t", worldCup: false },
        { ...common, id: "team", tour: "", worldCup: false, format: "Team", countTeam: true }
    ];
    const tour = { id: "t", worldCup: true, individualMode: "rank", teamMode: "none", bonusTable: [40] };
    const jumps = [
        { event: "wc", athlete: "a", round: 1, mode: "manual", points: 100 },
        { event: "wc", athlete: "b", round: 1, mode: "manual", points: 100 },
        { event: "ind", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "ind", athlete: "b", round: 1, mode: "manual", points: 110 },
        { event: "team", athlete: "a", team: "club", round: 1, mode: "manual", points: 120 }
    ];
    const result = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(result.individual.map(({ id, points, rank }) => [id, points, rank]),
        [["a", 100, 1], ["b", 100, 1]]);
    assert.deepEqual(result.team, []);
    assert.equal(result.tourStandings.get("t")[0].points, 100);
    assert.match(result.warnings.join(" "), /Weltcup-Serienboni werden nicht vergeben/);
    events[1].final = false;
    const withUnfinishedIndependent = calculateStandings({ events, tours: [tour], jumps });
    assert.ok(withUnfinishedIndependent.pendingTies.some((tie) => tie.label === "Weltcup"));
});

test("mastery uses the team rank only for athletes who actually participated", () => {
    const common = { tour: "tour", pointsTable: [100, 80], multiplier: 1, winnerBonus: 0, final: true };
    const events = [{ ...common, id: "e1", format: "Einzel" }, { ...common, id: "e2", format: "Team" }];
    const tour = { id: "tour", individualMode: "jump", teamMode: "none", bonusTable: [], mastery: { rank: 1, points: 20 } };
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 110 },
        { event: "e2", athlete: "a", team: "t", round: 1, mode: "manual", points: 120 }
    ];
    const final = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(final.individual.map((s) => [s.id, s.points]), [["a", 120]]);
});

test("Pünki Power waits for final results and does not invent a tie breaker", () => {
    const common = { tour: "tour", pointsTable: [100, 80], multiplier: 1, winnerBonus: 0 };
    const events = [{ ...common, id: "e1", format: "Einzel", final: true }, { ...common, id: "e2", format: "Team", final: false }];
    const tour = { id: "tour", individualMode: "jump", teamMode: "split", bonusTable: [], power: { points: 18, series: true, worldCup: true } };
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 120 },
        { event: "e2", athlete: "a", team: "t", round: 1, mode: "manual", points: 100 },
        { event: "e2", athlete: "b", team: "t", round: 1, mode: "manual", points: 100 }
    ];
    let result = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(result.individual.map(({ id, points }) => [id, points]), [["a", 100], ["b", 100]]);
    events[1].final = true;
    result = calculateStandings({ events, tours: [tour], jumps });
    assert.match(result.warnings.join(" "), /ohne Weiten offen/);
    assert.deepEqual(result.individual.map(({ id, points }) => [id, points]), [["a", 100], ["b", 100]]);
    jumps.forEach((jump) => { jump.distance = jump.athlete === "a" ? 150 : 140; });
    result = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(result.individual.map(({ id, points }) => [id, points]), [["a", 118], ["b", 100]]);
});

test("tour nominations apply only to individual events when configured and direct nominations take precedence", () => {
    const records = [
        { id: "individual", kind: "events", data: { tour: "t", format: "Einzel" } },
        { id: "team", kind: "events", data: { tour: "t", format: "Team" } },
        { kind: "nominations", data: { target: "tour", tour: "t", athlete: "a", team: "old" } },
        { kind: "nominations", data: { target: "event", event: "individual", athlete: "a", team: "new" } },
        { kind: "nominations", data: { target: "tour", tour: "t", athlete: "b", team: "other", note: "Wildcard" } }
    ];
    const rules = [{ scope: "tour", target_id: "t", data: { nominationMode: "automatic" } }];
    assert.deepEqual(nominationsForEvent(records, rules, "individual"), [
        { athlete: "a", team: "new", order: "", note: "", source: "event" },
        { athlete: "b", team: "other", order: "", note: "Wildcard", source: "tour" }
    ]);
    assert.deepEqual(nominationsForEvent(records, rules, "team"), []);
    rules[0].data.nominationMode = "manual";
    assert.deepEqual(nominationsForEvent(records, rules, "individual"),
        [{ athlete: "a", team: "new", order: "", note: "", source: "event" }]);
});

test("a final flag without an actual result cannot complete a tour or award bonuses", () => {
    const event = { id: "e", tour: "t", format: "Einzel", pointsTable: [100],
        multiplier: 1, winnerBonus: 0, final: true };
    const tour = { id: "t", individualMode: "rank", teamMode: "none", bonusTable: [40],
        momentum: { event: "e", points: 15 } };
    const result = calculateStandings({ events: [event], tours: [tour], jumps: [] });
    assert.deepEqual(result.individual, []);
    assert.match(result.warnings.join(" "), /enthält keine Sprünge/);
});

test("incomplete knockout results are not awarded as official standings", () => {
    const event = { id: "e", tour: "t", format: "Einzel", pointsTable: [100],
        multiplier: 1, winnerBonus: 0, final: true, countWorldCup: true, rankingMode: "knockout" };
    const tour = { id: "t", individualMode: "rank", teamMode: "none", bonusTable: [40] };
    const jumps = [{ event: "e", athlete: "a", round: 1, mode: "manual", points: 120 }];
    const result = calculateStandings({ events: [event], tours: [tour], jumps });
    assert.equal(result.results.get("e").entries[0].points, 120);
    assert.deepEqual(result.individual, []);
    assert.deepEqual(result.tourStandings.get("t"), []);
    assert.match(result.warnings.join(" "), /keine Wertungspunkte vergeben/);
});

test("live knockout projection includes provisional event and tour bonuses without awarding official points", () => {
    const event = { id: "e", tour: "t", format: "Einzel", rankingMode: "knockout", final: false,
        pointsTable: [100, 80], multiplier: 1, winnerBonus: 0, countWorldCup: true };
    const tour = { id: "t", individualMode: "rank", teamMode: "none", bonusTable: [40, 20] };
    const nominations = Array.from({ length: 30 }, (_, index) => ({ event: "e", athlete: `a${index + 1}` }));
    const jumps = nominations.map((nomination, index) => ({ event: "e", athlete: nomination.athlete,
        round: 0, mode: "manual", points: 200 - index }));
    jumps.push({ event: "e", athlete: "a1", round: 1, mode: "manual", points: 110 });
    const official = calculateStandings({ events: [event], tours: [tour], jumps, nominations });
    const projected = calculateStandings({ events: [event], tours: [tour], jumps, nominations,
        projectedTourBonuses: true, provisionalEventId: "e" });
    assert.deepEqual(official.individual, []);
    assert.deepEqual(projected.individual.map(({ id, points }) => [id, points]), [["a1", 140]]);
    assert.match(projected.warnings.join(" "), /vorläufig als Sieger/);
    jumps.push({ event: "e", athlete: "a20", round: 1, mode: "manual", points: 110 });
    const tied = calculateStandings({ events: [event], tours: [tour], jumps, nominations,
        projectedTourBonuses: true, provisionalEventId: "e" });
    assert.deepEqual(tied.individual, []);
    assert.match(tied.warnings.join(" "), /Gleichstand/);
});

test("knockout pairs inverse seeds, resolves a tied duel explicitly, and ranks finalists ahead of eliminated jumpers", () => {
    const event = { id: "e", format: "Einzel", pointsTable: [100, 80], multiplier: 1,
        winnerBonus: 0, final: true, countWorldCup: true, rankingMode: "knockout" };
    const nominations = Array.from({ length: 30 }, (_, i) =>
        ({ event: "e", athlete: `a${i + 1}`, order: String(i + 1) }));
    const jumps = Array.from({ length: 30 }, (_, i) =>
        ({ event: "e", athlete: `a${i + 1}`, round: 0, mode: "manual", points: 210 - i, revision: 1 }));
    for (let i = 0; i < 20; i++) {
        const athlete = `a${i + 1}`;
        jumps.push({ event: "e", athlete, round: 1, mode: "manual",
            points: i === 9 || i === 10 ? 120 : i < 9 ? 130 - i : 110 - i, revision: 1 });
    }
    for (let i = 1; i <= 9; i++) {
        jumps.push({ event: "e", athlete: `a${i}`, round: 2, mode: "manual", points: -100 });
    }
    let result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    assert.deepEqual(result.individual, []);
    assert.match(result.warnings.join(" "), /Gleichstand/);
    const duel = result.results.get("e").duels[0];
    assert.deepEqual(duel.athletes, ["a10", "a11"]);
    assert.deepEqual(result.results.get("e").advancing, Array.from({ length: 20 }, (_, i) => `a${i + 1}`));
    jumps.push({ event: "e", athlete: "a10", round: 2, mode: "manual", points: -100 });
    event.knockoutWinners = { 11: { winner: "a10", basis: duel.basis } };
    result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    const knockout = result.results.get("e");
    assert.equal(knockout.complete, true);
    assert.deepEqual(knockout.duels[0].athletes, ["a10", "a11"]);
    assert.equal(knockout.entries[0].id, "a1");
    assert.equal(knockout.entries[10].id, "a11");
    assert.equal(knockout.entries[10].rank, 11);
    assert.equal(result.individual[0].points, 100);
    jumps.find((jump) => jump.athlete === "a10" && jump.round === 1).revision = 2;
    result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    assert.equal(result.results.get("e").complete, false);
    assert.match(result.warnings.join(" "), /Gleichstand/);
});

test("a tie at the qualification cut requires a decision for the exact saved jump revisions", () => {
    const event = { id: "e", format: "Einzel", pointsTable: [100], multiplier: 1,
        winnerBonus: 0, final: false, countWorldCup: true, rankingMode: "knockout" };
    const nominations = Array.from({ length: 30 }, (_, i) => ({ event: "e", athlete: `a${i + 1}` }));
    const jumps = Array.from({ length: 30 }, (_, i) => ({
        event: "e", athlete: `a${i + 1}`, round: 0, mode: "manual", revision: 1,
        points: i < 19 ? 220 - i : i < 21 ? 201 : 200 - i
    }));
    let result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    const pending = result.results.get("e");
    assert.equal(pending.needsQualificationDecision, true);
    assert.equal(pending.advancing.length, 0);
    assert.equal(pending.mandatory.length, 19);
    assert.match(result.warnings.join(" "), /Veranstalters festhalten/);
    event.qualificationDecision = {
        basis: pending.qualificationBasis,
        order: [...pending.mandatory, pending.eligible.find((id) => !pending.mandatory.includes(id))]
    };
    result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    assert.equal(result.results.get("e").advancing.length, 20);
    jumps.find((jump) => jump.athlete === "a20").revision = 2;
    result = calculateStandings({ events: [event], tours: [], jumps, nominations });
    assert.equal(result.results.get("e").advancing.length, 0);
    assert.match(result.warnings.join(" "), /Veranstalters festhalten/);
});

test("Sonstiges events use the configured individual, team, or super-team result type", () => {
    const input = {
        tours: [],
        jumps: ["a", "b"].map((athlete, index) => ({ event: "e", athlete, team: index ? "two" : "one",
            round: 1, mode: "manual", points: 120 - index }))
    };
    for (const [resultType, table] of [["Einzel", [100]], ["Team", [400]], ["Super-Team", [200]]]) {
        const event = { id: "e", format: "Sonstiges", resultType, pointsTable: table, multiplier: 1,
            winnerBonus: 0, final: false, countWorldCup: true, countTeam: true };
        const result = calculateStandings({ ...input, events: [event] });
        if (resultType === "Einzel") {
            assert.deepEqual(result.results.get("e").entries.map((entry) => entry.id), ["a", "b"]);
            assert.equal(result.individual[0].points, 100);
        } else {
            assert.deepEqual(result.results.get("e").entries.map((entry) => entry.id), ["one", "two"]);
            assert.equal(result.team[0].points, table[0]);
            assert.deepEqual(result.individual.map(({ id, points }) => [id, points]), [["a", 100], ["b", 70]]);
        }
    }
});

test("block standings include individual awards from both individual and team events", () => {
    const common = { block: "Finalblock", pointsTable: [100, 80], multiplier: 1, winnerBonus: 0, final: false };
    const events = [{ ...common, id: "e", format: "Einzel" }, { ...common, id: "t", format: "Team" }];
    const jumps = [
        { event: "e", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "t", athlete: "a", team: "team", round: 1, mode: "manual", points: 110 }
    ];
    const standings = calculateStandings({ events, tours: [], jumps }).blockStandings.get("Finalblock");
    assert.deepEqual(standings.individual, [{ id: "a", points: 200, rank: 1 }]);
    assert.deepEqual(standings.team, [{ id: "team", points: 100, rank: 1 }]);
});

test("a series maintains separate team and individual team-event tables", () => {
    const event = { id: "e", tour: "t", format: "Team", pointsTable: [400, 350], multiplier: 1,
        winnerBonus: 0, final: false, countTeam: true };
    const tour = { id: "t", individualMode: "rank", teamMode: "none", teamSeries: true, bonusTable: [] };
    const jumps = [
        { event: "e", athlete: "a", team: "one", round: 1, mode: "manual", points: 110 },
        { event: "e", athlete: "b", team: "two", round: 1, mode: "manual", points: 100 }
    ];
    const result = calculateStandings({ events: [event], tours: [tour], jumps });
    assert.deepEqual(result.tourTeamStandings.get("t"), [
        { id: "one", points: 400, rank: 1 }, { id: "two", points: 350, rank: 2 }
    ]);
    assert.deepEqual(result.tourStandings.get("t").map(({ id, points }) => [id, points]), [["a", 100], ["b", 70]]);
});

test("Pünki Power compares the average per jump rather than rewarding more jumps", () => {
    const common = { tour: "t", pointsTable: [100], multiplier: 1, winnerBonus: 0, final: true, format: "Einzel" };
    const events = [{ ...common, id: "e1" }, { ...common, id: "e2" }];
    const tour = { id: "t", individualMode: "rank", teamMode: "none", bonusTable: [],
        power: { points: 18, worldCup: true } };
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 100 },
        { event: "e1", athlete: "a", round: 2, mode: "manual", points: 100 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 110 },
        { event: "e2", athlete: "a", round: 1, mode: "manual", points: 100 },
        { event: "e2", athlete: "b", round: 1, mode: "manual", points: 110 }
    ];
    const result = calculateStandings({ events, tours: [tour], jumps });
    assert.deepEqual(result.individual, [{ id: "b", points: 18, rank: 1 }]);
});

test("season ties use wins before other criteria and stop when required event metadata is missing", () => {
    const common = { format: "Einzel", pointsTable: [100, 100], multiplier: 1, winnerBonus: 0,
        final: true, countWorldCup: true };
    const events = [{ ...common, id: "e1", finalissimo: false }, { ...common, id: "e2", finalissimo: true }];
    const jumps = [
        { event: "e1", athlete: "a", round: 1, mode: "manual", points: 120 },
        { event: "e1", athlete: "b", round: 1, mode: "manual", points: 100 },
        { event: "e2", athlete: "a", round: 1, mode: "manual", points: 100 },
        { event: "e2", athlete: "b", round: 1, mode: "manual", points: 120 }
    ];
    let result = calculateStandings({ events, tours: [], jumps });
    assert.deepEqual(result.individual.map((entry) => [entry.id, entry.rank]), [["b", 1], ["a", 2]]);
    events[1].finalissimo = null;
    result = calculateStandings({ events, tours: [], jumps });
    assert.deepEqual(result.individual.map((entry) => entry.rank), [1, 1]);
    assert.match(result.warnings.join(" "), /Angaben fehlen/);
    result = calculateStandings({ events: [events[0]], tours: [], jumps });
    assert.deepEqual(result.individual.map((entry) => [entry.id, entry.rank]), [["a", 1], ["b", 2]]);
});

test("a documented lottery resolves only the exact finished tie it was recorded for", () => {
    const event = { id: "e", format: "Einzel", pointsTable: [100], multiplier: 1, winnerBonus: 0,
        final: true, countWorldCup: true, finalissimo: false, hillType: "normal" };
    const jumps = ["a", "b"].map((athlete) =>
        ({ event: "e", athlete, round: 1, mode: "manual", points: 100 }));
    let result = calculateStandings({ events: [event], tours: [], jumps });
    assert.equal(result.pendingTies.length, 1);
    const reorder = (value) => Array.isArray(value) ? value.map(reorder) : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, reorder(value[key])])) : value;
    const season = { tieDecisions: [{ basis: reorder(result.pendingTies[0].basis), order: ["b", "a"] }] };
    result = calculateStandings({ events: [event], tours: [], jumps, season });
    assert.deepEqual(result.individual.map((item) => [item.id, item.rank]), [["b", 1], ["a", 2]]);
    event.finalissimo = true;
    result = calculateStandings({ events: [event], tours: [], jumps, season });
    assert.deepEqual(result.individual.map((item) => item.rank), [1, 1]);
    assert.equal(result.pendingTies.length, 1);
    event.final = false;
    result = calculateStandings({ events: [event], tours: [], jumps, season });
    assert.equal(result.pendingTies.length, 0);
});

test("Pünki Power accepts a recorded draw only while its tied basis remains unchanged", () => {
    const event = { id: "e", tour: "t", format: "Einzel", pointsTable: [100],
        multiplier: 1, winnerBonus: 0, final: true };
    const tour = { id: "t", individualMode: "rank", teamMode: "none", bonusTable: [],
        power: { points: 18, worldCup: true } };
    const jumps = ["a", "b"].map((athlete) =>
        ({ event: "e", athlete, round: 1, mode: "manual", points: 100, distance: 140 }));
    let result = calculateStandings({ events: [event], tours: [tour], jumps });
    const tie = result.pendingTies.find((item) => item.type === "power");
    assert.ok(tie);
    tour.power.decision = { basis: { candidates: tie.basis.candidates, members: tie.basis.members, kind: tie.basis.kind }, winner: "b" };
    result = calculateStandings({ events: [event], tours: [tour], jumps });
    assert.deepEqual(result.individual, [{ id: "b", points: 18, rank: 1 }]);
    jumps[0].distance = 141;
    result = calculateStandings({ events: [event], tours: [tour], jumps });
    assert.deepEqual(result.individual, [{ id: "a", points: 18, rank: 1 }]);
});
