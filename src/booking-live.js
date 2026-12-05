import { formatDuration, groupBookingServices } from "./services.js";
import { formatTimeTo12Hour } from "./utils.js";

const endpoint = "/api/salon-booking";
const phoneHelp = "Please call (484) 329-7989 for help.";
const form = document.querySelector("#bookingForm");
const submit = form.querySelector("button[type=submit]");
const status = form.querySelector(".form-status");
const categoryGroup = document.querySelector("#category-group");
const servicePicker = document.querySelector("#service-picker");
const serviceGroup = document.querySelector("#service-group");
const selectedBox = document.querySelector("#selected-services");
const selectedList = document.querySelector("#selected-list");
const selectedTotal = document.querySelector("#selected-total");
const technician = document.querySelector("#technician");
const techHint = document.querySelector("#tech-hint");
const dateGroup = document.querySelector("#date-group");
const timeGroup = document.querySelector("#time-group");
const summary = document.querySelector("#picker-summary");
const field = (id) => document.getElementById(id);
const selected = (name) => form.querySelector(`input[name="${name}"]:checked:enabled`)?.value;
const phone = field("phone");

const maxServices = 12;
let catalog;
let slots = [];
let slotRequest;
let dateRequest;
let catalogRequest;
let requestIdentity;
let submitting = false;
let uncertain = false;

form.removeAttribute("action");
categoryGroup.hidden = true;
submit.disabled = true;
field("category-hint").textContent = "Loading services…";
field("name").maxLength = 120;
field("email").maxLength = 254;
phone.maxLength = 32;
phone.setAttribute("aria-describedby", "phone-error");
field("phone-error").textContent = "Enter a phone number with 7 to 15 digits.";
field("inquiry").maxLength = 500;
field("inquiry").placeholder = "Design ideas or anything we should know…";

async function request(path, options) {
    const response = await fetch(`${endpoint}/${path}`, { cache: "no-store", ...options });
    if (!response.ok) {
        const error = new Error("Booking service request failed");
        error.status = response.status;
        error.code = (await response.json().catch(() => ({}))).error;
        throw error;
    }
    return response.json();
}

function showStatus(message, kind = "") {
    status.className = `form-status ${kind}`;
    status.textContent = message;
}

function chosenServices() {
    const ids = new Set([...form.querySelectorAll('input[name="item"]:checked')].map(({ value }) => Number(value)));
    return catalog.services.filter((service) => ids.has(service.id));
}

function textElement(tag, value, cssClass) {
    const element = document.createElement(tag);
    element.textContent = value;
    if (cssClass) element.className = cssClass;
    return element;
}

const dateHint = textElement("p", "", "field-hint");
dateHint.id = "live-date-hint";
dateHint.setAttribute("role", "status");
dateGroup.after(dateHint);
dateGroup.setAttribute("aria-describedby", dateHint.id);

function option(labelClass, type, name, value, text, ariaLabel) {
    const label = document.createElement("label");
    label.className = labelClass;
    const input = document.createElement("input");
    Object.assign(input, { type, name, value });
    if (ariaLabel) input.setAttribute("aria-label", ariaLabel);
    label.append(input, text);
    return label;
}

function hideError(group) {
    field(`${group}-error`).style.display = "";
}

const otherLabel = textElement("span", "");
otherLabel.append(textElement("strong", "Other services"));
categoryGroup.append(option("service-option", "checkbox", "category", "other", otherLabel));

function serviceGrid(services, previous, addon = false) {
    const grid = document.createElement("div");
    grid.className = "chip-grid";
    for (const service of services) {
        const label = textElement("span", service.name);
        label.append(textElement("small", `${addon ? "+" : ""}${formatDuration(service.durationMinutes)}`));
        const chip = option("service-chip", "checkbox", "item", service.id, label);
        chip.firstElementChild.checked = previous.has(service.id);
        grid.append(chip);
    }
    return grid;
}

function renderServices(previous = new Set(), { restoreCategories = false } = {}) {
    const hasServices = catalog.services.length > 0;
    field("category-hint").textContent = hasServices
        ? "Pick one or more categories to see services for one guest. Please call for group bookings."
        : `No services are available to book online right now. ${phoneHelp}`;
    categoryGroup.hidden = !hasServices;
    submit.disabled = !hasServices;

    const groups = groupBookingServices(catalog.services);
    const panels = [];
    for (const input of categoryGroup.querySelectorAll('input[name="category"]')) {
        const { name, services, addons } = groups.get(input.value);
        const available = services.length > 0 || addons.length > 0;
        input.closest("label").hidden = !available;
        input.disabled = !available;
        if (!available) input.checked = false;
        if (restoreCategories && [...services, ...addons].some(({ id }) => previous.has(id))) input.checked = true;
        if (!input.checked) continue;

        const panel = document.createElement("div");
        panel.className = "service-panel";
        panel.append(textElement("p", name, "service-panel-name"));
        if (services.length) panel.append(serviceGrid(services, previous));
        if (addons.length) panel.append(textElement("p", "Add-ons", "service-addon-head"), serviceGrid(addons, previous, true));
        panels.push(panel);
    }
    serviceGroup.replaceChildren(...panels);
    servicePicker.hidden = panels.length === 0;
}

function renderSelections() {
    const services = chosenServices();
    selectedBox.hidden = services.length === 0;
    selectedList.replaceChildren(...services.map((service) => {
        const item = textElement("li", "");
        item.append(textElement("span", service.name, "selected-name"),
            textElement("span", formatDuration(service.durationMinutes), "selected-min"));
        const remove = textElement("button", "×", "selected-remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${service.name}`);
        remove.addEventListener("click", () => {
            form.querySelector(`input[name="item"][value="${service.id}"]`).checked = false;
            changeServices();
        });
        item.append(remove);
        return item;
    }));
    selectedTotal.textContent = `Total ${formatDuration(services.reduce((sum, service) => sum + service.durationMinutes, 0))}`;
    renderTechnicians(services);
}

function renderTechnicians(services = chosenServices()) {
    const previous = technician.selectedOptions[0];
    const eligible = catalog.technicians.filter((tech) => services.every(({ id }) => tech.serviceIds.includes(id)));
    technician.replaceChildren(new Option("Any available tech", ""), ...eligible.map(({ id, name }) => new Option(name, id)));
    const incompatible = previous?.value && !eligible.some(({ id }) => String(id) === previous.value);
    if (incompatible) {
        previous.disabled = true;
        technician.append(previous);
    }
    technician.value = previous?.value ?? "";
    techHint.hidden = !incompatible && eligible.length > 0;
    techHint.textContent = incompatible
        ? `${previous.text} is unavailable for this selection. Choose another technician or change your services.`
        : `No technician is available for this combination of services. Try a different selection. ${phoneHelp}`;
}

function renderHours() {
    const status = document.getElementById("open-status");
    const body = document.querySelector(".booking-aside .hours tbody");
    status.textContent = "Hours in salon time";
    if (!Array.isArray(catalog.hours)) {
        body.replaceChildren();
        status.textContent = "Check the calendar above for bookable times.";
        return;
    }
    const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const hours = new Map(catalog.hours.map((day) => [day.weekday, day]));
    const rows = [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
        const row = document.createElement("tr");
        const heading = textElement("th", names[weekday]);
        heading.scope = "row";
        const day = hours.get(weekday);
        row.append(heading, textElement("td", day?.starts && day?.ends
            ? `${formatTimeTo12Hour(day.starts)} – ${formatTimeTo12Hour(day.ends)}` : "Closed"));
        return row;
    });
    body.replaceChildren(...rows);
}

function salonToday() {
    const format = new Intl.DateTimeFormat("en-CA", {
        timeZone: catalog.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    });
    const parts = Object.fromEntries(format.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
}

function dateLabel(date, options) {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(date);
}

function fullDate(value) {
    return dateLabel(new Date(`${value}T00:00:00Z`), { weekday: "long", month: "long", day: "numeric" });
}

function renderDates({ clear = false, firstDay } = {}) {
    const previous = clear ? undefined : dateGroup.querySelector("input:checked")?.value;
    const date = firstDay ? new Date(`${firstDay}T00:00:00Z`) : salonToday();
    const labels = [];
    for (let offset = 0; offset < catalog.bookingWindowDays; offset++) {
        const value = date.toISOString().slice(0, 10);
        const text = textElement("span", "");
        const weekday = offset === 0 ? "Today" : offset === 1 ? "Tmrw" : dateLabel(date, { weekday: "short" });
        text.append(textElement("small", weekday), textElement("strong", date.getUTCDate()),
            textElement("small", dateLabel(date, { month: "short" })));
        const label = option("date-chip", "radio", "date", value, text, fullDate(value));
        label.firstElementChild.dataset.dateLabel = label.firstElementChild.getAttribute("aria-label");
        label.firstElementChild.checked = value === previous;
        label.firstElementChild.disabled = true;
        labels.push(label);
        date.setUTCDate(date.getUTCDate() + 1);
    }
    dateGroup.replaceChildren(...labels);
}

function showDateHint(message, retry = false) {
    if (dateHint.firstChild?.textContent === message && Boolean(dateHint.querySelector("button")) === retry) return;
    dateHint.textContent = message;
    if (retry) {
        const button = textElement("button", "Refresh dates", "btn btn-outline");
        button.type = "button";
        button.addEventListener("click", () => loadDates());
        dateHint.append(" ", button);
    }
}

function markDates(dates) {
    const focusedDate = dateGroup.contains(document.activeElement) ? document.activeElement : null;
    let clearedDate = false;
    for (const input of dateGroup.querySelectorAll('input[name="date"]')) {
        const unavailable = dates?.get(input.value) !== true;
        if (dates && unavailable && input.checked) {
            input.checked = false;
            clearedDate = true;
        }
        input.disabled = unavailable;
        const label = `${input.dataset.dateLabel}${dates && unavailable ? ", unavailable" : ""}`;
        if (input.getAttribute("aria-label") !== label) input.setAttribute("aria-label", label);
    }
    if (focusedDate?.disabled) {
        (dateGroup.querySelector('input[name="date"]:checked') ??
            dateGroup.querySelector('input[name="date"]:enabled') ?? dateGroup).focus();
    }
    if (clearedDate) {
        dateUnavailable();
    }
}

function dateUnavailable() {
    const wasChoosingTime = timeGroup.contains(document.activeElement);
    if (wasChoosingTime) {
        (dateGroup.querySelector('input[name="date"]:enabled') ?? dateGroup).focus();
    }
    showStatus("That date no longer has available times. Please choose another date.", "is-error");
}

async function loadDates({ background = false } = {}) {
    if (submitting || (background && (uncertain || dateRequest))) return;
    dateRequest?.abort();
    dateRequest = undefined;
    const services = chosenServices();
    const serviceIds = services.map(({ id }) => id);
    const selectedTech = catalog.technicians.find(({ id }) => String(id) === technician.value);
    // Before the guest picks services, the shortest qualified service can establish
    // which days have an opening. Only guest-selected services are used for times or requests.
    if (selectedTech && !serviceIds.length) {
        const shortest = catalog.services.filter(({ id }) => selectedTech.serviceIds.includes(id))
            .reduce((best, service) => !best || service.durationMinutes < best.durationMinutes ? service : best, null);
        if (shortest) serviceIds.push(shortest.id);
    }
    const incompatible = technician.selectedOptions[0]?.disabled;
    if (!background || incompatible || !serviceIds.length) {
        markDates();
        void loadSlots();
    }
    if (incompatible || !serviceIds.length) {
        showDateHint(incompatible ? "Choose another technician or change your services to see available dates."
            : "Choose your services or a technician to see which dates are available.");
        return;
    }
    if (!background) showDateHint("Checking available dates…");

    const controller = new AbortController();
    dateRequest = controller;
    const params = new URLSearchParams({ view: "dates", serviceIds: serviceIds.join(",") });
    if (technician.value) params.set("technicianId", technician.value);
    try {
        const { dates } = await request(`availability?${params}`, { signal: controller.signal });
        if (controller.signal.aborted || submitting) return;
        if (!Array.isArray(dates) || !dates.length) throw new Error("Missing availability dates");
        // A partial response can omit closed days. Only a full window establishes its first day.
        const firstDay = dates.length === catalog.bookingWindowDays ? dates[0]?.date : undefined;
        const currentFirst = dateGroup.querySelector('input[name="date"]')?.value;
        if (firstDay && currentFirst !== firstDay) {
            const priorDate = dateGroup.querySelector("input:checked")?.value;
            renderDates({ firstDay });
            if (priorDate && !dateGroup.querySelector("input:checked")) dateUnavailable();
        }
        markDates(new Map(dates.map(({ date, available }) => [date, available])));
        const hint = services.length ? "Dates without available times are disabled."
            : `These dates have openings with ${selectedTech.name}. Choose your services to see exact times.`;
        showDateHint(dates.some(({ available }) => available === true) ? hint
            : "No dates available for this selection. Try a different technician or service.");
        void loadSlots({ background });
    } catch {
        if (controller.signal.aborted || submitting) return;
        markDates();
        void loadSlots();
        showDateHint("We couldn't check available dates.", true);
    } finally {
        if (dateRequest === controller) dateRequest = undefined;
    }
}

function showTimesMessage(message, retry = false) {
    const line = textElement("p", message, "slots-empty");
    line.setAttribute("role", "status");
    if (retry) {
        const button = textElement("button", "Refresh times", "btn btn-outline");
        button.type = "button";
        button.addEventListener("click", () => loadSlots());
        line.append(button);
    }
    timeGroup.replaceChildren(line);
}

function renderSummary() {
    const start = selected("time");
    const date = selected("date");
    const slot = slots.find((current) => current.start === start);
    summary.hidden = !date || !slot;
    if (!date || !slot) return;
    const withTech = technician.value ? ` with ${technician.selectedOptions[0].text}` : "";
    summary.textContent = `${fullDate(date)}, ${formatTimeTo12Hour(slot.start)} – ${formatTimeTo12Hour(slot.end)} (salon time)${withTech}`;
}

function renderSlots(previous) {
    const focusedTime = timeGroup.contains(document.activeElement) ? document.activeElement.value : undefined;
    if (!slots.length) {
        showTimesMessage("No available times on this date. Try another date or technician.");
        if (focusedTime) timeGroup.focus({ preventScroll: true });
        return;
    }
    const fragments = [];
    for (const [period, begin, end] of [["Morning", 0, 12], ["Afternoon", 12, 17], ["Evening", 17, 24]]) {
        const choices = slots.filter(({ start }) => Number(start.slice(0, 2)) >= begin && Number(start.slice(0, 2)) < end);
        if (!choices.length) continue;
        const section = textElement("div", "", "slot-period");
        const grid = textElement("div", "", "slot-grid");
        for (const slot of choices) {
            const text = textElement("span", formatTimeTo12Hour(slot.start));
            text.append(textElement("small", `– ${formatTimeTo12Hour(slot.end)}`));
            const label = option("time-slot", "radio", "time", slot.start, text);
            label.firstElementChild.checked = slot.start === previous;
            grid.append(label);
        }
        section.append(textElement("p", period, "slot-period-name"), grid);
        fragments.push(section);
    }
    timeGroup.replaceChildren(...fragments);
    if (focusedTime) {
        const same = [...timeGroup.querySelectorAll('input[name="time"]')].find((input) => input.value === focusedTime);
        (same ?? timeGroup.querySelector('input[name="time"]')).focus({ preventScroll: true });
        if (!same) showStatus("That time is no longer available. Please choose another time.", "is-error");
    }
}

function validSlot(slot) {
    const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    return slot && time.test(slot.start) && (time.test(slot.end) || slot.end === "24:00") && slot.end > slot.start;
}

async function loadSlots({ background = false } = {}) {
    if (submitting || (background && uncertain)) return;
    const serviceIds = chosenServices().map(({ id }) => id);
    const date = selected("date");
    const canCheck = serviceIds.length && date && !technician.selectedOptions[0]?.disabled;
    if (background && slotRequest && canCheck) return;
    slotRequest?.abort();
    slotRequest = undefined;
    if (!canCheck) {
        slots = [];
        showTimesMessage(serviceIds.length ? "Choose a date to see available times." : "Choose your services to find a time.");
        renderSummary();
        return;
    }
    if (!background) {
        slots = [];
        showTimesMessage("Checking available times…");
        renderSummary();
    }
    const controller = new AbortController();
    slotRequest = controller;
    const params = new URLSearchParams({ date, serviceIds: serviceIds.join(",") });
    if (technician.value) params.set("technicianId", technician.value);
    try {
        const data = await request(`availability?${params}`, { signal: controller.signal });
        if (controller.signal.aborted || submitting) return;
        if ((data.date && data.date !== date) || !Array.isArray(data.slots)
            || !data.slots.every(validSlot)) {
            throw new Error("Invalid availability response");
        }
        if (background && slots.length && JSON.stringify(slots) === JSON.stringify(data.slots)) return;
        const priorStart = background ? selected("time") : undefined;
        slots = data.slots;
        renderSlots(priorStart);
        renderSummary();
        if (priorStart && !selected("time")) {
            showStatus("That time is no longer available. Please choose another time.", "is-error");
        }
    } catch (error) {
        if (controller.signal.aborted || submitting) return;
        slots = [];
        if (error.code === "service_unavailable") {
            showTimesMessage("A selected service changed. Reload this page to see the current services.");
        } else {
            showTimesMessage(`We couldn't load available times. ${phoneHelp}`, true);
        }
        renderSummary();
    } finally {
        if (slotRequest === controller) slotRequest = undefined;
    }
}

function changeServices(event) {
    const error = field("service-error");
    error.textContent = "Please choose at least one service.";
    hideError("service");
    if (chosenServices().length > maxServices) {
        event.target.checked = false;
        error.textContent = `Please choose up to ${maxServices} services.`;
        error.style.display = "block";
        return;
    }
    uncertain = false;
    renderSelections();
    void loadDates();
}

function details() {
    return {
        date: selected("date"),
        start: selected("time"),
        serviceIds: chosenServices().map(({ id }) => id),
        ...(technician.value ? { technicianId: Number(technician.value) } : {}),
        name: field("name").value.trim(),
        email: field("email").value.trim(),
        phone: field("phone").value.trim(),
        notes: field("inquiry").value.trim(),
    };
}

function validate(body) {
    if (technician.selectedOptions[0]?.disabled) {
        technician.focus();
        return false;
    }
    for (const [group, value, target] of [
        ["service", body.serviceIds.length, servicePicker.hidden ? categoryGroup : serviceGroup],
        ["date", body.date, dateGroup],
        ["time", body.start, timeGroup],
    ]) {
        if (value) continue;
        field(`${group}-error`).style.display = "block";
        (target.querySelector("input:enabled") ?? target).focus();
        return false;
    }
    const digits = body.phone.replace(/\D/g, "").length;
    if (!/^\+?[\d(). -]+$/.test(body.phone) || digits < 7 || digits > 15) {
        phone.setAttribute("aria-invalid", "true");
        phone.closest(".field").classList.add("has-error");
        phone.focus();
        return false;
    }
    return form.reportValidity();
}

async function submitRequest(event) {
    event.preventDefault();
    if (!catalog || submitting) return;
    const body = details();
    if (!validate(body)) return;
    const fingerprint = JSON.stringify(body);
    if (requestIdentity?.fingerprint !== fingerprint) {
        requestIdentity = { fingerprint, id: crypto.randomUUID() };
    }
    submitting = true;
    slotRequest?.abort();
    dateRequest?.abort();
    const enabled = [...form.elements].filter((element) => "disabled" in element && !element.disabled);
    enabled.forEach((element) => { element.disabled = true; });
    submit.textContent = "Sending…";
    showStatus("");
    let refresh = false;
    try {
        const booking = await request("requests", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...body, requestId: requestIdentity.id }),
        });
        form.reset();
        requestIdentity = undefined;
        uncertain = false;
        renderServices();
        renderSelections();
        renderDates({ clear: true });
        refresh = true;
        showStatus(`Your request for ${fullDate(booking.date)} at ${formatTimeTo12Hour(booking.start)} (salon time) was received. We'll be in touch to confirm. Reference ${booking.reference}.`, "is-success");
    } catch (error) {
        uncertain = !error.status || error.status >= 500;
        if (error.code === "service_unavailable") {
            refresh = true;
            showStatus("A selected service changed. Reload this page before booking.", "is-error");
        } else if (error.code === "request_id_reused") {
            requestIdentity = undefined;
            showStatus("Please try sending your request again.", "is-error");
        } else if (error.status === 409) {
            refresh = true;
            showStatus("That time is no longer available. Please choose another time.", "is-error");
        } else if (error.status === 400 || error.status === 422) {
            showStatus(`Please check your booking details and try again. ${phoneHelp}`, "is-error");
        } else if (error.status === 429) {
            showStatus(`Too many requests. Please wait a moment and try again. ${phoneHelp}`, "is-error");
        } else {
            showStatus(`We couldn't check whether your request arrived. You can retry with the same details. ${phoneHelp}`, "is-error");
        }
    } finally {
        submitting = false;
        enabled.forEach((element) => { element.disabled = false; });
        submit.textContent = "Request appointment";
        if (refresh) {
            void loadDates();
        }
    }
}

for (const region of [categoryGroup, serviceGroup, dateGroup, timeGroup]) region.tabIndex = -1;
form.addEventListener("submit", submitRequest);
phone.addEventListener("input", () => {
    phone.removeAttribute("aria-invalid");
    phone.closest(".field").classList.remove("has-error");
});

async function refreshCatalog() {
    const next = await request("catalog");
    if (submitting || uncertain) return false;
    const servicesBefore = chosenServices();
    const techWasEligible = !technician.selectedOptions[0]?.disabled;
    const servicesChanged = JSON.stringify(next.services) !== JSON.stringify(catalog.services);
    const teamChanged = JSON.stringify(next.technicians) !== JSON.stringify(catalog.technicians);
    const hoursChanged = JSON.stringify(next.hours) !== JSON.stringify(catalog.hours);
    catalog = next;
    if (hoursChanged) renderHours();

    if (servicesChanged) {
        const active = document.activeElement;
        const focused = serviceGroup.contains(active) ? active.value : undefined;
        renderServices(new Set(servicesBefore.map(({ id }) => id)), { restoreCategories: true });
        renderSelections();
        if (focused || (categoryGroup.contains(active) && active.disabled)) {
            const input = [...serviceGroup.querySelectorAll('input[name="item"]')].find(({ value }) => value === focused);
            const fallback = categoryGroup.querySelector('input:checked:enabled') ?? categoryGroup.querySelector('input:enabled');
            (input ?? fallback)?.focus({ preventScroll: true });
        }
    } else if (teamChanged) renderTechnicians();

    const servicesAfter = chosenServices();
    const lostService = servicesBefore.length > servicesAfter.length;
    const lostTech = techWasEligible && technician.selectedOptions[0]?.disabled;
    if (lostService || lostTech) {
        showStatus(lostService ? "A selected service is no longer offered online. Review your services."
            : "The selected technician is no longer available for these services. Choose another technician or check any available tech.", "is-error");
    }
    const updatedDurations = new Map(servicesAfter.map(({ id, durationMinutes }) => [id, durationMinutes]));
    return lostService || lostTech || servicesBefore.some(({ id, durationMinutes }) => updatedDurations.get(id) !== durationMinutes);
}

function refreshAvailability() {
    if (submitting || uncertain || catalogRequest) return;
    catalogRequest = refreshCatalog().catch(() => false).then((selectionChanged) => {
        if (submitting || uncertain) return;
        void loadDates({ background: !selectionChanged });
    }).finally(() => { catalogRequest = undefined; });
}

async function start() {
    try {
        catalog = await request("catalog");
        field("hours-hint").textContent = "Salon time";
        renderServices();
        renderSelections();
        renderHours();
        renderDates();
        void loadDates();
    } catch {
        field("category-hint").textContent = `Online booking is unavailable right now. ${phoneHelp}`;
        return;
    }

    categoryGroup.addEventListener("change", () => {
        const previous = new Set(chosenServices().map(({ id }) => id));
        renderServices(previous);
        if (chosenServices().length !== previous.size) changeServices();
    });
    serviceGroup.addEventListener("change", changeServices);
    technician.addEventListener("change", () => {
        uncertain = false;
        renderTechnicians();
        void loadDates();
    });
    dateGroup.addEventListener("change", () => {
        hideError("date");
        if (status.classList.contains("is-error")) showStatus("");
        uncertain = false;
        void loadSlots();
    });
    timeGroup.addEventListener("change", () => {
        hideError("time");
        if (status.classList.contains("is-error")) showStatus("");
        uncertain = false;
        renderSummary();
    });
    window.addEventListener("focus", refreshAvailability);
    window.setInterval(() => {
        if (!document.hidden) refreshAvailability();
    }, 30_000);
    document.querySelectorAll(".picker-arrow").forEach((button) => {
        button.addEventListener("click", () => dateGroup.scrollBy({
            left: Number(button.dataset.scroll) * dateGroup.clientWidth * 0.8, behavior: "smooth",
        }));
    });
}

void start();
