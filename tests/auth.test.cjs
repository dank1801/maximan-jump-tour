const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

const authSource = readFileSync("js/auth.js", "utf8");
const portalSource = readFileSync("msc/portal.js", "utf8");
const administrationSource = readFileSync("js/verwaltung.js", "utf8");

function storage() {
    const values = new Map();
    return {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key)
    };
}

function response(status, data = {}) {
    return { status, ok: status >= 200 && status < 300, json: async () => data };
}

function page(sessionStorage, fetch, now = Date.now()) {
    class Clock extends Date {
        static now() { return now; }
    }
    const window = { MSC_SUPABASE: { url: "https://example.supabase.co", key: "sb_publishable_test" } };
    const context = vm.createContext({ window, sessionStorage, fetch, Date: Clock, atob });
    vm.runInContext(authSource, context);
    return { auth: window.MSCAuth, context, window };
}

const loginData = { access_token: "access", refresh_token: "refresh", expires_in: 3600, user: { email: "user@example.test" } };

test("one login survives navigation and reload; logout clears the shared tab session", async () => {
    const store = storage();
    const requests = [];
    const fetch = async (url, options) => {
        requests.push({ url, options });
        if (url.includes("grant_type=password")) return response(200, loginData);
        if (url.endsWith("/auth/v1/user")) return response(200, { email: "user@example.test" });
        if (url.includes("/auth/v1/logout")) return response(204);
        throw new Error(`Unexpected request: ${url}`);
    };
    const login = page(store, fetch);
    await login.auth.signIn("user@example.test", "password");
    const administration = page(store, fetch);
    assert.equal((await administration.auth.verifySession()).email, "user@example.test");
    assert.equal(await administration.auth.accessToken(), "access");
    assert.equal(JSON.stringify(store.getItem("msc_supabase_session")).includes("password"), false);
    const portal = page(store, fetch);
    assert.equal(portal.auth.getSession().email, "user@example.test");
    await portal.auth.signOut();
    assert.equal(administration.auth.getSession(), null);
    assert.match(requests.at(-1).url, /logout\?scope=local$/);
});

test("invalid credentials do not create a session", async () => {
    const store = storage();
    const { auth } = page(store, async () => response(400, { error_description: "Invalid login credentials" }));
    await assert.rejects(auth.signIn("bad@example.test", "bad"), /Invalid login credentials/);
    assert.equal(auth.getSession(), null);
});

test("expired tokens refresh and replace the saved session across pages", async () => {
    const store = storage();
    const login = page(store, async () => response(200, loginData), 0);
    await login.auth.signIn("user@example.test", "password");
    let requests = 0;
    const next = page(store, async (url, options) => {
        requests++;
        assert.match(url, /grant_type=refresh_token/);
        assert.equal(JSON.parse(options.body).refresh_token, "refresh");
        return response(200, { ...loginData, access_token: "new-access", refresh_token: "new-refresh" });
    }, 3600000);
    assert.deepEqual(await Promise.all([next.auth.accessToken(), next.auth.accessToken()]), ["new-access", "new-access"]);
    assert.equal(requests, 1);
    assert.equal(page(store, async () => {}, 3600000).auth.getSession().refresh, "new-refresh");
});

test("a network failure keeps the session for retry; rejected refresh removes it", async () => {
    const store = storage();
    await page(store, async () => response(200, loginData), 0).auth.signIn("user@example.test", "password");
    const offline = page(store, async () => { throw new Error("offline"); }, 3600000);
    await assert.rejects(offline.auth.accessToken(), /offline/);
    assert.ok(offline.auth.getSession());
    const rejected = page(store, async () => response(401, { message: "Refresh rejected" }), 3600000);
    await assert.rejects(rejected.auth.accessToken(), /Refresh rejected/);
    assert.equal(rejected.auth.getSession(), null);
});

test("logout reports a server failure after clearing the local session", async () => {
    const store = storage();
    await page(store, async () => response(200, loginData)).auth.signIn("user@example.test", "password");
    const next = page(store, async () => { throw new Error("offline"); });
    await assert.rejects(next.auth.signOut(), /Lokale Sitzung entfernt; serverseitige Abmeldung nicht bestätigt/);
    assert.equal(next.auth.getSession(), null);
});

test("the MSC login uses Supabase and navigates to the administration", async () => {
    const store = storage();
    const p = page(store, async (url) => {
        assert.match(url, /grant_type=password/);
        return response(200, loginData);
    });
    const handlers = {};
    const elements = {
        "login-username": { value: "user@example.test" },
        "login-password": { value: "password" },
        "login-button": { disabled: false },
        "login-message": { classList: { remove() {} } },
        "login-form": { addEventListener: (name, fn) => { handlers[name] = fn; } }
    };
    const document = {
        getElementById: (id) => elements[id] || null,
        querySelectorAll: () => [],
        addEventListener: (name, fn) => { if (name === "DOMContentLoaded") fn(); }
    };
    p.window.location = { pathname: "/msc/login.html", href: "" };
    p.context.document = document;
    vm.runInContext(portalSource, p.context);
    await handlers.submit({ preventDefault() {} });
    assert.equal(p.window.location.href, "../verwaltung.html");
    assert.equal(elements["login-password"].value, "");
    assert.equal(p.auth.getSession().email, "user@example.test");
});

test("the public administration restores login but reports a denied admin write", async () => {
    const store = storage();
    const requests = [];
    const fetch = async (url, options) => {
        requests.push({ url, options });
        if (url.includes("grant_type=password")) return response(200, loginData);
        if (url.endsWith("/auth/v1/user")) return response(200, { email: "user@example.test" });
        if (url.includes("/rest/v1/tour_records")) return response(200, []);
        if (url.includes("/rest/v1/msc_seasons")) return response(200, [{ id: "2026/27", name: "Saison 2026/27", revision: 1 }]);
        if (url.includes("/rest/v1/msc_jumps") || url.includes("/rest/v1/msc_rules")) return response(200, []);
        if (url.includes("/rest/v1/rpc/")) return response(403, { message: "Admin access required" });
        if (url.includes("/auth/v1/logout")) return response(204);
        throw new Error(`Unexpected request: ${url}`);
    };
    await page(store, fetch).auth.signIn("user@example.test", "password");
    const p = page(store, fetch);
    const elements = {};
    function element(tag = "div") {
        return {
            tagName: tag.toUpperCase(), value: "", children: [], handlers: {},
            get options() { return this.children; },
            set id(value) { elements[value] = this; }, get id() { return ""; },
            addEventListener(name, fn) { this.handlers[name] = fn; },
            appendChild(child) { this.children.push(child); },
            append(...children) { this.children.push(...children); },
            replaceChildren(...children) { this.children = children; },
            scrollIntoView() {},
            classList: { toggle() {}, add() {} }
        };
    }
    const ids = ["status", "message", "section-title", "section-description", "table-head", "table-body",
        "editor", "form-title", "fields", "login-link", "auth-user", "logout", "auth-note", "cancel", "record-form",
        "season-select", "season-manager", "season-form", "season-state", "season-archive", "workspace", "live-workspace", "rules-workspace",
        "overview-workspace", "page-title", "page-description", "overview-events", "overview-tours", "overview-teams",
        "overview-athletes", "table-search", "table-count"];
    ids.forEach((id) => { elements[id] = element(); });
    p.context.document = {
        getElementById: (id) => elements[id],
        createElement: element,
        querySelectorAll: () => []
    };
    p.context.location = { hash: "#teams" };
    p.context.setInterval = () => {};
    p.window.addEventListener = () => {};
    vm.runInContext(administrationSource, p.context);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(elements["login-link"].hidden, true);
    assert.equal(elements["auth-user"].textContent, "user@example.test");
    assert.equal(elements.editor.hidden, false);
    elements["field-name"].value = "Test team";
    elements["field-manager"].value = "";
    await elements["record-form"].handlers.submit({ preventDefault() {}, submitter: { disabled: false } });
    assert.match(elements.message.textContent, /Nicht gespeichert: Admin access required/);
    assert.equal(requests.find((r) => r.url.includes("/rest/v1/rpc/")).options.headers.Authorization, "Bearer access");
    vm.runInContext(`current = "events";
        records = [{ id: "ev", kind: "events", revision: 3, data: {
            name: "Cup", tour: "", format: "Einzel", hill: "", date: "", rules: ""
        }}];
        scoringRules = [{ id: "rule", revision: 7, scope: "event", target_id: "ev", data: { worldCup: false } }];
        buildForm(records[0]);`, p.context);
    assert.equal(elements["field-worldCup"].checked, false);
    await elements["record-form"].handlers.submit({ preventDefault() {}, submitter: { disabled: false } });
    const request = requests.filter((r) => r.url.includes("/rest/v1/rpc/")).at(-1);
    assert.match(request.url, /msc_manage_record_with_worldcup/);
    const body = JSON.parse(request.options.body);
    assert.equal(body.p_world_cup, false);
    assert.equal(body.p_rule_revision, 7);
    assert.equal(Object.hasOwn(body.p_data, "worldCup"), false);
    vm.runInContext('seasons[0].archived_at = "2028-01-01"; renderAuth();', p.context);
    assert.equal(p.window.MSCAdmin.state().session, null);
    assert.equal(p.window.MSCAdmin.state().archived, true);
    assert.equal(elements.editor.hidden, true);
    assert.match(elements["season-state"].textContent, /Archivierte Saison/);
    vm.runInContext("seasons[0].archived_at = null; renderAuth();", p.context);
    assert.ok(p.window.MSCAdmin.state().session);
    await elements.logout.handlers.click();
    assert.equal(elements["login-link"].hidden, false);
    assert.equal(elements.editor.hidden, true);
    assert.equal(p.auth.getSession(), null);
});

test("nominations distinguish an individual competition from a tour and suggest the athlete's team", async () => {
    const p = page(storage(), async () => response(200, []));
    const elements = {};
    function element(tag = "div") {
        return {
            tagName: tag.toUpperCase(), value: "", children: [], handlers: {},
            get options() { return this.children; },
            set id(value) { elements[value] = this; }, get id() { return ""; },
            addEventListener(name, fn) { this.handlers[name] = fn; },
            appendChild(child) { this.children.push(child); },
            append(...children) { this.children.push(...children); },
            replaceChildren(...children) { this.children = children; },
            classList: { toggle() {} }
        };
    }
    const ids = ["status", "message", "section-title", "section-description", "table-head", "table-body",
        "editor", "form-title", "fields", "login-link", "auth-user", "logout", "auth-note", "cancel", "record-form",
        "season-select", "season-manager", "season-form", "season-state", "season-archive", "workspace", "live-workspace", "rules-workspace",
        "overview-workspace", "page-title", "page-description", "overview-events", "overview-tours", "overview-teams",
        "overview-athletes", "table-search", "table-count"];
    ids.forEach((id) => { elements[id] = element(); });
    p.context.document = { getElementById: (id) => elements[id], createElement: element, querySelectorAll: () => [] };
    p.context.location = { hash: "#nominations" };
    p.context.setInterval = () => {};
    p.window.addEventListener = () => {};
    vm.runInContext(administrationSource, p.context);
    await new Promise((resolve) => setImmediate(resolve));
    vm.runInContext(`records = [
        {id:"team1",kind:"teams",data:{name:"Team A"}},
        {id:"athlete1",kind:"athletes",data:{name:"Springer A",team:"team1"}},
        {id:"event1",kind:"events",data:{name:"Weltcup",format:"Einzel"}},
        {id:"tour1",kind:"tours",data:{name:"Tour"}}
    ]; buildForm();`, p.context);
    const target = elements["field-target"];
    target.value = "event";
    target.handlers.change();
    assert.equal(elements["wrapper-event"].hidden, false);
    assert.equal(elements["wrapper-tour"].hidden, true);
    assert.equal(elements["field-event"].required, true);
    assert.equal(elements["field-tour"].disabled, true);
    assert.match(elements["field-event"].children[1].textContent, /Weltcup \(Einzel\)/);
    elements["field-athlete"].value = "athlete1";
    elements["field-athlete"].handlers.change();
    assert.equal(elements["field-team"].value, "team1");
    target.value = "tour";
    target.handlers.change();
    assert.equal(elements["wrapper-event"].hidden, true);
    assert.equal(elements["field-event"].disabled, true);
    assert.equal(elements["wrapper-tour"].hidden, false);
    assert.equal(elements["field-tour"].required, true);
    vm.runInContext(`current = "events"; records.push(
        {id:"event2",kind:"events",data:{name:"Pünki Seven",format:"Team",rules:"A".repeat(120)}}
    ); renderTable();`, p.context);
    elements["table-search"].value = "pünki";
    elements["table-search"].handlers.input();
    assert.equal(elements["table-count"].textContent, "1 von 2 Einträgen");
    assert.equal(elements["table-body"].children.length, 1);
    assert.equal(elements["table-body"].children[0].children[0].textContent, "Pünki Seven");
    assert.equal(elements["table-body"].children[0].children[6].children[0].tagName, "DETAILS");
    assert.equal(elements["table-body"].children[0].children.length, 7);
    const row = elements["table-body"].children[0];
    vm.runInContext("renderTable()", p.context);
    assert.equal(elements["table-body"].children[0], row);
    const details = row.children[6].children[0];
    details.open = true;
    details.handlers.toggle();
    vm.runInContext('records[0].data.name = "Anderes Team"; renderTable()', p.context);
    assert.equal(elements["table-body"].children[0].children[6].children[0].open, true);
});

test("successful refresh in the live section does not try to build a record editor", async () => {
    const fetch = async (url) => {
        if (url.includes("/msc_seasons")) return response(200, [{ id: "2026/27", name: "2026/27", revision: 1 }]);
        if (url.includes("/tour_records") || url.includes("/msc_jumps") || url.includes("/msc_rules")) return response(200, []);
        throw new Error(`Unexpected request: ${url}`);
    };
    const p = page(storage(), fetch);
    const elements = {};
    function element(tag = "div") {
        return {
            tagName: tag.toUpperCase(), value: "", children: [], handlers: {},
            get options() { return this.children; },
            set id(value) { elements[value] = this; },
            addEventListener(name, fn) { this.handlers[name] = fn; },
            appendChild(child) { this.children.push(child); },
            append(...children) { this.children.push(...children); },
            replaceChildren(...children) { this.children = children; },
            classList: { toggle() {} }
        };
    }
    for (const id of ["status", "message", "section-title", "section-description", "table-head", "table-body",
        "editor", "form-title", "fields", "login-link", "auth-user", "logout", "auth-note", "cancel", "record-form",
        "season-select", "season-manager", "season-form", "season-state", "season-archive", "workspace", "live-workspace", "rules-workspace",
        "overview-workspace", "page-title", "page-description", "overview-events", "overview-tours", "overview-teams",
        "overview-athletes", "table-search", "table-count"]) elements[id] = element();
    p.context.document = { getElementById: (id) => elements[id], createElement: element, querySelectorAll: () => [] };
    p.context.location = { hash: "#live" };
    p.context.setInterval = () => {};
    p.window.addEventListener = () => {};
    vm.runInContext(administrationSource, p.context);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(elements.status.textContent, /Zentraler Speicher verbunden/);
    assert.equal(p.window.MSCAdmin.state().online, true);
});
