const test = require("node:test");
const assert = require("node:assert/strict");
const { plan, stages, validateNominations } = require("../js/workflow.js");

const event = { id: "e", format: "Einzel", resultType: "Einzel", rankingMode: "standard", hill: {} };
const nominations = ["a", "b", "c", "d"].map((athlete) => ({ athlete, team: "t", order: "" }));
const standings = [{ id: "a", rank: 1 }, { id: "b", rank: 2 }, { id: "c", rank: 3 }];
const jump = (athlete, round, points, revision = 1) =>
    ({ id: `${athlete}${round}`, revision, event: "e", athlete, team: "t", round, mode: "manual", points });

test("regular individual defaults qualify all 49 athletes and advance 40 then 25", () => {
    const entries = Array.from({ length: 49 }, (_, index) => ({ athlete: `a${index + 1}`, team: "t" }));
    const scores = entries.map((entry, index) => ({ id: entry.athlete, rank: index + 1 }));
    const q = plan({ event, nominations: entries, jumps: [], stage: 0, standings: scores });
    assert.equal(q.order.length, 49);
    const jumps = entries.map((entry, index) => jump(entry.athlete, 0, 200 - index));
    const first = plan({ event, nominations: entries, jumps, stage: 1, standings: scores });
    assert.equal(first.order.length, 40);
    for (const [index, athlete] of first.order.entries()) jumps.push(jump(athlete, 1, 200 - index));
    const second = plan({ event, nominations: entries, jumps, stage: 2, standings: scores });
    assert.equal(second.order.length, 25);
    assert.equal(second.blocked, false);
});

test("qualification and first round use reverse standings and seeded athletes", () => {
    const config = { seeded: 1, qualifiers: 2, finalists: 2 };
    const q = plan({ event, config, nominations, jumps: [], stage: 0, standings });
    assert.deepEqual(q.order, ["d", "c", "b"]);
    assert.equal(q.next, "d");
    const jumps = [jump("d", 0, 80), jump("c", 0, 90), jump("b", 0, 100)];
    const first = plan({ event, config, nominations, jumps, stage: 1, standings });
    assert.deepEqual(first.order, ["c", "b", "a"]);
    assert.equal(first.blocked, false);
    const incomplete = plan({ event, config, nominations, jumps: jumps.slice(1), stage: 1, standings });
    assert.equal(incomplete.blocked, true);
});

test("qualification capacity requires an explicit selection when exceeded", () => {
    const config = { seeded: 0, qualificationMax: 2 };
    const result = plan({ event, config, nominations, jumps: [], stage: 0, standings });
    assert.equal(result.blocked, true);
    assert.match(result.notices.join(" "), /höchstens 2/);
    const overridden = { ...config, orders: { 0: { basis: result.basis, order: ["a", "b"] } } };
    assert.deepEqual(plan({ event, config: overridden, nominations, jumps: [], stage: 0, standings }).order, ["a", "b"]);
});

test("finals wait for the previous round and cutoff ties require a fresh manual decision", () => {
    const config = { qualification: false, finalists: 2 };
    const jumps = [jump("a", 1, 100), jump("b", 1, 90), jump("c", 1, 90), jump("d", 1, 80)];
    const tied = plan({ event, config, nominations, jumps, stage: 2, standings });
    assert.equal(tied.blocked, true);
    assert.match(tied.notices.join(" "), /Gleichstand/);
    const override = { ...config, orders: { 2: { basis: tied.basis, order: ["b", "a"] } } };
    assert.deepEqual(plan({ event, config: override, nominations, jumps, stage: 2, standings }).order, ["b", "a"]);
    const revised = jumps.map((item) => item.athlete === "b" ? { ...item, revision: 2, points: 95 } : item);
    const stale = plan({ event, config: override, nominations, jumps: revised, stage: 2, standings });
    assert.equal(stale.overridden, false);
    assert.match(stale.notices.join(" "), /veraltet/);
    assert.equal(plan({ event, config, nominations, jumps: jumps.slice(1), stage: 2, standings }).blocked, true);
});

test("team and super-team defaults and nomination checks are explicit", () => {
    const team = { ...event, resultType: "Super-Team" };
    assert.deepEqual(stages(team, {}), [1, 2, 3]);
    assert.deepEqual(stages(team, { qualification: true }), [1, 2, 3]);
    assert.match(validateNominations(team, nominations.slice(0, 3)).join(" "), /2 Athleten/);
    assert.throws(() => stages(team, { rounds: 21 }), /Ungültige/);
});

test("super-team round two keeps reverse team standings before round three uses results", () => {
    const superTeam = { ...event, resultType: "Super-Team", format: "Super-Team" };
    const entries = [
        { athlete: "a1", team: "a", order: "1" }, { athlete: "a2", team: "a", order: "2" },
        { athlete: "b1", team: "b", order: "1" }, { athlete: "b2", team: "b", order: "2" }
    ];
    const scores = [{ id: "a", rank: 1 }, { id: "b", rank: 2 }];
    const jumps = entries.map((entry) => ({ ...jump(entry.athlete, 1, entry.team === "b" ? 120 : 100), team: entry.team }));
    const second = plan({ event: superTeam, nominations: entries, jumps, stage: 2, standings: scores });
    assert.deepEqual(second.order, ["b1", "b2", "a1", "a2"]);
    for (const entry of entries) jumps.push({ ...jump(entry.athlete, 2, entry.team === "b" ? 120 : 100), team: entry.team });
    const third = plan({ event: superTeam, nominations: entries, jumps, stage: 3, standings: scores });
    assert.deepEqual(third.order, ["a1", "a2", "b1", "b2"]);
});

test("Mädzn duels use qualifying seeds and the final follows duel winners", () => {
    const ko = { ...event, rankingMode: "knockout" };
    const entries = Array.from({ length: 30 }, (_, index) => ({ athlete: `a${index + 1}`, team: "t" }));
    const jumps = entries.map((entry, index) => jump(entry.athlete, 0, 200 - index));
    const first = plan({ event: ko, nominations: entries, jumps, stage: 1, standings: [] });
    assert.deepEqual(first.order.slice(0, 4), ["a10", "a11", "a9", "a12"]);
    for (let index = 0; index < 20; index++) jumps.push(jump(`a${index + 1}`, 1, 200 - index));
    const final = plan({ event: ko, nominations: entries, jumps, stage: 2, standings: [] });
    assert.equal(final.blocked, false);
    assert.deepEqual(final.order, Array.from({ length: 10 }, (_, index) => `a${10 - index}`));
});
