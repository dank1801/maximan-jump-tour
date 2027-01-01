function getPageName() {
    return (window.location.pathname.split("/").pop() || "dashboard.html").toLowerCase();
}

function isLoginPage() {
    return getPageName() === "login.html";
}

function setActiveNav() {
    const page = getPageName();
    document.querySelectorAll(".portal-nav a").forEach((link) => {
        const target = (link.getAttribute("href") || "").toLowerCase();
        link.classList.toggle("active", target === page);
    });
}

function syncIdentity(session) {
    const userNodes = document.querySelectorAll("[data-session-user]");
    const roleNodes = document.querySelectorAll("[data-session-role]");

    userNodes.forEach((node) => {
        node.textContent = session?.email || "Nicht angemeldet";
    });

    roleNodes.forEach((node) => {
        node.textContent = "Admin-Freigabe beim Speichern";
    });
}

async function protectPortal() {
    if (isLoginPage()) return;
    try {
        if (!window.MSCAuth.getSession()) {
            window.location.href = "login.html";
            return;
        }
        syncIdentity(await window.MSCAuth.verifySession());
    } catch (error) {
        alert(`Anmeldung konnte nicht überprüft werden: ${error.message}`);
        window.location.href = "login.html";
    }
}

function attachLogin() {
    if (!isLoginPage()) return;

    const username = document.getElementById("login-username");
    const password = document.getElementById("login-password");
    const button = document.getElementById("login-button");
    const message = document.getElementById("login-message");

    const showError = (text) => {
        message.textContent = text;
        message.classList.remove("hidden");
    };
    (async () => {
        try {
            if (window.MSCAuth.getSession()) {
                await window.MSCAuth.verifySession();
                window.location.href = "../verwaltung.html";
            }
        } catch (error) {
            showError(`Anmeldung konnte nicht überprüft werden: ${error.message}`);
        }
    })();

    document.getElementById("login-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        const passValue = password.value;
        password.value = "";
        button.disabled = true;
        try {
            await window.MSCAuth.signIn(username.value.trim(), passValue);
            window.location.href = "../verwaltung.html";
        } catch (error) {
            showError(`Anmeldung fehlgeschlagen: ${error.message}`);
        } finally {
            button.disabled = false;
        }
    });
}

function attachLogout() {
    const button = document.getElementById("logout-button");
    button?.addEventListener("click", async () => {
        button.disabled = true;
        try {
            await window.MSCAuth.signOut();
            window.location.href = "login.html";
        } catch (error) {
            alert(error.message);
            window.location.href = "login.html";
        }
    });
}

function attachTabs() {
    document.querySelectorAll("[data-tab-group]").forEach((group) => {
        const buttons = group.querySelectorAll("[data-tab-target]");
        const panels = group.querySelectorAll("[data-tab-panel]");
        const activate = (target) => {
            buttons.forEach((button) => {
                button.classList.toggle("active", button.getAttribute("data-tab-target") === target);
            });
            panels.forEach((panel) => {
                panel.classList.toggle("active", panel.getAttribute("data-tab-panel") === target);
            });
        };
        buttons.forEach((button) => {
            button.addEventListener("click", () => activate(button.getAttribute("data-tab-target")));
        });
        const activeButton = group.querySelector("[data-tab-target].active") || buttons[0];
        if (activeButton) activate(activeButton.getAttribute("data-tab-target"));
    });
}

function attachModals() {
    document.querySelectorAll("[data-open-modal]").forEach((trigger) => {
        trigger.addEventListener("click", () => {
            const target = document.getElementById(trigger.getAttribute("data-open-modal"));
            target?.classList.remove("hidden");
        });
    });

    document.querySelectorAll("[data-close-modal]").forEach((trigger) => {
        trigger.addEventListener("click", () => {
            trigger.closest(".modal")?.classList.add("hidden");
        });
    });

    document.querySelectorAll(".modal").forEach((modal) => {
        modal.addEventListener("click", (event) => {
            if (event.target === modal) modal.classList.add("hidden");
        });
    });
}

document.addEventListener("DOMContentLoaded", () => {
    setActiveNav();
    protectPortal();
    attachLogin();
    attachLogout();
    attachTabs();
    attachModals();
});
