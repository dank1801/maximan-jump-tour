const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const scoring = require("../js/scoring.js");
const workflow = require("../js/workflow.js");

const source = readFileSync("js/live.js", "utf8");
const html = readFileSync("verwaltung.html", "utf8");

function livePage(state) {
    class Element {
        constructor(tag = "div", id = "") {
            this.tagName = tag.toUpperCase();
            this.id = id;
            this.value = "";
            this.textContent = "";
            this.children = [];
            this.handlers = {};
            this.hidden = false;
        }
        get options() { return this.children; }
        addEventListener(type, handler) { (this.handlers[type] ||= []).push(handler); }
        fire(type, extra = {}) {
            return Promise.all((this.handlers[type] || []).map((handler) => handler({
                target: this, preventDefault() {}, ...extra
            })));
        }
        appendChild(child) { this.children.push(child); return child; }
        append(...children) { this.children.push(...children); }
        setAttribute(name, value) { this[name] = value; }
        replaceChildren(...children) { this.children = children; }
        reset() {}
        scrollIntoView() {}
    }
    const elements = new Map([...html.matchAll(/id="([^"]+)"/g)].map((match) => [match[1], new Element("div", match[1])]));
    const handlers = {};
    const calls = [];
    const admin = {
        state: () => state,
        request: async (method, payload) => {
            calls.push({ method, payload });
            if (method === "msc_manage_jump") {
                if (!payload.p_id && !payload.p_delete) state.liveJumps.push({
                    id: `jump-${state.liveJumps.length}`, revision: 1, event_id: payload.p_event,
                    athlete_id: payload.p_athlete, team_id: payload.p_team,
                    round_number: payload.p_round, data: payload.p_data
                });
                return;
            }
            if (method === "msc_finalize_event") return;
            const existing = state.scoringRules.find((rule) => rule.scope === payload.p_scope && rule.target_id === payload.p_target);
            if (existing) { existing.data = payload.p_data; existing.revision++; }
            else state.scoringRules.push({ id: "created", revision: 1, scope: payload.p_scope,
                target_id: payload.p_target, data: payload.p_data });
        }
    };
    const window = { MSCScoring: scoring, MSCWorkflow: workflow, MSCAdmin: admin };
    const document = {
        getElementById: (id) => {
            if (!elements.has(id)) throw new Error(`Missing HTML element ${id}`);
            return elements.get(id);
        },
        createElement: (tag) => new Element(tag),
        addEventListener: (type, handler) => { handlers[type] = handler; }
    };
    vm.runInNewContext(source, { window, document, confirm: () => true, prompt: () => "Juryentscheidung" });
    handlers.DOMContentLoaded();
    return { window, elements, calls };
}

function descendants(node, predicate) {
    return node.children.flatMap((child) => [child, ...descendants(child, predicate)]).filter(predicate);
}

test("saving a jump keeps the input mode and round for the next athlete", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: { email: "admin" },
        records: [
            { id: "e", kind: "events", data: { name: "Einzel", format: "Einzel" } },
            { id: "a", kind: "athletes", data: { name: "Anna" } }
        ],
        scoringRules: [{ id: "s", scope: "season", target_id: null,
            data: { worldCup: [100], team: [400], superTeam: [200] } }],
        liveJumps: []
    };
    const page = livePage(state);
    const get = (id) => page.elements.get(id);
    get("jump-form").reset = () => { get("jump-round").value = "1"; get("jump-mode").value = "manual"; };
    get("live-event").value = "e";
    await get("live-event").fire("change");
    get("jump-athlete").value = "a";
    get("jump-round").value = "2";
    get("jump-mode").value = "manual";
    get("jump-points").value = "120";
    await get("jump-form").fire("submit", { submitter: { disabled: false } });
    assert.equal(page.calls[0].method, "msc_manage_jump");
    assert.equal(page.calls[0].payload.p_round, 2);
    assert.equal(get("jump-round").value, "2");
    assert.equal(get("jump-mode").value, "manual");
    assert.match(get("live-message").textContent, /Sprung gespeichert/);
});

test("guided entry advances to the next nominated athlete after saving", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: {},
        records: [
            { id: "e", revision: 1, kind: "events", data: { name: "Einzel", format: "Einzel" } },
            ...["a", "b"].flatMap((id) => [
                { id, revision: 1, kind: "athletes", data: { name: id.toUpperCase() } },
                { id: `n${id}`, revision: 1, kind: "nominations", data: { target: "event", event: "e", athlete: id, team: "" } }
            ])
        ],
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 1, scope: "event", target_id: "e", data: { workflow: { qualification: false, rounds: 1 } } }
        ],
        liveJumps: []
    };
    const page = livePage(state), get = (id) => page.elements.get(id);
    get("jump-form").reset = () => {
        get("jump-round").value = "1"; get("jump-mode").value = "manual"; get("jump-points").value = "";
    };
    get("jump-mode").value = "manual";
    get("live-event").value = "e"; await get("live-event").fire("change");
    assert.equal(get("jump-athlete").value, "a");
    get("jump-points").value = "120";
    await get("jump-form").fire("submit", { submitter: { disabled: false } });
    assert.equal(page.calls[0].payload.p_athlete, "a");
    assert.equal(get("jump-athlete").value, "b");
    assert.match(get("workflow-next").textContent, /B/);
});

test("finalization checks the event and submits season revisions atomically", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: {},
        records: [
            { id: "e", revision: 1, kind: "events", data: { name: "Einzel", format: "Einzel" } },
            { id: "a", revision: 1, kind: "athletes", data: { name: "Anna" } },
            { id: "n", revision: 1, kind: "nominations", data: { target: "event", event: "e", athlete: "a", team: "" } }
        ],
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 2, scope: "event", target_id: "e", data: { workflow: { qualification: false, rounds: 1 } } }
        ],
        liveJumps: [{ id: "j", revision: 3, event_id: "e", athlete_id: "a", team_id: null,
            round_number: 1, data: { mode: "manual", points: 120 } }]
    };
    const page = livePage(state), get = (id) => page.elements.get(id);
    get("live-event").value = "e"; await get("live-event").fire("change");
    await get("workflow-finish").fire("click");
    assert.equal(page.calls[0].method, "msc_finalize_event");
    assert.equal(page.calls[0].payload.p_revision, 2);
    assert.deepEqual(Array.from(page.calls[0].payload.p_expected.jumps, (entry) => Array.from(entry)), [["j", 3]]);
    assert.equal(page.calls[0].payload.p_data.final, true);
});

test("manual start order requires and records a reason", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: {},
        records: [
            { id: "e", revision: 1, kind: "events", data: { name: "Einzel", format: "Einzel" } },
            ...["a", "b"].flatMap((id) => [
                { id, revision: 1, kind: "athletes", data: { name: id.toUpperCase() } },
                { id: `n${id}`, revision: 1, kind: "nominations", data: { target: "event", event: "e", athlete: id, team: "" } }
            ])
        ],
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 1, scope: "event", target_id: "e", data: { workflow: { qualification: false, rounds: 1 } } }
        ],
        liveJumps: []
    };
    const page = livePage(state), get = (id) => page.elements.get(id);
    get("live-event").value = "e"; await get("live-event").fire("change");
    await get("workflow-order-list").children[0].children[2].fire("click");
    await get("workflow-order-save").fire("click");
    assert.equal(page.calls.length, 0);
    assert.match(get("live-message").textContent, /begründen/);
    get("workflow-reason").value = "Juryentscheidung";
    await get("workflow-reason").fire("input");
    await get("workflow-order-save").fire("click");
    const order = page.calls[0].payload.p_data.workflow.orders["1"];
    assert.deepEqual(Array.from(order.order), ["b", "a"]);
    assert.equal(order.reason, "Juryentscheidung");
});

test("eligibility confirmation expires when the nomination list changes", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: {},
        records: [
            { id: "e", revision: 1, kind: "events", data: { name: "Einzel", format: "Einzel" } },
            { id: "a", revision: 1, kind: "athletes", data: { name: "Anna" } },
            { id: "n", revision: 1, kind: "nominations", data: { target: "event", event: "e", athlete: "a", team: "" } }
        ],
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 1, scope: "event", target_id: "e", data: {} }
        ], liveJumps: []
    };
    const page = livePage(state), get = (id) => page.elements.get(id);
    get("live-event").value = "e"; await get("live-event").fire("change");
    get("workflow-eligibility").checked = true;
    await get("workflow-eligibility").fire("change");
    await get("workflow-form").fire("submit", { submitter: { disabled: false } });
    assert.equal(get("workflow-eligibility").checked, true);
    state.records.push({ id: "b", revision: 1, kind: "athletes", data: { name: "Bea" } },
        { id: "n2", revision: 1, kind: "nominations", data: { target: "event", event: "e", athlete: "b", team: "" } });
    page.window.MSCLive.render();
    assert.equal(get("workflow-eligibility").checked, false);
});

test("a knockout duel decision survives refresh and uses the 30-athlete qualification seeding", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: { email: "admin" },
        records: [{ id: "e", kind: "events", data: { name: "K.-o.", format: "Einzel", tour: "" } }],
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 3, scope: "event", target_id: "e", data: { rankingMode: "knockout" } }
        ],
        liveJumps: []
    };
    for (let i = 1; i <= 30; i++) {
        state.records.push({ id: `a${i}`, kind: "athletes", data: { name: `Athlet ${i}`, team: "" } },
            { id: `n${i}`, kind: "nominations", data: { target: "event", event: "e", athlete: `a${i}`, team: "", order: String(i) } });
        state.liveJumps.push({ id: `q${i}`, revision: 1, event_id: "e", athlete_id: `a${i}`, team_id: null,
            round_number: 0, data: { mode: "manual", points: 210 - i } });
        if (i <= 20) state.liveJumps.push({ id: `j${i}`, revision: 1, event_id: "e", athlete_id: `a${i}`, team_id: null,
            round_number: 1, data: { mode: "manual", points: i === 10 || i === 11 ? 120 : 130 - i } });
    }
    const page = livePage(state);
    const event = page.elements.get("live-event");
    assert.equal(page.elements.get("live-content").hidden, true);
    event.value = "e";
    await event.fire("change");
    assert.equal(page.elements.get("live-content").hidden, false);
    assert.equal(page.elements.get("live-login-hint").hidden, true);
    let node = page.elements.get("live-duels");
    let select = descendants(node, (item) => item.tagName === "SELECT")[0];
    select.value = "a10";
    await select.fire("change");
    page.window.MSCLive.render();
    node = page.elements.get("live-duels");
    select = descendants(node, (item) => item.tagName === "SELECT")[0];
    assert.equal(select.value, "a10");
    const button = descendants(node, (item) => item.tagName === "BUTTON")[0];
    await button.fire("click");
    assert.equal(page.calls[0].payload.p_revision, 3);
    assert.equal(page.calls[0].payload.p_data.knockoutWinners[11].winner, "a10");
    assert.deepEqual(Array.from(page.calls[0].payload.p_data.knockoutWinners[11].basis),
        ["a10", "a11", 1, 1, 120, 120, 200, 199]);
});

test("lottery results are stored as explicit season rule decisions", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: { email: "admin" },
        records: [
            { id: "e", kind: "events", data: { name: "Einzel", format: "Einzel", tour: "" } },
            { id: "a", kind: "athletes", data: { name: "Anna", team: "" } },
            { id: "b", kind: "athletes", data: { name: "Bea", team: "" } }
        ],
        scoringRules: [
            { id: "s", revision: 2, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 1, scope: "event", target_id: "e", data: { final: true, finalissimo: false, hillType: "normal" } }
        ],
        liveJumps: ["a", "b"].map((id) => ({ id, revision: 1, event_id: "e", athlete_id: id,
            team_id: null, round_number: 1, data: { mode: "manual", points: 100 } }))
    };
    const page = livePage(state);
    const node = page.elements.get("live-decisions");
    const selects = descendants(node, (item) => item.tagName === "SELECT");
    assert.equal(selects.length, 2);
    selects[0].value = "b"; await selects[0].fire("change");
    selects[1].value = "a"; await selects[1].fire("change");
    const button = descendants(node, (item) => item.tagName === "BUTTON")[0];
    await button.fire("click");
    assert.equal(page.calls[0].payload.p_revision, 2);
    assert.deepEqual(Array.from(page.calls[0].payload.p_data.tieDecisions[0].order), ["b", "a"]);
});

test("the projection includes finalized events and the selected event, not other unfinished events", async () => {
    const state = {
        current: "live", selectedSeason: "s", online: true, session: {},
        records: ["e1", "e2", "e3"].map((id) => ({ id, kind: "events", data: { name: id, format: "Einzel", tour: "" } }))
            .concat([{ id: "a", kind: "athletes", data: { name: "Anna", team: "" } }]),
        scoringRules: [
            { id: "s", revision: 1, scope: "season", target_id: null, data: { worldCup: [100], team: [400], superTeam: [200] } },
            { id: "r", revision: 1, scope: "event", target_id: "e1", data: { final: true } }
        ],
        liveJumps: ["e1", "e2", "e3"].map((event) => ({ id: event, revision: 1, event_id: event, athlete_id: "a",
            team_id: null, round_number: 1, data: { mode: "manual", points: 100 } }))
    };
    const page = livePage(state);
    const event = page.elements.get("live-event"); event.value = "e2"; await event.fire("change");
    const cells = descendants(page.elements.get("live-worldcup"), (item) => item.tagName === "TD");
    assert.deepEqual(cells.map((cell) => cell.textContent), ["1", "Anna", "200"]);
    assert.match(page.elements.get("live-message").textContent, /Andere noch nicht endgültige Wettbewerbe/);
});
