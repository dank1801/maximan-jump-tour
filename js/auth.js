"use strict";

window.MSCAuth = (() => {
    const storageKey = "msc_supabase_session";
    const config = window.MSC_SUPABASE || {};
    const baseUrl = (config.url || "").replace(/\/+$/, "");

    function isPublicKey(key) {
        if (typeof key !== "string") return false;
        if (key.startsWith("sb_publishable_")) return true;
        try {
            return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "anon";
        } catch {
            return false;
        }
    }

    const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(baseUrl) && isPublicKey(config.key);

    function headers(accessToken = "") {
        return { apikey: config.key, "Content-Type": "application/json",
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) };
    }

    async function responseJson(response) {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error_description || data.msg || data.error || "Anfrage fehlgeschlagen.");
        return data;
    }

    function getSession() {
        const raw = sessionStorage.getItem(storageKey);
        if (!raw) return null;
        try {
            const session = JSON.parse(raw);
            if (typeof session.access !== "string" || typeof session.refresh !== "string" ||
                typeof session.expires !== "number" || typeof session.email !== "string") throw new Error();
            return session;
        } catch {
            sessionStorage.removeItem(storageKey);
            throw new Error("Die gespeicherte Anmeldung ist ungültig. Bitte erneut anmelden.");
        }
    }

    function saveSession(data, email) {
        if (!data.access_token || !data.refresh_token || !data.expires_in) throw new Error("Ungültige Anmeldeantwort.");
        const session = { access: data.access_token, refresh: data.refresh_token,
            expires: Date.now() + data.expires_in * 1000, email: data.user?.email || email };
        sessionStorage.setItem(storageKey, JSON.stringify(session));
        return session;
    }

    async function signIn(email, password) {
        if (!configured) throw new Error("Supabase ist noch nicht konfiguriert.");
        const response = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
            method: "POST", headers: headers(), body: JSON.stringify({ email, password })
        });
        return saveSession(await responseJson(response), email);
    }

    let refreshing = null;
    async function accessToken() {
        const session = getSession();
        if (!session) throw new Error("Bitte anmelden.");
        if (Date.now() < session.expires - 60000) return session.access;
        if (!refreshing) {
            refreshing = (async () => {
                const response = await fetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
                    method: "POST", headers: headers(), body: JSON.stringify({ refresh_token: session.refresh })
                });
                if (response.status === 400 || response.status === 401) sessionStorage.removeItem(storageKey);
                return saveSession(await responseJson(response), session.email).access;
            })().finally(() => { refreshing = null; });
        }
        return refreshing;
    }

    async function verifySession() {
        const token = await accessToken();
        const response = await fetch(`${baseUrl}/auth/v1/user`, { headers: headers(token) });
        if (response.status === 401 || response.status === 403) sessionStorage.removeItem(storageKey);
        return responseJson(response);
    }

    async function signOut() {
        const session = getSession();
        if (!session) return;
        let token;
        try {
            token = await accessToken();
        } catch (error) {
            sessionStorage.removeItem(storageKey);
            throw new Error(`Lokale Sitzung entfernt; serverseitige Abmeldung nicht bestätigt: ${error.message}`);
        }
        sessionStorage.removeItem(storageKey);
        try {
            const response = await fetch(`${baseUrl}/auth/v1/logout?scope=local`, {
                method: "POST", headers: headers(token)
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
        } catch (error) {
            throw new Error(`Lokale Sitzung entfernt; serverseitige Abmeldung nicht bestätigt: ${error.message}`);
        }
    }

    return { baseUrl, configured, headers, responseJson, getSession, signIn, accessToken, verifySession, signOut };
})();
