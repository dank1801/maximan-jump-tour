const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

test("bulk nominations submit the selected athletes together and report existing entries", async () => {
    class Element {
        constructor(tag = "div") { this.tagName = tag.toUpperCase(); this.value = ""; this.textContent = ""; this.children = []; this.handlers = {}; }
        get options() { return this.children; }
        addEventListener(type, handler) { this.handlers[type] = handler; }
        async fire(type, extra = {}) { return this.handlers[type]({ target: this, preventDefault() {}, ...extra }); }
        appendChild(child) { this.children.push(child); }
        append(...children) { this.children.push(...children); }
        replaceChildren(...children) { this.children = children; }
        reset() {}
    }
    const html = readFileSync("verwaltung.html", "utf8");
    const elements = new Map([...html.matchAll(/id="([^"]+)"/g)].map((match) => [match[1], new Element()]));
    const handlers = {};
    const calls = [];
    const state = {
        current: "nominations", selectedSeason: "2026/27", online: true, session: {},
        records: [
            { id: "e", kind: "events", data: { name: "Weltcup", format: "Einzel" } },
            { id: "t", kind: "teams", data: { name: "Team" } },
            { id: "a", kind: "athletes", data: { name: "Anna", team: "t" } },
            { id: "b", kind: "athletes", data: { name: "Bea", team: "t" } }
        ]
    };
    const window = { MSCAdmin: { state: () => state, request: async (method, payload) => {
        calls.push({ method, payload }); return { created: 1, existing: 1 };
    } } };
    const document = {
        getElementById: (id) => {
            if (!elements.has(id)) throw new Error(`Missing HTML element ${id}`);
            return elements.get(id);
        },
        createElement: (tag) => new Element(tag),
        addEventListener: (type, handler) => { handlers[type] = handler; }
    };
    elements.get("bulk-kind").value = "event";
    vm.runInNewContext(readFileSync("js/nominations.js", "utf8"), { window, document });
    handlers.DOMContentLoaded();
    elements.get("bulk-target").value = "e";
    const checks = elements.get("bulk-athletes").children.map((label) => label.children[0]);
    checks.forEach((checkbox) => { checkbox.checked = true; checkbox.handlers.change(); });
    assert.equal(window.MSCNominations.dirty(), true);
    await elements.get("bulk-form").fire("submit", { submitter: { disabled: false } });
    assert.equal(calls[0].method, "msc_bulk_nominate");
    assert.deepEqual(Array.from(calls[0].payload.p_athletes), ["a", "b"]);
    assert.equal(calls[0].payload.p_target, "e");
    assert.match(elements.get("bulk-message").textContent, /1 neu gemeldet; 1 bereits vorhanden/);
    assert.equal(window.MSCNominations.dirty(), false);
    state.records[0].data.format = "Super-Team";
    state.records.push({ id: "c", kind: "athletes", data: { name: "Chris", team: "t" } });
    window.MSCNominations.render();
    const superTeamChecks = elements.get("bulk-athletes").children.map((label) => label.children[0]);
    superTeamChecks.forEach((checkbox) => { checkbox.checked = true; checkbox.handlers.change(); });
    await elements.get("bulk-form").fire("submit", { submitter: { disabled: false } });
    assert.equal(calls.length, 1);
    assert.match(elements.get("bulk-message").textContent, /höchstens 2 Athleten/);
});
