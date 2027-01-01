"use strict";

window.MSCNominations = (() => {
    const $ = (id) => document.getElementById(id);
    const selected = new Set();
    let initialized = false;
    let lastOptions = "";

    function state() { return window.MSCAdmin.state(); }
    function message(text, error = false) {
        const node = $("bulk-message");
        node.textContent = text;
        node.className = text ? `notice ${error ? "error" : "ok"}` : "notice hidden";
    }
    function render() {
        if (!initialized) return;
        const data = state();
        $("bulk-count").textContent = `${selected.size} ${selected.size === 1 ? "Athlet ausgewählt" : "Athleten ausgewählt"}`;
        $("bulk-nominations").hidden = data.current !== "nominations" || !data.session || !data.online;
        if (data.current !== "nominations") return;
        const kind = $("bulk-kind").value === "tour" ? "tours" : "events";
        const targets = data.records.filter((record) => record.kind === kind)
            .sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }));
        const options = [["", "Bitte auswählen"], ...targets.map((record) => [record.id,
            kind === "events" ? `${record.data.name} (${record.data.format})` : record.data.name])];
        const select = $("bulk-target");
        const previous = select.value;
        if (JSON.stringify([...select.options].map((option) => [option.value, option.textContent])) !== JSON.stringify(options)) {
            select.replaceChildren();
            for (const [value, text] of options) {
                const option = document.createElement("option"); option.value = value; option.textContent = text; select.appendChild(option);
            }
        }
        select.value = options.some(([value]) => value === previous) ? previous : "";
        renderWildcards(data);
        const athletes = data.records.filter((record) => record.kind === "athletes").sort((a, b) => {
            const aTeam = data.records.find((team) => team.id === a.data.team)?.data.name || "";
            const bTeam = data.records.find((team) => team.id === b.data.team)?.data.name || "";
            return Number(!aTeam) - Number(!bTeam) || aTeam.localeCompare(bTeam, "de") ||
                a.data.name.localeCompare(b.data.name, "de");
        });
        const fingerprint = JSON.stringify(athletes.map((athlete) => [athlete.id, athlete.data.name, athlete.data.team,
            data.records.find((team) => team.id === athlete.data.team)?.data.name]));
        if (fingerprint !== lastOptions) {
            const list = $("bulk-athletes"); list.replaceChildren();
            const groups = new Map();
            for (const athlete of athletes) {
                const team = data.records.find((record) => record.kind === "teams" && record.id === athlete.data.team);
                const teamId = team?.id || "";
                if (!groups.has(teamId)) {
                    const group = document.createElement("section"); group.className = "nomination-team";
                    const heading = document.createElement("h4"); heading.textContent = team?.data.name || "Ohne Team";
                    group.appendChild(heading); list.appendChild(group); groups.set(teamId, group);
                }
                const label = document.createElement("label");
                const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.value = athlete.id;
                checkbox.checked = selected.has(athlete.id);
                checkbox.addEventListener("change", () => {
                    if (checkbox.checked) selected.add(athlete.id); else selected.delete(athlete.id);
                    $("bulk-count").textContent = `${selected.size} ${selected.size === 1 ? "Athlet ausgewählt" : "Athleten ausgewählt"}`;
                });
                const text = document.createElement("span"); text.textContent = athlete.data.name;
                label.append(checkbox, text); groups.get(teamId).appendChild(label);
            }
            if (!athletes.length) list.textContent = "In dieser Saison sind noch keine Athleten angelegt.";
            lastOptions = fingerprint;
        }
        function renderWildcards(data) {
            const tour = $("bulk-kind").value === "tour" ? $("bulk-target").value : "";
            const rule = (data.scoringRules || []).find((item) => item.scope === "tour" && item.target_id === tour);
            const enabled = Boolean(tour && rule?.data.maedznNominationLimit === 4);
            $("wildcard-panel").hidden = !enabled;
            if (!enabled) return;
            const events = new Set(data.records.filter((item) => item.kind === "events" && item.data.tour === tour).map((item) => item.id));
            const nominations = data.records.filter((item) => item.kind === "nominations" &&
                (item.data.target === "tour" && item.data.tour === tour ||
                 item.data.target === "event" && events.has(item.data.event)));
            const selectedAthletes = new Set(nominations.map((item) => item.data.athlete));
            const wildcards = nominations.filter((item) => item.data.target === "tour" && /\bwildcard\b/i.test(item.data.note || ""));
            $("wildcard-count").textContent = `${wildcards.length} von 2 Wildcards vergeben.`;
            const choices = data.records.filter((item) => item.kind === "athletes" && !selectedAthletes.has(item.id))
                .sort((a, b) => a.data.name.localeCompare(b.data.name, "de"));
            const select = $("wildcard-athlete"), previous = select.value;
            select.replaceChildren();
            const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = "Springer auswählen";
            select.appendChild(placeholder);
            for (const athlete of choices) {
                const option = document.createElement("option"); option.value = athlete.id; option.textContent = athlete.data.name;
                select.appendChild(option);
            }
            select.value = choices.some((item) => item.id === previous) ? previous : "";
            $("wildcard-form").hidden = wildcards.length >= 2;
        }
    }
    function reset() {
        selected.clear(); lastOptions = "";
        $("bulk-form").reset();
        $("bulk-count").textContent = "0 Athleten ausgewählt";
        message("");
    }
    function checkTeamSelection(data, eventId) {
        const event = data.records.find((record) => record.kind === "events" && record.id === eventId);
        const rule = (data.scoringRules || []).find((item) => item.scope === "event" && item.target_id === eventId);
        const type = event?.data.format === "Sonstiges" ? rule?.data.resultType || "Einzel" : event?.data.format;
        const limit = type === "Team" ? 4 : type === "Super-Team" ? 2 : 0;
        if (!limit) return;
        const counts = new Map(), existing = new Set();
        for (const record of data.records.filter((item) => item.kind === "nominations" &&
            item.data.target === "event" && item.data.event === eventId)) {
            existing.add(record.data.athlete);
            if (record.data.team) counts.set(record.data.team, (counts.get(record.data.team) || 0) + 1);
        }
        for (const id of selected) {
            if (existing.has(id)) continue;
            const athlete = data.records.find((record) => record.kind === "athletes" && record.id === id);
            if (!athlete?.data.team) throw new Error("Bei Mannschaftswettbewerben benötigt jeder Athlet ein Team.");
            counts.set(athlete.data.team, (counts.get(athlete.data.team) || 0) + 1);
        }
        if ([...counts.values()].some((count) => count > limit)) {
            throw new Error(`Ein Team darf höchstens ${limit} Athleten für diesen Wettbewerb nominieren.`);
        }
    }
    document.addEventListener("DOMContentLoaded", () => {
        initialized = true;
        $("bulk-kind").addEventListener("change", render);
        $("bulk-target").addEventListener("change", render);
        $("bulk-select-all").addEventListener("click", () => {
            for (const athlete of state().records.filter((item) => item.kind === "athletes")) selected.add(athlete.id);
            lastOptions = ""; render();
        });
        $("bulk-clear").addEventListener("click", () => { selected.clear(); lastOptions = ""; render(); });
        $("wildcard-form").addEventListener("submit", async (event) => {
            event.preventDefault();
            const button = event.submitter;
            button.disabled = true;
            try {
                const data = state(), tour = $("bulk-target").value;
                const athlete = data.records.find((item) => item.kind === "athletes" && item.id === $("wildcard-athlete").value);
                if (!athlete) throw new Error("Bitte einen noch nicht nominierten Springer auswählen.");
                await window.MSCAdmin.request("msc_manage_record", {
                    p_kind: "nominations", p_id: null, p_revision: null, p_season: data.selectedSeason, p_delete: false,
                    p_data: { target: "tour", tour, event: "", athlete: athlete.id, team: athlete.data.team || "",
                        order: "", note: "Wildcard" }
                });
                message(`Wildcard für ${athlete.data.name} vergeben.`);
                render();
            } catch (error) {
                message(`Wildcard nicht vergeben: ${error.message}`, true);
            } finally { button.disabled = false; }
        });
        $("bulk-form").addEventListener("submit", async (event) => {
            event.preventDefault();
            const button = event.submitter;
            button.disabled = true;
            try {
                if (!selected.size) throw new Error("Bitte mindestens einen Athleten auswählen.");
                if (!$("bulk-target").value) throw new Error("Bitte einen Wettbewerb oder eine Tour auswählen.");
                if ($("bulk-kind").value === "event") checkTeamSelection(state(), $("bulk-target").value);
                const result = await window.MSCAdmin.request("msc_bulk_nominate", {
                    p_season: state().selectedSeason, p_kind: $("bulk-kind").value,
                    p_target: $("bulk-target").value, p_athletes: [...selected]
                });
                selected.clear(); lastOptions = ""; render();
                message(`${result.created} neu gemeldet; ${result.existing} bereits vorhanden.`);
            } catch (error) {
                message(`Sammelmeldung nicht gespeichert: ${error.message}`, true);
            } finally { button.disabled = false; }
        });
        render();
    });
    return { render, reset, dirty: () => selected.size > 0 };
})();
