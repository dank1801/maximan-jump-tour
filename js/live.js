"use strict";

window.MSCLive = (() => {
    const $ = (id) => document.getElementById(id);
    const scoring = window.MSCScoring;
    const workflow = window.MSCWorkflow;
    let activeEvent = "";
    let selectedRuleEvent = "";
    let selectedRuleTour = "";
    let jumpEditing = null;
    let dirtyJump = false;
    const dirtyRuleForms = new Set();
    const duelChoices = new Map();
    const lotteryChoices = new Map();
    const qualificationOrders = new Map();
    let workflowDirty = false;
    let workflowVersion = null;
    let orderDraft = null;
    let orderRenderKey = "";
    let initialized = false;

    function state() { return window.MSCAdmin.state(); }
    function byKind(kind) { return state().records.filter((record) => record.kind === kind); }
    function name(id) { return state().records.find((record) => record.id === id)?.data.name || "Nicht verfügbar"; }
    function rule(scope, target = null) {
        return state().scoringRules.find((item) => item.scope === scope && item.target_id === target);
    }
    function show(id, text, error = false) {
        const node = $(id);
        node.textContent = text;
        node.className = text ? `notice ${error ? "error" : "ok"}` : "notice hidden";
    }
    function number(value, label, optional = false) {
        if (value === "" && optional) return null;
        if (value === "" || !Number.isFinite(Number(value))) throw new Error(`${label}: gültige Zahl eingeben.`);
        return Number(value);
    }
    function table(value, label, optional = false) {
        if (!value.trim() && optional) return [];
        const values = value.split(";").map((part) => number(part.trim().replace(",", "."), label));
        if (!values.length || values.some((value) => value < 0)) throw new Error(`${label}: nichtnegative Punkte eingeben.`);
        return values;
    }
    function tableText(value) { return Array.isArray(value) ? value.join("; ") : ""; }
    function fillSelect(id, rows, selected, placeholder = "Bitte auswählen") {
        const select = $(id);
        const options = [["", placeholder], ...rows];
        const current = JSON.stringify([...select.options].map((option) => [option.value, option.textContent]));
        if (current !== JSON.stringify(options)) {
            select.replaceChildren();
            for (const [value, label] of options) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = label;
                select.appendChild(option);
            }
        }
        select.value = options.some(([value]) => value === selected) ? selected : "";
    }
    function eventRows() {
        return byKind("events").sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }))
            .map((item) => [item.id, `${item.data.name} (${item.data.format}${item.data.format === "Sonstiges" ? ` · ${eventSettings(item).resultType}` : ""})`]);
    }
    function athleteRows(nominations = []) {
        const selected = new Set(nominations.map((item) => item.athlete));
        return byKind("athletes").sort((a, b) => a.data.name.localeCompare(b.data.name, "de"))
            .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)))
            .map((item) => [item.id, `${selected.has(item.id) ? "★ " : ""}${item.data.name}${item.data.team ? ` (${name(item.data.team)})` : ""}`]);
    }
    function teamRows() {
        return byKind("teams").sort((a, b) => a.data.name.localeCompare(b.data.name, "de"))
            .map((item) => [item.id, item.data.name]);
    }
    function tourRows() {
        return byKind("tours").sort((a, b) => a.data.name.localeCompare(b.data.name, "de"))
            .map((item) => [item.id, item.data.name]);
    }
    function selectedEvent(id) { return byKind("events").find((event) => event.id === id); }
    function eventRule(id) { return rule("event", id)?.data || {}; }
    function tourRule(id) { return rule("tour", id)?.data || {}; }
    function eventSettings(event) {
        const own = eventRule(event.id);
        const tour = event.data.tour ? tourRule(event.data.tour) : {};
        const worldCup = own.worldCup !== false && tour.worldCup !== false;
        const resultType = event.data.format === "Sonstiges" ? own.resultType || "Einzel" : event.data.format;
        const isTeam = ["Team", "Super-Team"].includes(resultType);
        return {
            multiplier: own.multiplier ?? 1, winnerBonus: own.winnerBonus ?? 0,
            resultType, worldCup,
            countWorldCup: worldCup && (own.countWorldCup ?? (!isTeam && event.data.format !== "Sonstiges")),
            countTeam: worldCup && (own.countTeam ?? (isTeam && tour.teamOverall !== false)),
            final: own.final ?? false, pointsTable: own.pointsTable || null,
            teamIndividualTable: own.teamIndividualTable || null,
            hill: own.hill || {}, block: own.block || "", rankingMode: own.rankingMode || "standard",
            knockoutWinners: own.knockoutWinners || {}, qualificationDecision: own.qualificationDecision || null,
            finalissimo: own.finalissimo ?? null, hillType: own.hillType || ""
        };
    }
    function jumpModel(item) {
        return { ...item.data, id: item.id, event: item.event_id, athlete: item.athlete_id,
            team: item.team_id || "", round: item.round_number, revision: item.revision };
    }
    function scores(projected = false, excludedEvent = "") {
        const seasonRule = rule("season")?.data;
        if (!seasonRule) throw new Error("Bitte zuerst die Punktetabellen für diese Saison einrichten.");
        const jumps = state().liveJumps.map(jumpModel);
        const events = byKind("events").map((record) => {
            const settings = eventSettings(record);
            const type = record.data.format;
            const defaultTable = settings.resultType === "Team" ? seasonRule.team :
                settings.resultType === "Super-Team" ? seasonRule.superTeam : seasonRule.worldCup;
            return { id: record.id, tour: record.data.tour, format: type, ...settings,
                rankingMode: settings.rankingMode,
                qualificationDecision: settings.qualificationDecision,
                final: projected ? settings.final || (record.id === activeEvent && jumps.some((jump) => jump.event === record.id)) : settings.final,
                pointsTable: settings.pointsTable || defaultTable };
        });
        const tours = byKind("tours").map((record) => {
            const config = tourRule(record.id);
            return { id: record.id, worldCup: config.worldCup !== false, individualMode: config.individualMode || "rank",
                bonusTable: config.bonusTable || [],
                momentum: config.momentum || null, mastery: config.mastery || null, power: config.power || null,
                tieDecisions: config.tieDecisions || [], teamSeries: Boolean(config.teamSeries) };
        });
        const nominations = events.flatMap((event) =>
            scoring.nominationsForEvent(state().records, state().scoringRules, event.id)
                .map((item) => ({ ...item, event: event.id })));
        const includedJumps = jumps.filter((jump) => excludedEvent
            ? jump.event !== excludedEvent && eventRule(jump.event).final === true
            : jump.event === activeEvent || eventRule(jump.event).final === true);
        return scoring.calculateStandings({ events, tours, jumps: includedJumps, nominations, season: seasonRule,
            projectedTourBonuses: projected,
            provisionalEventId: excludedEvent || (projected && !eventRule(activeEvent).final ? activeEvent : null) });
    }
    function workflowEvent(record) {
        return { ...record.data, ...eventSettings(record), id: record.id };
    }
    function workflowNominations(record) {
        return scoring.nominationsForEvent(state().records, state().scoringRules, record.id).map((entry) => {
            const original = byKind("nominations").find((item) => item.data.athlete === entry.athlete &&
                (entry.source === "event" ? item.data.target === "event" && item.data.event === record.id
                    : item.data.target === "tour" && item.data.tour === record.data.tour));
            return { ...entry, note: original?.data.note || "" };
        });
    }
    function eligibilityBasis(record) {
        return JSON.stringify({ hillType: eventSettings(record).hillType, resultType: eventSettings(record).resultType,
            nominations: workflowNominations(record)
                .map((entry) => [entry.athlete, entry.team, entry.note]).sort() });
    }
    function workflowPlan(record, stage) {
        const event = workflowEvent(record);
        const standings = scores(false, record.id);
        const team = ["Team", "Super-Team"].includes(event.resultType);
        const ranking = event.tour
            ? (team ? standings.tourTeamStandings.get(event.tour) : standings.tourStandings.get(event.tour)) || []
            : team ? standings.team : standings.individual;
        const names = Object.fromEntries(state().records.map((item) => [item.id, item.data.name || ""]));
        return workflow.plan({ event, config: eventRule(record.id).workflow || {},
            nominations: workflowNominations(record),
            jumps: state().liveJumps.map(jumpModel), stage, standings: ranking, names });
    }
    function setNextAthlete(plan) {
        if (jumpEditing || dirtyJump || !plan || plan.blocked) return;
        $("jump-athlete").value = plan.next;
        const nomination = scoring.nominationsForEvent(state().records, state().scoringRules, activeEvent)
            .find((item) => item.athlete === plan.next);
        $("jump-team").value = nomination?.team || "";
    }
    function seasonVersions() {
        const versions = (items) => items.map((item) => [item.id, item.revision])
            .sort((a, b) => a[0].localeCompare(b[0], "en"));
        return { records: versions(state().records), rules: versions(state().scoringRules),
            jumps: versions(state().liveJumps) };
    }
    function reviewCompletion(record, data) {
        const event = workflowEvent(record);
        if ((data.rankingMode || "standard") !== event.rankingMode ||
            (data.resultType || (record.data.format === "Sonstiges" ? "Einzel" : record.data.format)) !== event.resultType ||
            ["kPoint", "base", "perMeter"].some((key) => (data.hill?.[key] ?? null) !== (event.hill?.[key] ?? null))) {
            throw new Error("Geänderte Ergebnisart, K.-o.-Modus oder Schanzenwerte zuerst speichern und danach den Abschluss prüfen.");
        }
        const nominations = workflowNominations(record);
        const jumps = state().liveJumps.map(jumpModel).filter((jump) => jump.event === record.id);
        if (!jumps.some((jump) => Number(jump.round) > 0)) throw new Error("Ohne Wettkampfsprung kann kein Ergebnis freigegeben werden.");
        if (event.rankingMode === "knockout" && !scoring.knockoutResults(event, jumps, nominations).complete) {
            throw new Error("Das K.-o.-Ergebnis ist noch nicht vollständig. Bitte Qualifikation, Duelle und Finale abschließen.");
        }
        const issues = workflow.validateNominations(event, nominations);
        const config = eventRule(record.id).workflow || {};
        for (const stage of workflow.stages(event, config)) {
            const plan = workflowPlan(record, stage);
            const label = stage === 0 ? "Qualifikation" : `${stage}. Durchgang`;
            const missing = plan.order.filter((id) => !plan.done.includes(id));
            const extra = plan.done.filter((id) => !plan.order.includes(id));
            if (plan.blocked) issues.push(`${label}: Startliste oder Entscheidung noch offen.`);
            if (stage > 0 && !plan.order.length) issues.push(`${label}: keine Startliste.`);
            if (missing.length) issues.push(`${label}: ${missing.length} Sprünge fehlen.`);
            if (extra.length) issues.push(`${label}: ${extra.length} Sprünge außerhalb der Startliste.`);
            if (plan.notices.some((notice) => notice.includes("veraltet"))) issues.push(`${label}: gespeicherte Startliste ist veraltet.`);
        }
        if (eventRule(record.id).workflow?.eligibilityBasis !== eligibilityBasis(record)) {
            issues.push("Startberechtigungen und gegebenenfalls Flugfreigaben der aktuellen Meldungen wurden noch nicht bestätigt.");
        }
        const unique = [...new Set(issues)];
        const expected = seasonVersions();
        let note = "";
        if (unique.length) {
            const answer = prompt(`Abschlussprüfung:\n\n${unique.join("\n")}\n\nFür eine bewusste Freigabe trotz dieser Punkte bitte eine Begründung eingeben. Abbrechen beendet die Freigabe.`);
            if (answer === null || !answer.trim()) throw new Error("Freigabe ohne Begründung abgebrochen.");
            note = answer.trim();
        } else if (!confirm("Abschlussprüfung bestanden. Ergebnis endgültig freigeben?")) {
            throw new Error("Freigabe abgebrochen.");
        }
        return { expected, data: { ...data, final: true,
            finalReview: { warnings: unique, note, reviewedAt: new Date().toISOString() } } };
    }
    async function finalizeEvent(record, data, version) {
        const review = reviewCompletion(record, data);
        await window.MSCAdmin.request("msc_finalize_event", {
            p_id: version?.id || null, p_revision: version?.revision || null,
            p_season: state().selectedSeason, p_target: record.id,
            p_data: review.data, p_expected: review.expected
        });
    }
    function renderOrderList(plan, nominations) {
        const stage = Number($("jump-round").value);
        const editable = Boolean(state().session && state().online);
        if (!orderDraft || orderDraft.event !== activeEvent || orderDraft.stage !== stage ||
            (!orderDraft.dirty && orderDraft.basis !== plan.basis)) {
            const ordered = [...plan.order, ...nominations.map((entry) => entry.athlete).filter((id) => !plan.order.includes(id))];
            orderDraft = { event: activeEvent, stage, basis: plan.basis, dirty: false,
                version: snapshotRule("event", activeEvent),
                reason: eventRule(activeEvent).workflow?.orders?.[String(stage)]?.reason || "",
                entries: ordered.map((id) => ({ id, selected: plan.order.includes(id) })) };
            $("workflow-reason").value = orderDraft.reason;
        }
        if (!orderDraft.dirty) orderDraft.version = snapshotRule("event", activeEvent);
        $("workflow-order-note").textContent = plan.overridden
            ? `Gespeicherte manuelle Startliste${orderDraft.reason ? ` · Begründung: ${orderDraft.reason}` : ""}. Bei Änderungen der Grundlage muss sie erneut bestätigt werden.`
            : "Automatischer Vorschlag. Auswahl und Reihenfolge können hier geändert und für alle gespeichert werden.";
        $("workflow-reason-field").hidden = !editable;
        $("workflow-order-save").hidden = !editable;
        $("workflow-order-reset").hidden = !editable;
        const key = JSON.stringify([editable, orderDraft.entries, plan.done]);
        if (orderRenderKey === key) return;
        orderRenderKey = key;
        const list = $("workflow-order-list"); list.replaceChildren();
        orderDraft.entries.forEach((entry, index) => {
            const row = document.createElement("div"); row.className = "workflow-order-row";
            const label = document.createElement("label");
            const check = document.createElement("input"); check.type = "checkbox"; check.checked = entry.selected;
            check.disabled = !editable;
            check.addEventListener("change", () => { entry.selected = check.checked; orderDraft.dirty = true; });
            const text = document.createElement("span");
            text.textContent = `${name(entry.id)}${plan.done.includes(entry.id) ? " · Sprung erfasst" : ""}`;
            label.append(check, text); row.appendChild(label);
            if (editable) {
                for (const [symbol, direction] of [["↑", -1], ["↓", 1]]) {
                    const button = document.createElement("button"); button.type = "button";
                    button.className = "btn-small"; button.textContent = symbol;
                    button.setAttribute("aria-label", `${name(entry.id)} ${direction < 0 ? "nach oben" : "nach unten"}`);
                    button.disabled = index + direction < 0 || index + direction >= orderDraft.entries.length;
                    button.addEventListener("click", () => {
                        const entries = orderDraft.entries;
                        [entries[index], entries[index + direction]] = [entries[index + direction], entries[index]];
                        orderDraft.dirty = true; orderRenderKey = ""; renderOrderList(plan, nominations);
                    });
                    row.appendChild(button);
                }
            }
            list.appendChild(row);
        });
    }
    function renderWorkflow(record, nominations) {
        if (!record) return;
        const event = workflowEvent(record);
        const config = eventRule(record.id).workflow || {};
        const settings = workflow.defaults(event, config);
        const teamEvent = ["Team", "Super-Team"].includes(event.resultType);
        const editable = Boolean(state().session && state().online);
        $("workflow-form").hidden = !editable;
        $("workflow-finish").hidden = !editable || event.final;
        if (!workflowDirty) {
            $("workflow-qualification").checked = settings.qualification;
            $("workflow-qualification").disabled = event.rankingMode === "knockout" || teamEvent;
            $("workflow-rounds").value = settings.rounds;
            $("workflow-rounds").disabled = event.rankingMode === "knockout";
            $("workflow-seeded").value = settings.seeded;
            $("workflow-qualifiers").value = settings.qualifiers;
            $("workflow-finalists").value = settings.finalists;
            $("workflow-qualification-max").value = settings.qualificationMax;
            $("workflow-eligibility").checked = config.eligibilityBasis === eligibilityBasis(record);
            $("workflow-seeded").disabled = event.rankingMode === "knockout" || teamEvent;
            $("workflow-qualifiers").disabled = event.rankingMode === "knockout" || teamEvent;
            $("workflow-finalists").disabled = event.rankingMode === "knockout";
            $("workflow-qualification-max").disabled = event.rankingMode === "knockout" || teamEvent;
            $("workflow-finalists-label").textContent = teamEvent
                ? "Teams ab dem 2. Durchgang (0 = alle)" : "Plätze ab dem 2. Durchgang (0 = alle)";
            workflowVersion = snapshotRule("event", activeEvent);
        }
        const rounds = workflow.stages(event, config);
        for (const jump of state().liveJumps.filter((item) => item.event_id === record.id)) {
            if (!rounds.includes(jump.round_number)) rounds.push(jump.round_number);
        }
        rounds.sort((a, b) => a - b);
        let current = $("jump-round").value;
        if (!rounds.includes(Number(current)) || current === "") current = String(rounds[0]);
        fillSelect("jump-round", rounds.map((round) => [String(round), round === 0 ? "Qualifikation" : `${round}. Durchgang`]), current, "Durchgang wählen");
        if (!workflow.stages(event, config).includes(Number(current))) {
            $("workflow-status").textContent = "Dieser bereits erfasste Durchgang ist im aktuellen Ablauf nicht vorgesehen. Ablauf bitte überprüfen.";
            $("workflow-next").textContent = "Bestehende Sprünge bleiben erhalten.";
            return;
        }
        const plan = workflowPlan(record, Number(current));
        const source = event.tour ? "Serienrangliste" : "Weltcuprangliste";
        const messages = [`Startvorschlag: umgekehrte ${source}; Gleichstände und fehlende Platzierungen bitte prüfen.`,
            `${plan.done.filter((id) => plan.order.includes(id)).length} von ${plan.order.length} Sprüngen erfasst.`,
            ...plan.notices];
        if (config.eligibilityBasis !== eligibilityBasis(record)) {
            messages.push("Startberechtigungen und gegebenenfalls Flugfreigaben selbst prüfen und unter Ablauf bestätigen.");
        }
        if (event.final) messages.push("Wettbewerb ist als endgültig markiert. Änderungen und Wertungen sorgfältig prüfen.");
        $("workflow-status").textContent = messages.join(" ");
        $("workflow-next").textContent = plan.blocked
            ? "Startliste noch nicht automatisch festgelegt. Fehlende Entscheidungen prüfen oder Startliste manuell speichern."
            : !plan.order.length ? "Keine Startteilnehmer für diesen Durchgang. Meldungen und Ablauf bitte prüfen."
                : plan.next ? `Als Nächstes: ${name(plan.next)}` : "Für diese Startliste sind alle Sprünge erfasst.";
        renderOrderList(plan, nominations);
        setNextAthlete(plan);
    }
    function renderTieDecisions(result) {
        const node = $("live-decisions"); node.replaceChildren();
        if (!result.pendingTies.length) return;
        const heading = document.createElement("h4"); heading.textContent = "Offene Losentscheide"; node.appendChild(heading);
        for (const tie of result.pendingTies) {
            const area = document.createElement("div"); area.className = "live-card";
            const title = document.createElement("p");
            title.textContent = `${tie.label === "Weltcup" ? "Weltcup" : name(tie.label)}${tie.type === "power" ? " · Pünki Power" : ""}: ${tie.members.map(name).join(", ")} – ${tie.type === "power" ? "Sieger" : "Reihenfolge"} des durchgeführten Losentscheids eintragen.`;
            area.appendChild(title);
            if (state().session && state().online) {
                const key = `${tie.type}:${tie.label}:${tie.members.join(",")}`;
                const fieldCount = tie.type === "power" ? 1 : tie.members.length;
                const selected = lotteryChoices.get(key) || Array(fieldCount).fill("");
                const fields = [];
                Array.from({ length: fieldCount }).forEach((_, index) => {
                    const select = document.createElement("select");
                    for (const [value, text] of [["", `Platz ${index + 1} wählen`], ...tie.members.map((id) => [id, name(id)])]) {
                        const option = document.createElement("option"); option.value = value; option.textContent = text; select.appendChild(option);
                    }
                    select.value = selected[index];
                    select.addEventListener("change", () => {
                        const values = fields.map((field) => field.value);
                        lotteryChoices.set(key, values);
                    });
                    fields.push(select); area.appendChild(select);
                });
                const button = document.createElement("button"); button.type = "button"; button.className = "btn-small"; button.textContent = "Losentscheid speichern";
                const scope = tie.label === "Weltcup" ? "season" : "tour";
                const target = scope === "season" ? null : tie.label;
                const version = snapshotRule(scope, target);
                button.addEventListener("click", async () => {
                    const order = fields.map((field) => field.value);
                    if (order.some((id) => !id) || new Set(order).size !== fieldCount) {
                        show("live-message", "Bitte die Plätze im Losentscheid eindeutig auswählen.", true); return;
                    }
                    button.disabled = true;
                    try {
                        const data = rule(scope, target)?.data || {};
                        const decisions = (data.tieDecisions || []).filter((item) =>
                            JSON.stringify(item.basis?.members) !== JSON.stringify(tie.members));
                        const nextData = tie.type === "power"
                            ? { ...data, power: { ...data.power, decision: { basis: tie.basis, winner: order[0] } } }
                            : { ...data, tieDecisions: [...decisions, { basis: tie.basis, order }] };
                        await window.MSCAdmin.request("msc_manage_rule", {
                            p_id: version?.id || null, p_revision: version?.revision || null,
                            p_season: state().selectedSeason, p_scope: scope, p_target: target,
                            p_data: nextData, p_delete: false
                        });
                        lotteryChoices.delete(key);
                        renderLive();
                    } catch (error) { show("live-message", `Losentscheid nicht gespeichert: ${error.message}`, true); }
                    finally { button.disabled = false; }
                });
                area.appendChild(button);
            }
            node.appendChild(area);
        }
    }
    function renderDuels(event, result) {
        const node = $("live-duels"); node.replaceChildren();
        if (!event || eventSettings(event).rankingMode !== "knockout") return;
        const heading = document.createElement("h4"); heading.textContent = "K.-o.-Duelle"; node.appendChild(heading);
        const info = document.createElement("p");
        info.textContent = "30 Gemeldete springen die Qualifikation. Die besten 20 erhalten umgekehrte Startnummern: Duelle 11–10, 12–9 bis 20–1. Die zehn Sieger springen den zweiten Durchgang. Finalisten werden vor Ausgeschiedenen nach den erzielten K.-o.-Punkten sortiert.";
        node.appendChild(info);
        const qualificationNode = $("live-qualification"); qualificationNode.replaceChildren();
        if (result?.qualification?.length) {
            const qHeading = document.createElement("h4"); qHeading.textContent = "Qualifikation (30 → 20)"; qualificationNode.appendChild(qHeading);
            const tableWrap = document.createElement("div"); tableWrap.className = "table-wrap";
            const tableElement = document.createElement("table"); tableElement.className = "panel-table";
            const header = document.createElement("tr");
            for (const text of ["Quali-Rang", "Athlet", "Punkte", "Status"]) {
                const th = document.createElement("th"); th.textContent = text; header.appendChild(th);
            }
            const thead = document.createElement("thead"); thead.appendChild(header); tableElement.appendChild(thead);
            const tbody = document.createElement("tbody");
            result.qualification.forEach((entry) => {
                const row = document.createElement("tr");
                for (const text of [entry.rank, name(entry.id), entry.points,
                    result.advancing.includes(entry.id) ? "K.-o. qualifiziert" : "–"]) {
                    const cell = document.createElement("td"); cell.textContent = String(text); row.appendChild(cell);
                }
                tbody.appendChild(row);
            });
            tableElement.appendChild(tbody); tableWrap.appendChild(tableElement); qualificationNode.appendChild(tableWrap);
        }
        if (result?.needsQualificationDecision && result.qualificationBasis && state().session && state().online) {
            const note = document.createElement("p");
            note.textContent = "Gleichstand im Bereich der besten 20. Der Veranstalter muss die tatsächliche Entscheidung dokumentieren und die 20 Springer in Qualifikationsreihenfolge festlegen.";
            qualificationNode.appendChild(note);
            const key = event.id;
            const selected = qualificationOrders.get(key) || eventSettings(event).qualificationDecision?.order || [];
            const fields = [];
            for (let index = 0; index < 20; index++) {
                const select = document.createElement("select");
                for (const [value, text] of [["", `Quali-Platz ${index + 1} wählen`],
                    ...result.eligible.map((id) => [id, `${name(id)} (${result.qualification.find((entry) => entry.id === id)?.points ?? ""})`])]) {
                    const option = document.createElement("option"); option.value = value; option.textContent = text; select.appendChild(option);
                }
                select.value = selected[index] || "";
                select.addEventListener("change", () => qualificationOrders.set(key, fields.map((field) => field.value)));
                fields.push(select); qualificationNode.appendChild(select);
            }
            const save = document.createElement("button"); save.type = "button"; save.className = "btn-small"; save.textContent = "Qualifikationsentscheidung speichern";
            const version = snapshotRule("event", event.id);
            save.addEventListener("click", async () => {
                const order = fields.map((field) => field.value);
                if (order.some((id) => !id) || new Set(order).size !== 20 ||
                    !result.mandatory.every((id) => order.includes(id))) {
                    show("live-message", "Bitte 20 unterschiedliche Qualifizierte festlegen und alle eindeutig oberhalb des Schnitts berücksichtigen.", true); return;
                }
                save.disabled = true;
                try {
                    await window.MSCAdmin.request("msc_manage_rule", {
                        p_id: version?.id || null, p_revision: version?.revision || null,
                        p_season: state().selectedSeason, p_scope: "event", p_target: event.id,
                        p_data: { ...eventRule(event.id), qualificationDecision: { basis: result.qualificationBasis, order } },
                        p_delete: false
                    });
                    qualificationOrders.delete(key); renderLive();
                } catch (error) { show("live-message", `Qualifikationsentscheidung nicht gespeichert: ${error.message}`, true); }
                finally { save.disabled = false; }
            });
            qualificationNode.appendChild(save);
        } else if (result?.needsQualificationDecision && result.qualificationBasis) {
            const note = document.createElement("p"); note.textContent = "Gleichstand im Bereich der besten 20: Entscheidung des Veranstalters erforderlich.";
            qualificationNode.appendChild(note);
        }
        if (!result?.duels.length) return;
        for (const duel of result.duels) {
            const row = document.createElement("div"); row.className = "form-actions";
            const label = document.createElement("span");
            label.textContent = `${duel.seeds[0]} ${name(duel.athletes[0])} – ${duel.seeds[1]} ${name(duel.athletes[1])}: ${duel.winner ? `weiter: ${name(duel.winner)}` : "offen"}`;
            row.appendChild(label);
            if (duel.tied && state().session && state().online) {
                const select = document.createElement("select");
                for (const [value, text] of [["", "Entscheidung auswählen"], ...duel.athletes.map((id) => [id, name(id)])]) {
                    const option = document.createElement("option"); option.value = value; option.textContent = text; select.appendChild(option);
                }
                const key = `${event.id}:${duel.seeds[0]}`;
                select.value = duelChoices.get(key) ?? (duel.winner || "");
                select.addEventListener("change", () => { duelChoices.set(key, select.value); });
                const button = document.createElement("button"); button.type = "button"; button.className = "btn-small"; button.textContent = "Entscheidung speichern";
                const version = snapshotRule("event", event.id);
                button.addEventListener("click", async () => {
                    if (!duel.athletes.includes(select.value)) { show("live-message", "Bitte den Sieger des Duells auswählen.", true); return; }
                    button.disabled = true;
                    try {
                        const data = eventRule(event.id);
                        await window.MSCAdmin.request("msc_manage_rule", {
                            p_id: version?.id || null, p_revision: version?.revision || null,
                            p_season: state().selectedSeason, p_scope: "event", p_target: event.id,
                            p_data: { ...data, knockoutWinners: { ...data.knockoutWinners,
                                [duel.seeds[0]]: { winner: select.value, basis: duel.basis } } },
                            p_delete: false
                        });
                        duelChoices.delete(key);
                        renderLive();
                    } catch (error) { show("live-message", `Entscheidung nicht gespeichert: ${error.message}`, true); }
                    finally { button.disabled = false; }
                });
                row.append(select, button);
            }
            node.appendChild(row);
        }
    }
    function rankingTable(node, rows, label) {
        node.replaceChildren();
        if (!rows.length) { node.textContent = "Noch keine Sprünge oder Wertungspunkte vorhanden."; return; }
        const wrap = document.createElement("div");
        wrap.className = "table-wrap";
        const tableElement = document.createElement("table");
        tableElement.className = "panel-table";
        const head = document.createElement("thead");
        const header = document.createElement("tr");
        for (const text of ["Rang", label, "Punkte"]) {
            const th = document.createElement("th"); th.textContent = text; header.appendChild(th);
        }
        head.appendChild(header); tableElement.appendChild(head);
        const body = document.createElement("tbody");
        for (const row of rows) {
            const tr = document.createElement("tr");
            for (const text of [row.rank, name(row.id), row.points]) {
                const td = document.createElement("td"); td.textContent = String(text); tr.appendChild(td);
            }
            body.appendChild(tr);
        }
        tableElement.appendChild(body); wrap.appendChild(tableElement); node.appendChild(wrap);
    }
    function displayScores() {
        const nodes = ["live-ranking", "live-worldcup", "live-team", "live-tours", "live-blocks"];
        try {
            const actual = scores(false);
            const projected = scores(true);
            renderTieDecisions(actual);
            const event = activeEvent && actual.results.get(activeEvent);
            const competition = selectedEvent(activeEvent);
            $("live-ranking-title").textContent = event && eventSettings(competition).rankingMode === "knockout" && !event.complete
                ? "Roh-Punktestand (K.-o.-Ergebnis noch offen)" : "Live-Ergebnis";
            rankingTable($("live-ranking"), event?.entries || [], "Athlet / Team");
            renderDuels(competition, event);
            if (competition && eventSettings(competition).rankingMode !== "knockout") {
                const qualification = scoring.eventResults(workflowEvent(competition),
                    state().liveJumps.map(jumpModel).filter((jump) => Number(jump.round) === 0));
                const node = $("live-qualification"); node.replaceChildren();
                if (qualification.entries.length) {
                    const heading = document.createElement("h4"); heading.textContent = "Qualifikation";
                    const table = document.createElement("div");
                    rankingTable(table, qualification.entries, "Athlet");
                    node.append(heading, table);
                }
            }
            rankingTable($("live-worldcup"), projected.individual, "Athlet");
            rankingTable($("live-team"), projected.team, "Team");
            const blocksNode = $("live-blocks"); blocksNode.replaceChildren();
            for (const [label, standings] of projected.blockStandings) {
                const card = document.createElement("div"); card.className = "live-card";
                const heading = document.createElement("h4"); heading.textContent = label; card.appendChild(heading);
                for (const [title, rows, type] of [["Einzel", standings.individual, "Athlet"], ["Team", standings.team, "Team"]]) {
                    if (!rows.length) continue;
                    const subheading = document.createElement("h5"); subheading.textContent = title; card.appendChild(subheading);
                    const body = document.createElement("div"); rankingTable(body, rows, type); card.appendChild(body);
                }
                blocksNode.appendChild(card);
            }
            if (!projected.blockStandings.size) blocksNode.textContent = "Noch keine Blöcke in den Wettbewerbsregeln angelegt.";
            const toursNode = $("live-tours"); toursNode.replaceChildren();
            for (const tour of byKind("tours")) {
                const card = document.createElement("div"); card.className = "live-card";
                const heading = document.createElement("h4"); heading.textContent = tour.data.name; card.appendChild(heading);
                const body = document.createElement("div");
                rankingTable(body, projected.tourStandings.get(tour.id) || [], "Athlet");
                card.appendChild(body);
                if (tourRule(tour.id).teamSeries) {
                    const teamHeading = document.createElement("h5"); teamHeading.textContent = "Teamwertung"; card.appendChild(teamHeading);
                    const teamBody = document.createElement("div");
                    rankingTable(teamBody, projected.tourTeamStandings.get(tour.id) || [], "Team");
                    card.appendChild(teamBody);
                }
                toursNode.appendChild(card);
            }
            if (!byKind("tours").length) toursNode.textContent = "Keine Touren in dieser Saison.";
            const warnings = [...new Set([...actual.warnings, ...projected.warnings])].map((warning) => {
                const separator = warning.indexOf(":");
                const record = separator > 0 ? state().records.find((item) => item.id === warning.slice(0, separator)) : null;
                return record ? `${record.data.name}${warning.slice(separator)}` : warning;
            });
            if (state().liveJumps.length) warnings.push("Bei unterschiedlichen absolvierten Durchgängen und Teamgrößen ist die Reihenfolge nur ein Zwischenstand.");
            if (state().liveJumps.some((jump) => jump.event_id !== activeEvent && eventRule(jump.event_id).final !== true)) {
                warnings.push("Andere noch nicht endgültige Wettbewerbe sind in dieser Hochrechnung nicht enthalten.");
            }
            if (byKind("results").length) warnings.push("Manuell erfasste Altdaten werden nicht automatisch in diese Sprungwertung übernommen.");
            show("live-message", ["Hochrechnung einschließlich möglicher Serienboni: Sie zeigt, wie die Wertung anhand der bisher erfassten Sprünge stünde. Offene Wettbewerbe, Bedingungen und Boni bleiben vorläufig.", ...warnings].join(" "), warnings.length > 0);
        } catch (error) {
            nodes.forEach((id) => { $(id).textContent = "Wertung nicht verfügbar."; });
            $("live-duels").replaceChildren();
            $("live-qualification").replaceChildren();
            $("live-decisions").replaceChildren();
            show("live-message", `Wertung nicht berechnet: ${error.message}`, true);
        }
    }
    function jumpData() {
        const mode = $("jump-mode").value;
        return {
            mode,
            points: number($("jump-points").value, "Sprungpunkte", true),
            distance: number($("jump-distance").value, "Weite", true),
            marks: mode === "components" ? table($("jump-marks").value, "Haltungsnoten") : null,
            wind: mode === "components" ? number($("jump-wind").value, "Windkompensation") : null,
            gate: mode === "components" ? number($("jump-gate").value, "Gatekompensation") : null
        };
    }
    function updateJumpFields() {
        const components = $("jump-mode").value === "components";
        $("jump-points-field").hidden = components;
        $("jump-points").required = !components;
        for (const field of ["marks", "wind", "gate"]) {
            $(`jump-${field}-field`).hidden = !components;
            $(`jump-${field}`).required = components;
        }
        $("jump-distance").required = components;
        const event = selectedEvent(activeEvent);
        const settings = event && eventSettings(event);
        const isTeam = settings && ["Team", "Super-Team"].includes(settings.resultType);
        $("jump-round-label").textContent = "Durchgang";
        $("jump-team-field").hidden = !isTeam;
        $("jump-team").required = Boolean(isTeam);
        try {
            const points = scoring.jumpPoints(jumpData(), settings?.hill || null);
            $("jump-preview").textContent = `Berechnete Sprungpunkte: ${points}`;
        } catch (error) {
            $("jump-preview").textContent = components ? `Noch nicht berechenbar: ${error.message}` : "";
        }
    }
    function resetJump() {
        jumpEditing = null; dirtyJump = false;
        $("jump-form").reset();
        $("jump-athlete").value = "";
        $("jump-team").value = "";
        updateJumpFields();
    }
    function renderJumps() {
        const body = $("jump-list"); body.replaceChildren();
        const event = selectedEvent(activeEvent);
        const jumps = state().liveJumps.filter((item) => item.event_id === activeEvent)
            .sort((a, b) => a.round_number - b.round_number || name(a.athlete_id).localeCompare(name(b.athlete_id), "de"));
        for (const item of jumps) {
            const row = document.createElement("tr");
            let points;
            try { points = scoring.jumpPoints(jumpModel(item), eventSettings(event).hill); }
            catch { points = "Nicht berechenbar"; }
            for (const value of [name(item.athlete_id), item.team_id ? name(item.team_id) : "–",
                item.round_number === 0 ? "Qualifikation" : item.round_number, item.data.distance ?? "–", points]) {
                const cell = document.createElement("td"); cell.textContent = String(value); row.appendChild(cell);
            }
            const cell = document.createElement("td");
            if (state().session && state().online) {
                const edit = document.createElement("button"); edit.type = "button"; edit.className = "btn-small"; edit.textContent = "Bearbeiten";
                edit.addEventListener("click", () => editJump(item));
                const remove = document.createElement("button"); remove.type = "button"; remove.className = "btn-small"; remove.textContent = "Löschen";
                remove.addEventListener("click", () => removeJump(item)); cell.append(edit, remove);
            }
            row.appendChild(cell); body.appendChild(row);
        }
        if (!jumps.length) {
            const row = document.createElement("tr"), cell = document.createElement("td");
            cell.colSpan = 6; cell.textContent = "Noch keine Sprünge erfasst."; row.appendChild(cell); body.appendChild(row);
        }
    }
    function editJump(item) {
        jumpEditing = { id: item.id, revision: item.revision };
        $("jump-athlete").value = item.athlete_id;
        $("jump-team").value = item.team_id || "";
        $("jump-round").value = item.round_number;
        $("jump-mode").value = item.data.mode;
        $("jump-points").value = item.data.points ?? "";
        $("jump-distance").value = item.data.distance ?? "";
        $("jump-marks").value = tableText(item.data.marks);
        $("jump-wind").value = item.data.wind ?? "";
        $("jump-gate").value = item.data.gate ?? "";
        dirtyJump = true;
        updateJumpFields();
        $("jump-form").scrollIntoView({ behavior: "smooth" });
    }
    async function removeJump(item) {
        if (!confirm("Diesen Sprung wirklich löschen?")) return;
        try {
            await window.MSCAdmin.request("msc_manage_jump", { p_id: item.id, p_revision: item.revision,
                p_season: state().selectedSeason, p_event: item.event_id, p_athlete: item.athlete_id,
                p_team: item.team_id, p_round: item.round_number, p_data: null, p_delete: true });
            if (jumpEditing?.id === item.id) resetJump();
            render();
        } catch (error) { show("live-message", `Sprung nicht gelöscht: ${error.message}`, true); }
    }
    function renderLive() {
        fillSelect("live-event", eventRows(), activeEvent, "Wettbewerb auswählen");
        activeEvent = $("live-event").value;
        $("live-content").hidden = !activeEvent;
        $("live-login-hint").hidden = Boolean(state().session);
        $("live-login-hint").textContent = state().archived
            ? "Archivierte Saison: Zum Bearbeiten zuerst wieder öffnen."
            : "Zum Erfassen von Sprüngen oben über „MSC-Anmeldung“ anmelden. Die Ranglisten sind öffentlich sichtbar.";
        const nominations = scoring.nominationsForEvent(state().records, state().scoringRules, activeEvent);
        $("live-nominations").textContent = activeEvent
            ? `${nominations.length} gemeldete Athleten (★); direkte Wettbewerbsmeldungen und automatische Tourmeldungen werden berücksichtigt.`
            : "";
        const competition = selectedEvent(activeEvent);
        if (competition && !eventSettings(competition).worldCup) {
            $("live-nominations").textContent += " Dieser Wettbewerb zählt nicht zum Weltcup.";
        }
        fillSelect("jump-athlete", athleteRows(nominations), $("jump-athlete").value, "Athlet auswählen");
        fillSelect("jump-team", teamRows(), $("jump-team").value, "Team auswählen");
        $("live-entry").hidden = !state().session || !state().online || !activeEvent;
        try { renderWorkflow(competition, nominations); }
        catch (error) {
            $("workflow-status").textContent = `Wettkampfablauf nicht verfügbar: ${error.message}`;
            $("workflow-next").textContent = "Bitte die Einstellungen und Punktetabellen prüfen.";
        }
        updateJumpFields();
        renderJumps();
        displayScores();
        if (!activeEvent) show("live-message", "");
    }
    let ruleVersions = { season: null, event: null, tour: null };
    function snapshotRule(scope, target = null) {
        const found = rule(scope, target);
        return found ? { id: found.id, revision: found.revision } : null;
    }
    function loadSeasonRules() {
        const data = rule("season")?.data || {};
        $("rules-worldcup").value = tableText(data.worldCup);
        $("rules-team").value = tableText(data.team);
        $("rules-super").value = tableText(data.superTeam);
        $("rules-team-individual").value = tableText(data.teamIndividual || scoring.TEAM_INDIVIDUAL_POINTS);
        ruleVersions.season = snapshotRule("season");
    }
    function loadEventRules() {
        const event = selectedEvent(selectedRuleEvent);
        const config = event ? eventSettings(event) : { multiplier: 1, winnerBonus: 0, hill: {} };
        $("rules-result-type-field").hidden = !event || event.data.format !== "Sonstiges";
        $("rules-result-type").value = config.resultType || "Einzel";
        $("rules-multiplier").value = config.multiplier;
        $("rules-winner").value = config.winnerBonus;
        $("rules-block").value = config.block || "";
        $("rules-ranking-mode").value = config.rankingMode || "standard";
        $("rules-finalissimo").value = config.finalissimo === null || config.finalissimo === undefined
            ? "" : config.finalissimo ? "yes" : "no";
        $("rules-hill-type").value = config.hillType || "";
        $("rules-table").value = tableText(config.pointsTable);
        $("rules-team-individual-table").value = tableText(config.teamIndividualTable);
        $("rules-k").value = config.hill.kPoint ?? "";
        $("rules-base").value = config.hill.base ?? "";
        $("rules-meter").value = config.hill.perMeter ?? "";
        $("rules-final").checked = Boolean(config.final);
        const own = event ? eventRule(event.id) : {};
        const isTeam = ["Team", "Super-Team"].includes(config.resultType);
        $("rules-worldcup-count-field").hidden = isTeam;
        $("rules-worldcup-count").checked = own.countWorldCup ?? (!isTeam && event?.data.format !== "Sonstiges");
        $("rules-team-count").checked = own.countTeam ?? (isTeam && (!event?.data.tour || tourRule(event.data.tour).teamOverall !== false));
        ruleVersions.event = snapshotRule("event", selectedRuleEvent);
    }
    function loadTourRules() {
        const config = tourRule(selectedRuleTour);
        $("tour-individual-mode").value = config.individualMode || "rank";
        $("tour-nominations").value = config.nominationMode || "manual";
        $("tour-bonus-table").value = tableText(config.bonusTable);
        const events = byKind("events").filter((event) => event.data.tour === selectedRuleTour)
            .sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }))
            .map((event) => [event.id, event.data.name]);
        fillSelect("tour-momentum-event", events, config.momentum?.event || "", "Kein Finalbonus");
        $("tour-momentum-points").value = config.momentum?.points ?? "";
        $("tour-mastery-rank").value = config.mastery?.rank ?? "";
        $("tour-mastery-points").value = config.mastery?.points ?? "";
        $("tour-power-points").value = config.power?.points ?? "";
        $("tour-power-series").checked = Boolean(config.power?.series);
        $("tour-power-worldcup").checked = Boolean(config.power?.worldCup);
        $("tour-team-overall").checked = config.teamOverall !== false;
        $("tour-team-series").checked = Boolean(config.teamSeries);
        ruleVersions.tour = snapshotRule("tour", selectedRuleTour);
    }
    function renderRules() {
        $("rules-editor").hidden = !state().session || !state().online;
        $("rules-public-note").hidden = Boolean(state().session);
        $("rules-public-note").textContent = state().archived ? "Archivierte Saison: Zum Bearbeiten zuerst wieder öffnen." : "Zum Bearbeiten der Regeln anmelden.";
        fillSelect("rules-event", eventRows(), selectedRuleEvent, "Wettbewerb auswählen");
        fillSelect("rules-tour", tourRows(), selectedRuleTour, "Tour auswählen");
        if (!dirtyRuleForms.has("season-rules-form")) loadSeasonRules();
        if (!dirtyRuleForms.has("event-rules-form")) loadEventRules();
        if (!dirtyRuleForms.has("tour-rules-form")) loadTourRules();
    }
    async function saveRule(scope, target, data) {
        const version = ruleVersions[scope];
        await window.MSCAdmin.request("msc_manage_rule", {
            p_id: version?.id || null, p_revision: version?.revision || null,
            p_season: state().selectedSeason, p_scope: scope, p_target: target,
            p_data: data, p_delete: false
        });
        dirtyRuleForms.delete({ season: "season-rules-form", event: "event-rules-form", tour: "tour-rules-form" }[scope]);
        renderRules();
        show("rules-message", "Regel gespeichert. Wertungen werden neu berechnet.");
    }
    function requiredPair(first, second, label) {
        const a = first !== "", b = second !== "";
        if (a !== b) throw new Error(`${label}: Beide Angaben sind erforderlich.`);
        return a;
    }
    function render() {
        if (!initialized) return;
        if (state().current === "live") renderLive();
        if (state().current === "scoring-rules") renderRules();
    }
    function reset() {
        activeEvent = ""; selectedRuleEvent = ""; selectedRuleTour = "";
        jumpEditing = null; dirtyJump = false; dirtyRuleForms.clear(); duelChoices.clear(); lotteryChoices.clear(); qualificationOrders.clear();
        workflowDirty = false; workflowVersion = null; orderDraft = null; orderRenderKey = "";
        ruleVersions = { season: null, event: null, tour: null };
        $("jump-form").reset();
        show("live-message", "");
        show("rules-message", "");
    }
    function ruleSelection(id, form, current, set, load) {
        $(id).addEventListener("change", (event) => {
            if (dirtyRuleForms.has(form) && !confirm("Ungespeicherte Regeln verwerfen?")) {
                event.target.value = current();
                return;
            }
            dirtyRuleForms.delete(form);
            set(event.target.value);
            load();
        });
    }
    function initialize() {
        initialized = true;
        $("live-event").addEventListener("change", (event) => {
            if ((dirtyJump || workflowDirty || orderDraft?.dirty || duelChoices.size || lotteryChoices.size || qualificationOrders.size) && !confirm("Ungespeicherte Eingaben verwerfen?")) {
                event.target.value = activeEvent; return;
            }
            activeEvent = event.target.value;
            duelChoices.clear();
            lotteryChoices.clear();
            qualificationOrders.clear();
            workflowDirty = false; orderDraft = null; orderRenderKey = "";
            resetJump(); renderLive();
        });
        $("workflow-form").addEventListener("input", () => { workflowDirty = true; });
        $("workflow-form").addEventListener("change", () => { workflowDirty = true; });
        $("workflow-reason").addEventListener("input", (event) => {
            if (orderDraft) { orderDraft.reason = event.target.value; orderDraft.dirty = true; }
        });
        $("workflow-form").addEventListener("submit", async (event) => {
            event.preventDefault();
            event.submitter.disabled = true;
            try {
                const record = selectedEvent(activeEvent);
                if (!record) throw new Error("Bitte zuerst einen Wettbewerb auswählen.");
                const current = eventRule(activeEvent).workflow || {};
                const next = { ...current, qualification: $("workflow-qualification").checked,
                    rounds: number($("workflow-rounds").value, "Durchgänge"),
                    seeded: number($("workflow-seeded").value, "Gesetzte Springer"),
                    qualifiers: number($("workflow-qualifiers").value, "Qualifikationsplätze"),
                    finalists: number($("workflow-finalists").value, "Finalplätze"),
                    qualificationMax: number($("workflow-qualification-max").value, "Qualifikationsstartplätze") };
                if ($("workflow-eligibility").checked) next.eligibilityBasis = eligibilityBasis(record);
                else delete next.eligibilityBasis;
                workflow.stages(workflowEvent(record), next);
                await window.MSCAdmin.request("msc_manage_rule", {
                    p_id: workflowVersion?.id || null, p_revision: workflowVersion?.revision || null,
                    p_season: state().selectedSeason, p_scope: "event", p_target: record.id,
                    p_data: { ...eventRule(record.id), workflow: next }, p_delete: false
                });
                workflowDirty = false; orderDraft = null; orderRenderKey = ""; renderLive();
                show("live-message", "Wettkampfablauf gespeichert. Startlisten bitte überprüfen.");
            } catch (error) { show("live-message", `Ablauf nicht gespeichert: ${error.message}`, true); }
            finally { event.submitter.disabled = false; }
        });
        async function saveOrder(reset) {
            const record = selectedEvent(activeEvent);
            if (!record || !orderDraft) throw new Error("Bitte zuerst Wettbewerb und Durchgang auswählen.");
            const plan = workflowPlan(record, orderDraft.stage);
            if (plan.basis !== orderDraft.basis) throw new Error("Die Grundlage hat sich geändert. Bitte Durchgang neu auswählen und Startliste erneut prüfen.");
            const ids = orderDraft.entries.filter((entry) => entry.selected).map((entry) => entry.id);
            if (!reset && !ids.length) throw new Error("Bitte mindestens einen Athleten auswählen.");
            const reason = orderDraft.reason.trim();
            if (!reset && !reason) throw new Error("Bitte die manuelle Änderung der Startliste begründen.");
            if (!reset && eventSettings(record).rankingMode === "knockout" && orderDraft.stage > 0) {
                if (plan.blocked || ids.length !== plan.order.length || ids.some((id) => !plan.order.includes(id))) {
                    throw new Error("Beim Mädzn-K.-o. müssen zuerst Qualifikation und Duelle entschieden werden; die qualifizierten Springer dürfen nur umgeordnet werden.");
                }
            }
            const config = eventRule(record.id).workflow || {};
            const orders = { ...config.orders };
            if (reset) delete orders[String(orderDraft.stage)];
            else orders[String(orderDraft.stage)] = { basis: plan.basis, order: ids, reason };
            await window.MSCAdmin.request("msc_manage_rule", {
                p_id: orderDraft.version?.id || null, p_revision: orderDraft.version?.revision || null,
                p_season: state().selectedSeason, p_scope: "event", p_target: record.id,
                p_data: { ...eventRule(record.id), workflow: { ...config, orders } }, p_delete: false
            });
            orderDraft = null; orderRenderKey = ""; renderLive();
        }
        for (const [id, reset] of [["workflow-order-save", false], ["workflow-order-reset", true]]) {
            $(id).addEventListener("click", async (event) => {
                event.target.disabled = true;
                try { await saveOrder(reset); show("live-message", reset ? "Automatischer Startvorschlag wiederhergestellt." : "Startliste gespeichert."); }
                catch (error) { show("live-message", `Startliste nicht gespeichert: ${error.message}`, true); }
                finally { event.target.disabled = false; }
            });
        }
        $("jump-round").addEventListener("change", (event) => {
            if ((orderDraft?.dirty || dirtyJump) && !confirm("Ungespeicherte Startliste oder Sprungeingabe verwerfen?")) {
                event.target.value = orderDraft ? String(orderDraft.stage) : ""; return;
            }
            const stage = event.target.value, mode = $("jump-mode").value;
            orderDraft = null; orderRenderKey = "";
            resetJump();
            $("jump-round").value = stage; $("jump-mode").value = mode; renderLive();
        });
        $("workflow-finish").addEventListener("click", async (event) => {
            event.target.disabled = true;
            try {
                if (dirtyJump || workflowDirty || orderDraft?.dirty) throw new Error("Bitte zuerst alle offenen Eingaben speichern oder verwerfen.");
                const record = selectedEvent(activeEvent);
                if (!record) throw new Error("Bitte einen Wettbewerb auswählen.");
                await finalizeEvent(record, { ...eventRule(record.id), final: true }, snapshotRule("event", record.id));
                renderLive(); show("live-message", "Ergebnis freigegeben. Für Korrekturen den Wettbewerb unter „Punkte & Regeln“ wieder öffnen.");
            } catch (error) { show("live-message", `Ergebnis nicht freigegeben: ${error.message}`, true); }
            finally { event.target.disabled = false; }
        });
        $("jump-mode").addEventListener("change", updateJumpFields);
        $("jump-form").addEventListener("input", () => { dirtyJump = true; updateJumpFields(); });
        $("jump-form").addEventListener("change", () => { dirtyJump = true; updateJumpFields(); });
        $("jump-athlete").addEventListener("change", () => {
            const athlete = byKind("athletes").find((item) => item.id === $("jump-athlete").value);
            const nomination = scoring.nominationsForEvent(state().records, state().scoringRules, activeEvent)
                .find((item) => item.athlete === $("jump-athlete").value);
            $("jump-team").value = nomination?.team || athlete?.data.team || "";
        });
        $("jump-cancel").addEventListener("click", resetJump);
        $("jump-form").addEventListener("submit", async (event) => {
            event.preventDefault();
            const button = event.submitter;
            button.disabled = true;
            try {
                const competition = selectedEvent(activeEvent);
                if (!competition) throw new Error("Bitte einen Wettbewerb auswählen.");
                const settings = eventSettings(competition);
                if (settings.rankingMode === "knockout" && settings.resultType !== "Einzel") {
                    throw new Error("Das Mädzn-K.-o. ist nur für Einzelwettbewerbe verfügbar.");
                }
                const data = jumpData();
                scoring.jumpPoints(data, settings.hill);
                await window.MSCAdmin.request("msc_manage_jump", {
                    p_id: jumpEditing?.id || null, p_revision: jumpEditing?.revision || null,
                    p_season: state().selectedSeason, p_event: activeEvent,
                    p_athlete: $("jump-athlete").value, p_team: $("jump-team").value || null,
                    p_round: number($("jump-round").value, "Durchgang"), p_data: data, p_delete: false
                });
                const round = $("jump-round").value;
                const mode = $("jump-mode").value;
                resetJump();
                $("jump-round").value = round;
                $("jump-mode").value = mode;
                renderLive();
                show("live-message", "Sprung gespeichert. Der nächste Athlet kann eingetragen werden.");
            } catch (error) {
                show("live-message", `Sprung nicht gespeichert: ${error.message}`, true);
            } finally { button.disabled = false; }
        });
        for (const id of ["season-rules-form", "event-rules-form", "tour-rules-form"]) {
            const markDirty = (event) => {
                if (!["rules-event", "rules-tour"].includes(event.target.id)) dirtyRuleForms.add(id);
            };
            $(id).addEventListener("input", markDirty);
            $(id).addEventListener("change", markDirty);
        }
        ruleSelection("rules-event", "event-rules-form", () => selectedRuleEvent, (value) => { selectedRuleEvent = value; }, loadEventRules);
        ruleSelection("rules-tour", "tour-rules-form", () => selectedRuleTour, (value) => { selectedRuleTour = value; }, loadTourRules);
        $("season-rules-form").addEventListener("submit", async (event) => {
            event.preventDefault(); event.submitter.disabled = true;
            try {
                await saveRule("season", null, { ...rule("season")?.data, worldCup: table($("rules-worldcup").value, "Weltcup"),
                    team: table($("rules-team").value, "Team"), superTeam: table($("rules-super").value, "Super-Team"),
                    teamIndividual: table($("rules-team-individual").value, "Einzelpunkte bei Teamwettbewerben") });
            } catch (error) { show("rules-message", `Punktetabellen nicht gespeichert: ${error.message}`, true); }
            finally { event.submitter.disabled = false; }
        });
        $("event-rules-form").addEventListener("submit", async (event) => {
            event.preventDefault(); event.submitter.disabled = true;
            try {
                if (!selectedRuleEvent) throw new Error("Wettbewerb auswählen.");
                const data = { ...eventRule(selectedRuleEvent), multiplier: number($("rules-multiplier").value, "Multiplikator"),
                    winnerBonus: number($("rules-winner").value, "Siegerbonus"),
                    block: $("rules-block").value.trim(),
                    rankingMode: $("rules-ranking-mode").value,
                    finalissimo: $("rules-finalissimo").value === "" ? null : $("rules-finalissimo").value === "yes",
                    hillType: $("rules-hill-type").value,
                    countWorldCup: $("rules-worldcup-count").checked, countTeam: $("rules-team-count").checked,
                    final: $("rules-final").checked };
                const ruleEvent = selectedEvent(selectedRuleEvent);
                if (ruleEvent?.data.format === "Sonstiges") data.resultType = $("rules-result-type").value;
                else delete data.resultType;
                if (data.rankingMode === "knockout" && ruleEvent?.data.format !== "Einzel") {
                    throw new Error("Das Mädzn-K.-o. ist nur für Einzelwettbewerbe verfügbar.");
                }
                if (data.multiplier < 0 || data.winnerBonus < 0) throw new Error("Multiplikator und Siegerbonus dürfen nicht negativ sein.");
                const override = table($("rules-table").value, "Punktetabelle", true);
                if (override.length) data.pointsTable = override; else delete data.pointsTable;
                const individualOverride = table($("rules-team-individual-table").value, "Einzelpunkte bei Teamwettbewerben", true);
                if (individualOverride.length) data.teamIndividualTable = individualOverride; else delete data.teamIndividualTable;
                const hill = [$("rules-k").value, $("rules-base").value, $("rules-meter").value];
                if (hill.some(Boolean) && !hill.every(Boolean)) throw new Error("Alle drei Schanzenwerte eingeben oder leer lassen.");
                if (hill.every(Boolean)) {
                    data.hill = { kPoint: number(hill[0], "K-Punkt"), base: number(hill[1], "Basispunkte"), perMeter: number(hill[2], "Punkte pro Meter") };
                    if (data.hill.kPoint <= 0 || data.hill.perMeter <= 0) throw new Error("K-Punkt und Punkte pro Meter müssen positiv sein.");
                } else delete data.hill;
                if (data.final && !eventRule(selectedRuleEvent).final) {
                    await finalizeEvent(ruleEvent, data, ruleVersions.event);
                    dirtyRuleForms.delete("event-rules-form");
                    renderRules();
                    show("rules-message", "Ergebnis nach Abschlussprüfung freigegeben.");
                } else {
                    if (!data.final) delete data.finalReview;
                    await saveRule("event", selectedRuleEvent, data);
                }
            } catch (error) { show("rules-message", `Wettbewerbsregeln nicht gespeichert: ${error.message}`, true); }
            finally { event.submitter.disabled = false; }
        });
        $("tour-rules-form").addEventListener("submit", async (event) => {
            event.preventDefault(); event.submitter.disabled = true;
            try {
                if (!selectedRuleTour) throw new Error("Tour auswählen.");
                const data = { ...tourRule(selectedRuleTour), individualMode: $("tour-individual-mode").value,
                    nominationMode: $("tour-nominations").value,
                    teamOverall: $("tour-team-overall").checked, teamSeries: $("tour-team-series").checked,
                    bonusTable: table($("tour-bonus-table").value, "Serienbonus", true) };
                delete data.teamMode;
                const finalEvent = $("tour-momentum-event").value, finalPoints = $("tour-momentum-points").value;
                if (requiredPair(finalEvent, finalPoints, "Finalbonus")) data.momentum = { event: finalEvent, points: number(finalPoints, "Finalbonus") };
                else delete data.momentum;
                const rank = $("tour-mastery-rank").value, mastery = $("tour-mastery-points").value;
                if (requiredPair(rank, mastery, "Mastery")) data.mastery = { rank: number(rank, "Mastery-Rang"), points: number(mastery, "Mastery-Bonus") };
                else delete data.mastery;
                const power = $("tour-power-points").value;
                if (power !== "") data.power = { ...data.power, points: number(power, "Power-Bonus"),
                    series: $("tour-power-series").checked, worldCup: $("tour-power-worldcup").checked };
                else delete data.power;
                if ([data.momentum?.points, data.mastery?.points, data.power?.points].some((value) => value !== undefined && value < 0)) throw new Error("Bonuspunkte dürfen nicht negativ sein.");
                if (data.mastery && (!Number.isInteger(data.mastery.rank) || data.mastery.rank < 1)) throw new Error("Mastery-Rang muss positiv und ganzzahlig sein.");
                await saveRule("tour", selectedRuleTour, data);
            } catch (error) { show("rules-message", `Serienregeln nicht gespeichert: ${error.message}`, true); }
            finally { event.submitter.disabled = false; }
        });
        render();
    }
    document.addEventListener("DOMContentLoaded", initialize);
    return { render, reset, dirty: () => dirtyJump || dirtyRuleForms.size > 0 || duelChoices.size > 0 || lotteryChoices.size > 0 || qualificationOrders.size > 0 };
})();
