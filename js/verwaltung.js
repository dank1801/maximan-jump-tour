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
        title: "Touren & Sonderregeln", description: "Regeln dokumentieren; Berechnung und Auslegung erfolgen manuell.",
        fields: [["name", "Tourname", "text", true], ["rules", "Regeln und offene Entscheidungen", "textarea"]]
    },
    events: {
        title: "Wettbewerbe", description: "Einzel-, Team- und Super-Team-Wettbewerbe einer Tour zuordnen oder einzeln anlegen.",
        fields: [["name", "Wettbewerb", "text", true], ["tour", "Tour", "tours"],
            ["format", "Format", "format", true], ["hill", "Schanze / HS", "text"],
            ["date", "Datum", "date"], ["rules", "Sonderregeln", "textarea"]]
    },
    nominations: {
        title: "Nominierungen & Aufstellungen", description: "Athleten für eine Tour oder einen Wettbewerb melden; Reihenfolge und Wildcards können vermerkt werden. Die Einhaltung der Regeln ist manuell zu prüfen.",
        fields: [["athlete", "Athlet", "athletes", true], ["team", "Meldendes Team", "teams"],
            ["target", "Meldung für", "target", true], ["event", "Wettbewerb", "events"],
            ["tour", "Tour", "tours"], ["order", "Start- / Aufstellungsreihenfolge", "text"], ["note", "Hinweis, z. B. Wildcard", "textarea"]]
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
let current = "teams";
let editing = null;
let dirty = false;
let session = null;
let online = false;
let loading = false;
const auth = window.MSCAuth;
const { baseUrl, configured, headers, responseJson } = auth;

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
    if (field === "target") return value === "tour" ? "Tour" : "Wettbewerb";
    return value || "–";
}

function cell(row, value, heading = false) {
    const element = document.createElement(heading ? "th" : "td");
    element.textContent = value;
    row.appendChild(element);
}

function renderTable() {
    const schema = schemas[current];
    $("section-title").textContent = schema.title;
    $("section-description").textContent = schema.description;
    const head = document.createElement("tr");
    schema.fields.forEach(([, label]) => cell(head, label, true));
    cell(head, "Aktionen", true);
    $("table-head").replaceChildren(head);
    const body = $("table-body");
    body.replaceChildren();
    const items = records.filter((r) => r.kind === current);
    if (current === "results" || current === "standings") {
        items.sort((a, b) => (a.data.classification || a.data.event).localeCompare(b.data.classification || b.data.event) ||
            Number(a.data.rank) - Number(b.data.rank));
    }
    if (!items.length) {
        const row = document.createElement("tr");
        const empty = document.createElement("td");
        empty.colSpan = schema.fields.length + 1;
        empty.textContent = online ? "Noch keine Einträge vorhanden." : "Keine Verbindung zum Speicher.";
        row.appendChild(empty);
        body.appendChild(row);
    }
    for (const item of items) {
        const row = document.createElement("tr");
        schema.fields.forEach(([field]) => cell(row, display(field, item.data[field])));
        const actions = document.createElement("td");
        const buttons = document.createElement("div");
        buttons.className = "record-actions";
        for (const [label, action] of [["Bearbeiten", () => buildForm(item)], ["Löschen", () => remove(item)]]) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "btn-small";
            button.textContent = label;
            button.disabled = !session || !online;
            button.addEventListener("click", action);
            buttons.appendChild(button);
        }
        actions.appendChild(buttons);
        row.appendChild(actions);
        body.appendChild(row);
    }
    $("editor").hidden = !session || !online;
}

function buildForm(item = null) {
    editing = item ? { id: item.id, revision: item.revision, kind: item.kind } : null;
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
                ? records.filter((r) => r.kind === type).map((r) => [r.id, r.data.name])
                : type === "format" ? ["Einzel", "Team", "Super-Team", "Sonstiges"].map((x) => [x, x])
                    : [["event", "Wettbewerb"], ["tour", "Tour"]];
            if (!required) options.unshift(["", "–"]);
            for (const [value, text] of options) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = text;
                input.appendChild(option);
            }
        } else {
            input = document.createElement(type === "textarea" ? "textarea" : "input");
            if (input.tagName === "INPUT") input.type = type;
            if (type === "number") input.step = name === "rank" ? "1" : "any";
            if (name === "rank") input.min = "1";
        }
        input.id = `field-${name}`;
        input.name = name;
        input.required = Boolean(required);
        if (type === "checkbox") input.checked = item?.data[name] ?? false;
        else if (item) input.value = item.data[name];
        wrapper.append(caption, input);
        fields.appendChild(wrapper);
    }
    if (current === "nominations") {
        const updateTarget = () => {
            const isEvent = $("field-target").value === "event";
            $("field-event").disabled = !isEvent;
            $("field-event").required = isEvent;
            $("field-tour").disabled = isEvent;
            $("field-tour").required = !isEvent;
        };
        $("field-target").addEventListener("change", updateTarget);
        updateTarget();
    }
    if (item) $("editor").scrollIntoView({ behavior: "smooth" });
}

function changeSection() {
    const requested = location.hash.slice(1);
    current = schemas[requested] ? requested : "teams";
    document.querySelectorAll(".portal-nav a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === `#${current}`));
    renderTable();
    buildForm();
}

async function refresh() {
    if (loading) return;
    loading = true;
    try {
        if (!configured) throw new Error("Supabase-Projekt ist noch nicht konfiguriert.");
        const data = [];
        let lastId = "";
        let page;
        do {
            const after = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : "";
            const response = await fetch(`${baseUrl}/rest/v1/tour_records?select=id,kind,revision,data&order=id.asc&limit=500${after}`, {
                headers: headers(), cache: "no-store"
            });
            page = await responseJson(response);
            if (!Array.isArray(page)) throw new Error("Ungültige Antwort des zentralen Dienstes.");
            if (page.length && page[page.length - 1].id === lastId) throw new Error("Ungültige Seitennavigation des zentralen Dienstes.");
            data.push(...page);
            if (page.length) lastId = page[page.length - 1].id;
        } while (page.length === 500);
        const wasOnline = online;
        const previousOptions = JSON.stringify(records.filter((r) => ["teams", "athletes", "tours", "events"].includes(r.kind)).map((r) => [r.id, r.kind, r.data.name]));
        records = data;
        online = true;
        $("status").textContent = "Zentraler Speicher verbunden · automatische Aktualisierung alle 3 Sekunden";
        $("status").className = "notice ok";
        renderTable();
        const nextOptions = JSON.stringify(records.filter((r) => ["teams", "athletes", "tours", "events"].includes(r.kind)).map((r) => [r.id, r.kind, r.data.name]));
        if ((!wasOnline || previousOptions !== nextOptions) && !dirty && !editing) buildForm();
    } catch (error) {
        online = false;
        $("status").textContent = `Keine Live-Verbindung: ${error.message} Es werden keine lokalen Änderungen gespeichert.`;
        $("status").className = "notice error";
        renderTable();
    } finally {
        loading = false;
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
    const response = await fetch(`${baseUrl}/rest/v1/rpc/manage_tour_record`, {
        method: "POST", headers: headers(access),
        body: JSON.stringify({
            p_kind: payload.kind, p_id: payload.id || null, p_revision: payload.revision || null,
            p_data: payload.data || null, p_delete: method === "DELETE"
        })
    });
    await responseJson(response);
    await refresh();
}

function renderAuth() {
    $("login-link").hidden = Boolean(session);
    $("auth-user").hidden = !session;
    $("logout").hidden = !session;
    $("auth-user").textContent = session ? session.email : "";
    $("auth-note").textContent = session
        ? "Angemeldet. Die Admin-Freigabe wird beim Speichern geprüft."
        : "Öffentliche Leseansicht. Zur Bearbeitung mit einem freigeschalteten Konto anmelden.";
    renderTable();
}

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
$("cancel").addEventListener("click", () => { buildForm(); message(""); });
$("record-form").addEventListener("input", () => { dirty = true; });
$("record-form").addEventListener("change", () => { dirty = true; });
$("record-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = {};
    for (const [name, , type] of schemas[current].fields) {
        const input = $(`field-${name}`);
        data[name] = type === "checkbox" ? input.checked : input.disabled ? "" : input.value.trim();
    }
    const button = event.submitter;
    button.disabled = true;
    try {
        await write("POST", { kind: current, ...(editing || {}), data });
        buildForm();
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
        await write("DELETE", { kind: item.kind, id: item.id, revision: item.revision });
        if (editing?.id === item.id) buildForm();
        message("Eintrag gelöscht.");
    } catch (error) {
        message(`Nicht gelöscht: ${error.message}`, true);
    }
}
window.addEventListener("hashchange", changeSection);
changeSection();
restoreSession();
refresh();
setInterval(refresh, 3000);
