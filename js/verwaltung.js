"use strict";

const schemas = {
    teams: {
        title: "Teams", description: "Manager werden separat von den ausgewiesenen Kaderplätzen geführt.",
        fields: [["name", "Teamname", "text", true], ["manager", "Manager (Name)", "text"]]
    },
    athletes: {
        title: "Athleten", description: "Athleten können einem Team angehören, auch ohne einen Kaderplatz zu belegen.",
        fields: [["name", "Name", "text", true], ["team", "Team", "teams"], ["roster", "Ausgewiesener Kaderplatz", "checkbox"]]
    },
    tours: {
        title: "Touren & Sonderregeln", description: "Touren anlegen; berechenbare Regeln werden unter „Punkte & Regeln“ gepflegt.",
        fields: [["name", "Tourname", "text", true], ["worldCup", "Weltcup", "worldCup"],
            ["rules", "Regeln und offene Entscheidungen", "textarea"]]
    },
    events: {
        title: "Wettbewerbe", description: "Einzel-, Team- und Super-Team-Wettbewerbe einer Tour zuordnen oder einzeln anlegen.",
        fields: [["name", "Wettbewerb", "text", true], ["tour", "Tour", "tours"],
            ["format", "Format", "format", true], ["worldCup", "Weltcup", "worldCup"], ["hill", "Schanze / HS", "text"],
            ["date", "Datum", "date"], ["rules", "Sonderregeln", "textarea"]]
    },
    nominations: {
        title: "Nominierungen & Aufstellungen", description: "Melde einen Athleten für einen einzelnen Wettbewerb – auch ein normales Weltcupspringen, Team oder Super-Team – oder für eine ganze Tour.",
        fields: [["target", "Art der Meldung", "target", true], ["event", "Welcher Wettbewerb?", "events"],
            ["tour", "Welche Tour oder Serie?", "tours"], ["athlete", "Athlet", "athletes", true],
            ["team", "Meldendes Team (vorausgefüllt, änderbar)", "teams"],
            ["order", "Start- / Aufstellungsreihenfolge (optional)", "text"], ["note", "Hinweis, z. B. Wildcard (optional)", "textarea"]]
    },
    results: {
        title: "Wettbewerbsergebnisse", description: "Manuelle Zwischen- oder Endstände; Änderungen werden für alle Leser aktualisiert.",
        fields: [["event", "Wettbewerb", "events", true], ["participant", "Athlet oder Team", "text", true],
            ["rank", "Rang", "number", true], ["points", "Punkte", "number", true], ["note", "Status / Bemerkung", "text"]]
    },
    standings: {
        title: "Ranglisten", description: "Manuelle Gesamt-, Team- oder Tourstände. Diese werden nicht aus Ergebnissen berechnet.",
        fields: [["classification", "Wertung", "text", true], ["participant", "Athlet oder Team", "text", true],
            ["rank", "Rang", "number", true], ["points", "Punkte", "number", true], ["note", "Status / Bemerkung", "text"]]
    }
};

const $ = (id) => document.getElementById(id);
let records = [];
let allRecords = [];
let seasons = [];
let selectedSeason = "2026/27";
let seasonInitialized = false;
let liveJumps = [];
let scoringRules = [];
let current = "overview";
let editing = null;
let dirty = false;
let session = null;
let online = false;
let loading = false;
let refreshWaiters = [];
let tableFingerprint = "";
const openRuleDetails = new Set();
const auth = window.MSCAuth;
const { baseUrl, configured, headers, responseJson } = auth;
const selectedSeasonRow = () => seasons.find((season) => season.id === selectedSeason);
const isArchived = () => Boolean(selectedSeasonRow()?.archived_at);
const canEdit = () => Boolean(session && !isArchived());

function message(text, error = false) {
    const node = $("message");
    node.textContent = text;
    node.className = text ? `notice${error ? " error" : " ok"}` : "notice hidden";
}

function display(field, value) {
    if (typeof value === "boolean") return value ? "Ja" : "Nein";
    if (["team", "tour", "event", "athlete"].includes(field) && value) {
        return records.find((r) => r.id === value)?.data.name || "Nicht verfügbar";
    }
    if (field === "target") return value === "tour" ? "Ganze Tour / Serie" : "Einzelner Wettbewerb";
    return value || "–";
}

function recordRule(item) {
    const scope = item?.kind === "events" ? "event" : item?.kind === "tours" ? "tour" : null;
    return scope ? scoringRules.find((rule) => rule.scope === scope && rule.target_id === item.id) : null;
}

function fieldValue(item, field) {
    if (field !== "worldCup") return item.data[field];
    if (item.kind === "events" && item.data.tour) {
        const tour = records.find((record) => record.kind === "tours" && record.id === item.data.tour);
        if (recordRule(tour)?.data.worldCup === false) return "Nein (Tour unabhängig)";
    }
    return recordRule(item)?.data.worldCup !== false;
}

function cell(row, value, heading = false) {
    const element = document.createElement(heading ? "th" : "td");
    element.textContent = value;
    row.appendChild(element);
}

function renderTable() {
    const schema = schemas[current];
    if (!schema) return;
    const query = $("table-search").value.trim().toLocaleLowerCase("de");
    const fingerprint = JSON.stringify([current, query, records, scoringRules, canEdit(), online]);
    if (fingerprint === tableFingerprint) return;
    tableFingerprint = fingerprint;
    $("section-title").textContent = schema.title;
    $("section-description").textContent = schema.description;
    const head = document.createElement("tr");
    schema.fields.forEach(([, label]) => cell(head, label, true));
    if (canEdit()) cell(head, "Aktionen", true);
    $("table-head").replaceChildren(head);
    const body = $("table-body");
    body.replaceChildren();
    const allItems = records.filter((r) => r.kind === current);
    const items = allItems.filter((item) => schema.fields.some(([field]) =>
        String(display(field, fieldValue(item, field))).toLocaleLowerCase("de").includes(query)));
    if (current === "results" || current === "standings") {
        items.sort((a, b) => (a.data.classification || a.data.event).localeCompare(b.data.classification || b.data.event) ||
            Number(a.data.rank) - Number(b.data.rank));
    } else if (current !== "nominations") {
        items.sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }));
    }
    $("table-count").textContent = query ? `${items.length} von ${allItems.length} Einträgen` : `${items.length} Einträge`;
    if (!items.length) {
        const row = document.createElement("tr");
        const empty = document.createElement("td");
        empty.colSpan = schema.fields.length + (canEdit() ? 1 : 0);
        empty.textContent = !online ? "Keine Verbindung zum Speicher." : query ? "Keine passenden Einträge gefunden." : "Noch keine Einträge vorhanden.";
        row.appendChild(empty);
        body.appendChild(row);
    }
    for (const item of items) {
        const row = document.createElement("tr");
        schema.fields.forEach(([field]) => {
            const value = display(field, fieldValue(item, field));
            if (field !== "rules" || value.length < 100) return cell(row, value);
            const column = document.createElement("td");
            const details = document.createElement("details");
            details.open = openRuleDetails.has(item.id);
            details.addEventListener("toggle", () => {
                if (details.open) openRuleDetails.add(item.id);
                else openRuleDetails.delete(item.id);
            });
            const summary = document.createElement("summary");
            summary.textContent = "Regeln anzeigen";
            const text = document.createElement("p");
            text.textContent = value;
            details.append(summary, text);
            column.appendChild(details);
            row.appendChild(column);
        });
        if (!canEdit()) {
            body.appendChild(row);
            continue;
        }
        const actions = document.createElement("td");
        const buttons = document.createElement("div");
        buttons.className = "record-actions";
        for (const [label, action] of [["Bearbeiten", () => buildForm(item)], ["Löschen", () => remove(item)]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "btn-small";
            button.textContent = label;
            button.disabled = !canEdit() || !online;
            button.addEventListener("click", action);
            buttons.appendChild(button);
        }
        actions.appendChild(buttons);
        row.appendChild(actions);
        body.appendChild(row);
    }
    $("editor").hidden = !canEdit() || !online;
}

function buildForm(item = null) {
    editing = item ? { id: item.id, revision: item.revision, kind: item.kind,
        ruleRevision: recordRule(item)?.revision ?? null } : null;
    dirty = false;
    $("form-title").textContent = item ? "Eintrag bearbeiten" : "Eintrag anlegen";
    const fields = $("fields");
    fields.replaceChildren();
    for (const [name, label, type, required] of schemas[current].fields) {
        const wrapper = document.createElement("div");
        wrapper.className = "field";
        const caption = document.createElement("label");
        caption.htmlFor = `field-${name}`;
        caption.textContent = label + (required ? " *" : "");
        let input;
        if (schemas[type] || type === "format" || type === "target") {
            input = document.createElement("select");
            const options = schemas[type]
                ? records.filter((r) => r.kind === type)
                    .sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }))
                    .map((r) => {
                        const teamName = type === "athletes" && current === "nominations"
                            ? records.find((team) => team.kind === "teams" && team.id === r.data.team)?.data.name : "";
                        return [r.id, type === "events" ? `${r.data.name} (${r.data.format})`
                            : teamName ? `${r.data.name} (${teamName})` : r.data.name];
                    })
                : type === "format" ? ["Einzel", "Team", "Super-Team", "Sonstiges"].map((x) => [x, x])
                    : [["event", "Einzelner Wettbewerb (z. B. Weltcup)"], ["tour", "Ganze Tour / Serie"]];
            if (!required || (current === "nominations" && type === "athletes")) options.unshift(["", "Bitte auswählen"]);
            for (const [value, text] of options) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = text;
                input.appendChild(option);
            }
        } else {
            input = document.createElement(type === "textarea" ? "textarea" : "input");
            if (input.tagName === "INPUT") input.type = type === "worldCup" ? "checkbox" : type;
            if (type === "number") input.step = name === "rank" ? "1" : "any";
            if (name === "rank") input.min = "1";
        }
        input.id = `field-${name}`;
        input.name = name;
        wrapper.id = `wrapper-${name}`;
        input.required = Boolean(required);
        if (type === "worldCup") input.checked = recordRule(item)?.data.worldCup !== false;
        else if (type === "checkbox") input.checked = item?.data[name] ?? false;
        else if (item) input.value = item.data[name];
        wrapper.append(caption, input);
        if (type === "worldCup") {
            wrapper.classList.add("checkbox-field");
            const hint = document.createElement("small");
            hint.textContent = current === "tours"
                ? "Ohne Haken zählen diese Tour und alle zugeordneten Wettbewerbe nicht zum Weltcup."
                : "Ohne Haken zählt dieser Wettbewerb nicht zu den Weltcupwertungen. Eine unabhängige Tour schließt alle ihre Wettbewerbe aus.";
            wrapper.appendChild(hint);
        }
        fields.appendChild(wrapper);
    }
    if (current === "nominations") {
        const updateTarget = () => {
            const isEvent = $("field-target").value === "event";
            $("wrapper-event").hidden = !isEvent;
            $("wrapper-tour").hidden = isEvent;
            $("field-event").disabled = !isEvent;
            $("field-event").required = isEvent;
            $("field-tour").disabled = isEvent;
            $("field-tour").required = !isEvent;
        };
        $("field-target").addEventListener("change", updateTarget);
        $("field-athlete").addEventListener("change", () => {
            const athlete = records.find((r) => r.kind === "athletes" && r.id === $("field-athlete").value);
            $("field-team").value = athlete?.data.team || "";
        });
        updateTarget();
    }
    if (item) {
        $("editor").open = true;
        $("editor").scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function changeSection() {
    const requested = location.hash.slice(1);
    current = schemas[requested] || ["overview", "live", "scoring-rules"].includes(requested) ? requested : "overview";
    $("page-title").textContent = current === "overview" ? "Deine Saison im Blick" :
        current === "live" ? "Live-Wettkampf" : current === "scoring-rules" ? "Punkte & Regeln" : schemas[current].title;
    $("page-description").textContent = current === "overview"
        ? "Plane deine Wettbewerbe, nominiere Athleten und verfolge jeden Sprung live."
        : "Alle Angaben beziehen sich auf die oben ausgewählte Saison.";
    document.querySelectorAll(".portal-nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${current}`));
    $("overview-workspace").hidden = current !== "overview";
    $("workspace").hidden = !schemas[current];
    $("live-workspace").hidden = current !== "live";
    $("rules-workspace").hidden = current !== "scoring-rules";
    if (!schemas[current]) {
        window.MSCLive?.render();
        return;
    }
    renderTable();
    renderOverview();
    buildForm();
    window.MSCNominations?.render();
}

async function refresh() {
    if (loading) return new Promise((resolve) => { refreshWaiters.push(resolve); });
    loading = true;
    const requestSeason = selectedSeason;
    try {
        if (!configured) throw new Error("Supabase-Projekt ist noch nicht konfiguriert.");
        const data = [];
        let lastId = "";
        let page;
        do {
            const after = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : "";
            const response = await fetch(`${baseUrl}/rest/v1/tour_records?select=id,kind,revision,season_id,data&order=id.asc&limit=500${after}`, {
                headers: headers(), cache: "no-store"
            });
            page = await responseJson(response);
            if (!Array.isArray(page)) throw new Error("Ungültige Antwort des zentralen Dienstes.");
            if (page.length && page[page.length - 1].id === lastId) throw new Error("Ungültige Seitennavigation des zentralen Dienstes.");
            data.push(...page);
            if (page.length) lastId = page[page.length - 1].id;
        } while (page.length === 500);
        async function fetchSeasonPages(table) {
            const result = [];
            let last = "";
            let currentPage;
            do {
                const after = last ? `&id=gt.${encodeURIComponent(last)}` : "";
                const response = await fetch(`${baseUrl}/rest/v1/${table}?select=*&season_id=eq.${encodeURIComponent(requestSeason)}&order=id.asc&limit=500${after}`, {
                    headers: headers(), cache: "no-store"
                });
                currentPage = await responseJson(response);
                if (!Array.isArray(currentPage)) throw new Error("Ungültige Saisondaten.");
                if (currentPage.length && currentPage[currentPage.length - 1].id === last) throw new Error("Ungültige Seitennavigation des zentralen Dienstes.");
                result.push(...currentPage);
                if (currentPage.length) last = currentPage[currentPage.length - 1].id;
            } while (currentPage.length === 500);
            return result;
        }
        const [seasonResponse, jumpData, ruleData] = await Promise.all([
            fetch(`${baseUrl}/rest/v1/msc_seasons?select=id,name,revision,archived_at&order=id.desc`, { headers: headers(), cache: "no-store" }),
            fetchSeasonPages("msc_jumps"),
            fetchSeasonPages("msc_rules")
        ]);
        const seasonData = await responseJson(seasonResponse);
        if (requestSeason !== selectedSeason) return;
        if (!Array.isArray(seasonData) || !Array.isArray(jumpData) || !Array.isArray(ruleData)) throw new Error("Ungültige Saisondaten.");
        if (!seasonInitialized && seasonData.length) {
            seasonInitialized = true;
            const initial = seasonData.find((season) => !season.archived_at && /^\d{4}\/\d{2}$/.test(season.id))
                || seasonData.find((season) => !season.archived_at) || seasonData[0];
            if (initial.id !== selectedSeason) { selectedSeason = initial.id; return; }
        }
        const wasOnline = online;
        const previousOptions = JSON.stringify(records.filter((r) => ["teams", "athletes", "tours", "events"].includes(r.kind)).map((r) => [r.id, r.kind, r.data.name]));
        allRecords = data;
        seasons = seasonData;
        liveJumps = jumpData;
        scoringRules = ruleData;
        records = allRecords.filter((r) => r.season_id === selectedSeason);
        renderSeasons();
        online = true;
        renderAuth();
        $("status").textContent = "Zentraler Speicher verbunden · automatische Aktualisierung alle 3 Sekunden";
        $("status").className = "notice ok";
        renderTable();
        renderOverview();
        window.MSCLive?.render();
        window.MSCNominations?.render();
        const nextOptions = JSON.stringify(records.filter((r) => ["teams", "athletes", "tours", "events"].includes(r.kind)).map((r) => [r.id, r.kind, r.data.name]));
        if (schemas[current] && (!wasOnline || previousOptions !== nextOptions) && !dirty && !editing) buildForm();
    } catch (error) {
        if (requestSeason !== selectedSeason) return;
        online = false;
        $("status").textContent = `Keine Live-Verbindung: ${error.message} Es werden keine lokalen Änderungen gespeichert.`;
        $("status").className = "notice error";
        renderTable();
        window.MSCLive?.render();
        window.MSCNominations?.render();
    } finally {
        loading = false;
        const waiting = refreshWaiters;
        refreshWaiters = [];
        if (waiting.length || requestSeason !== selectedSeason) {
            await refresh();
            waiting.forEach((resolve) => resolve());
        }
    }
}

async function write(method, payload) {
    let access;
    try {
        access = await auth.accessToken();
    } catch (error) {
        if (!auth.getSession()) {
            session = null;
            renderAuth();
        }
        throw error;
    }
    const withWorldCup = ["events", "tours"].includes(payload.kind);
    const parameters = {
        p_kind: payload.kind, p_id: payload.id || null, p_revision: payload.revision || null,
        p_data: payload.data || null, p_delete: method === "DELETE", p_season: selectedSeason
    };
    if (withWorldCup) {
        parameters.p_world_cup = payload.worldCup ?? null;
        parameters.p_rule_revision = payload.ruleRevision ?? null;
    }
    const response = await fetch(`${baseUrl}/rest/v1/rpc/${withWorldCup ? "msc_manage_record_with_worldcup" : "msc_manage_record"}`, {
        method: "POST", headers: headers(access),
        body: JSON.stringify(parameters)
    });
    await responseJson(response);
    await refresh();
}

function renderAuth() {
    $("login-link").hidden = Boolean(session);
    $("auth-user").hidden = !session;
    $("logout").hidden = !session;
    $("season-manager").hidden = !session;
    $("auth-user").textContent = session ? session.email : "";
    $("auth-note").textContent = session
        ? "Angemeldet. Die Admin-Freigabe wird beim Speichern geprüft."
        : "Öffentliche Leseansicht. Zur Bearbeitung mit einem freigeschalteten Konto anmelden.";
    $("season-state").hidden = !isArchived();
    $("season-state").textContent = isArchived() ? "Archivierte Saison: Ergebnisse und Wertungen bleiben erhalten. Zum Bearbeiten zuerst wieder öffnen." : "";
    $("season-archive").textContent = isArchived() ? "Saison zum Bearbeiten wieder öffnen" : "Ausgewählte Saison archivieren";
    $("season-archive").disabled = !online || !selectedSeasonRow();
    renderTable();
    window.MSCLive?.render();
    window.MSCNominations?.render();
}
function renderSeasons() {
    const select = $("season-select");
    const previous = select.value;
    const existing = JSON.stringify([...select.options].map((option) => [option.value, option.textContent]));
    const next = JSON.stringify(seasons.map((season) => [season.id, `${season.name}${season.archived_at ? " · Archiv" : ""}`]));
    if (existing !== next) {
        select.replaceChildren();
        for (const season of seasons) {
            const option = document.createElement("option");
            option.value = season.id;
            option.textContent = `${season.name}${season.archived_at ? " · Archiv" : ""}`;
            select.appendChild(option);
        }
    }
    select.value = seasons.some((season) => season.id === selectedSeason) ? selectedSeason : previous;
}

function renderOverview() {
    for (const kind of ["events", "tours", "athletes", "teams"]) {
        $(`overview-${kind}`).textContent = online ? records.filter((record) => record.kind === kind).length : "–";
    }
}

$("season-select").addEventListener("change", async (event) => {
    if ((dirty || window.MSCLive?.dirty() || window.MSCNominations?.dirty()) && !confirm("Ungespeicherte Eingaben verwerfen und Saison wechseln?")) {
        event.target.value = selectedSeason;
        return;
    }
    selectedSeason = event.target.value;
    editing = null;
    dirty = false;
    records = allRecords.filter((record) => record.season_id === selectedSeason);
    liveJumps = [];
    scoringRules = [];
    window.MSCLive?.reset();
    window.MSCNominations?.reset();
    $("table-search").value = "";
    $("editor").open = false;
    renderAuth();
    changeSection();
    await refresh();
});

$("season-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if ((dirty || window.MSCLive?.dirty() || window.MSCNominations?.dirty()) && !confirm("Ungespeicherte Eingaben verwerfen und neue Saison anlegen?")) return;
    event.submitter.disabled = true;
    try {
        const id = $("season-id").value.trim();
        const name = $("season-name").value.trim();
        const response = await fetch(`${baseUrl}/rest/v1/rpc/msc_create_season`, {
            method: "POST", headers: headers(await auth.accessToken()),
            body: JSON.stringify({ p_id: id, p_name: name, p_source: $("season-copy").checked ? selectedSeason : null })
        });
        await responseJson(response);
        selectedSeason = id;
        $("season-form").reset();
        editing = null;
        dirty = false;
        records = [];
        liveJumps = [];
        scoringRules = [];
        window.MSCLive?.reset();
        window.MSCNominations?.reset();
        await refresh();
        changeSection();
        message("Saison angelegt.");
    } catch (error) {
        message(`Saison nicht angelegt: ${error.message}`, true);
    } finally {
        event.submitter.disabled = false;
    }
});

$("season-archive").addEventListener("click", async (event) => {
    const season = selectedSeasonRow();
    if (!season || !session || !online) return;
    if (dirty || window.MSCLive?.dirty() || window.MSCNominations?.dirty()) {
        message("Bitte zuerst alle offenen Eingaben speichern oder verwerfen.", true);
        return;
    }
    const archive = !season.archived_at;
    if (!confirm(archive
        ? `„${season.name}“ archivieren? Berechnete Stände werden eingefroren und die Saison schreibgeschützt. Nicht ausgetragene Wettbewerbe bleiben leer.`
        : `„${season.name}“ wieder öffnen? Der eingefrorene Archivstand wird entfernt und bei erneuter Archivierung neu erstellt.`)) return;
    event.target.disabled = true;
    try {
        let snapshot = null, report = null;
        if (archive) {
            const response = await fetch(`${baseUrl}/rest/v1/rpc/msc_public_live?p_season=${encodeURIComponent(season.id)}`,
                { headers: headers(), cache: "no-store" });
            snapshot = await responseJson(response);
            report = window.MSCPublicModel.archive(snapshot);
        }
        const response = await fetch(`${baseUrl}/rest/v1/rpc/msc_archive_season`, {
            method: "POST", headers: headers(await auth.accessToken()),
            body: JSON.stringify({ p_id: season.id, p_revision: season.revision, p_archive: archive,
                p_snapshot: snapshot, p_report: report })
        });
        await responseJson(response);
        await refresh();
        message(archive ? "Saison archiviert." : "Saison wieder zur Bearbeitung geöffnet.");
    } catch (error) {
        message(`Saisonstatus nicht geändert: ${error.message}`, true);
    } finally {
        event.target.disabled = !online;
    }
});

async function restoreSession() {
    try {
        if (!auth.getSession()) return;
        const user = await auth.verifySession();
        session = { email: user.email };
    } catch (error) {
        session = null;
        message(`Anmeldung konnte nicht überprüft werden: ${error.message}`, true);
    } finally {
        renderAuth();
    }
}
$("logout").addEventListener("click", async () => {
    session = null;
    renderAuth();
    try {
        await auth.signOut();
        message("Abgemeldet.");
    } catch (error) {
        message(error.message, true);
    }
});
$("table-search").addEventListener("input", renderTable);
$("cancel").addEventListener("click", () => { buildForm(); $("editor").open = false; message(""); });
$("record-form").addEventListener("input", () => { dirty = true; });
$("record-form").addEventListener("change", () => { dirty = true; });
$("record-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = {};
    for (const [name, , type] of schemas[current].fields) {
        if (type === "worldCup") continue;
        const input = $(`field-${name}`);
        data[name] = type === "checkbox" ? input.checked : input.disabled ? "" : input.value.trim();
    }
    const button = event.submitter;
    button.disabled = true;
    try {
        await write("POST", { kind: current, ...(editing || {}), data,
            ...(["events", "tours"].includes(current) ? { worldCup: $("field-worldCup").checked } : {}) });
        buildForm();
        $("editor").open = false;
        message("Gespeichert.");
    } catch (error) {
        message(`Nicht gespeichert: ${error.message}`, true);
    } finally {
        button.disabled = false;
    }
});
async function remove(item) {
    if (!confirm("Diesen Eintrag wirklich löschen?")) return;
    try {
        await write("DELETE", { kind: item.kind, id: item.id, revision: item.revision,
            ruleRevision: recordRule(item)?.revision ?? null });
        if (editing?.id === item.id) buildForm();
        message("Eintrag gelöscht.");
    } catch (error) {
        message(`Nicht gelöscht: ${error.message}`, true);
    }
}
window.addEventListener("hashchange", () => {
    if (location.hash.slice(1) === current) return;
    if ((dirty || window.MSCLive?.dirty() || window.MSCNominations?.dirty()) && !confirm("Ungespeicherte Eingaben verwerfen und Bereich wechseln?")) {
        location.hash = current;
        return;
    }
    dirty = false;
    $("table-search").value = "";
    $("editor").open = false;
    window.MSCLive?.reset();
    window.MSCNominations?.reset();
    changeSection();
});
window.MSCAdmin = {
    state: () => ({ records, seasons, selectedSeason, liveJumps, scoringRules, session: canEdit() ? session : null,
        archived: isArchived(), online, current }),
    async request(name, payload) {
        const response = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
            method: "POST", headers: headers(await auth.accessToken()), body: JSON.stringify(payload)
        });
        const result = await responseJson(response);
        await refresh();
        return result;
    },
    refresh
};
changeSection();
restoreSession();
refresh();
setInterval(refresh, 3000);
