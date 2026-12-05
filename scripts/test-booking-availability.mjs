import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

function installStudioFixture() {
    const catalog = {
        services: [
            { id: 1, name: "Regular Manicure", durationMinutes: 30 },
            { id: 3, name: "Gel Manicure", durationMinutes: 60 },
            { id: 2, name: "Regular Pedicure", durationMinutes: 45 },
        ],
        technicians: [
            { id: 11, name: "Weekend technician", serviceIds: [3, 1] },
            { id: 22, name: "Weekday technician", serviceIds: [1, 2, 3] },
        ],
        timeZone: "America/New_York", bookingWindowDays: 3,
    };
    const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    window.pending = [];
    window.bookings = [];
    window.fetch = (url, options) => {
        if (url.endsWith("/requests") && options.method === "POST") {
            const booking = JSON.parse(options.body);
            bookings.push(booking);
            return Promise.resolve(response({
                reference: "TEST-REQUEST", date: booking.date, start: booking.start, end: "12:45",
                technicianId: booking.technicianId, status: "pending", replayed: false,
            }, 201));
        }
        if (url.endsWith("/catalog")) return Promise.resolve(response(catalog));
        const params = new URL(url, location.href).searchParams;
        // Deliberately deliver aborted requests so the form must ignore stale responses.
        return new Promise((resolve) => pending.push({ params, reply: (body, status = 200) => {
            resolve(response(body, status));
        } }));
    };
}

async function exerciseForm() {
    const check = (condition, description) => { if (!condition) throw Error(description); };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const tech = document.querySelector("#technician");
    const chooseTech = (value) => {
        tech.value = value;
        tech.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const dates = () => [...document.querySelectorAll('#date-group input[name="date"]')];
    const available = () => dates().filter(input => !input.disabled).map(input => input.value).join(",");
    const take = (view, technician, serviceIds) => {
        const index = pending.findIndex(({ params }) =>
            (params.get("view") || "slots") === view && params.get("technicianId") === technician &&
            params.get("serviceIds") === serviceIds);
        check(index >= 0, `Missing ${view} request for technician ${technician}, services ${serviceIds}`);
        return pending.splice(index, 1)[0];
    };

    await settle();
    const [first, second, third] = dates().map(input => input.value);
    check(first && third && !available(), "Unverified dates should start disabled");
    chooseTech("11");
    const slow = take("dates", "11", "1");
    chooseTech("22");
    const current = take("dates", "22", "1");
    check(!available(), "Pending technician lookup exposed unverified dates");
    current.reply({ dates: [{ date: first, available: false }, { date: second, available: true }] });
    await settle();
    slow.reply({ dates: [{ date: first, available: true }, { date: third, available: true }] });
    await settle();
    check(available() === second, "Only the current technician’s confirmed date should be offered");
    check(!pending.length, "Checking a technician alone should not request bookable times");

    chooseTech("11");
    take("dates", "11", "1").reply({}, 503);
    await settle();
    check(!available(), "A failed availability check exposed dates");
    const refresh = [...document.querySelectorAll("button")].find(b => /refresh dates/i.test(b.textContent));
    check(refresh && !refresh.disabled, "Date check should offer a retry");
    refresh.click();
    take("dates", "11", "1").reply({ dates: [{ date: first, available: true }] });
    await settle();
    check(available() === first, "Date retry should restore only confirmed availability");

    document.querySelector('input[name="category"][value="manicure"]').click();
    document.querySelector('input[name="item"][value="3"]').click();
    take("dates", "11", "3").reply({ dates: [{ date: first, available: true }] });
    await settle();
    dates()[0].click();
    const slots = take("slots", "11", "3");
    check(slots.params.get("date") === first, "Slot lookup should include the selected day");
    slots.reply({ date: first, slots: [{ start: "11:00", end: "12:00" }] });
    await settle();
    check(document.querySelector('input[name="time"][value="11:00"]'), "Verified time missing");

    document.querySelector('input[name="time"][value="11:00"]').click();
    window.dispatchEvent(new Event("focus"));
    await settle();
    take("dates", "11", "3").reply({ dates: [{ date: first, available: true }] });
    await settle();
    take("slots", "11", "3").reply({ date: third, slots: [{ start: "11:00", end: "12:00" }] });
    await settle();
    check(!document.querySelector('input[name="time"]'), "A mismatched refresh left a stale time selectable");
    const refreshTimes = [...document.querySelectorAll("button")].find(b => /refresh times/i.test(b.textContent));
    check(refreshTimes, "Slot check should offer a retry");
    refreshTimes.click();
    take("slots", "11", "3").reply({ date: first, slots: [] });
    await settle();
    check(/no available times/i.test(document.querySelector("#time-group").textContent),
        "A successful empty slot response should replace the retry message");

    document.querySelector('input[name="category"][value="pedicure"]').click();
    document.querySelector('input[name="item"][value="2"]').click();
    await settle();
    check(!available() && !document.querySelector('input[name="time"]'),
        "An incompatible selection should clear the technician’s times");
    check(!pending.length, "An explicit technician choice must not silently send a pooled request");
    document.querySelector('input[name="item"][value="3"]').click();
    chooseTech("");
    const pooled = take("dates", null, "2");
    pooled.reply({ dates: [{ date: second, available: true }] });
    await settle();
    check(available() === second, "Explicit Any available tech should restore pooled availability");

    chooseTech("22");
    take("dates", "22", "2").reply({ dates: [{ date: second, available: true }] });
    await settle();
    document.querySelector('input[name="item"][value="3"]').click();
    take("dates", "22", "3,2").reply({ dates: [{ date: second, available: true }] });
    await settle();
    dates().find(input => input.value === second).click();
    take("slots", "22", "3,2").reply({ date: second, slots: [{ start: "11:00", end: "12:45" }] });
    await settle();
    document.querySelector('input[name="time"][value="11:00"]').click();
    const form = document.querySelector("#bookingForm");
    form.elements.name.value = "Test Guest";
    form.elements.email.value = "guest@example.com";
    form.elements.phone.value = "123";
    form.requestSubmit();
    await settle();
    check(form.elements.phone.getAttribute("aria-invalid") === "true" && !bookings.length,
        "Invalid phone should keep the request local");
    check(tech.value === "22" && dates().some(input => input.checked && input.value === second) &&
        form.querySelector('input[name="time"]:checked')?.value === "11:00" &&
        form.querySelectorAll('input[name="item"]:checked').length === 2,
        "Validation should preserve the technician, both services, and the selected appointment time");

    form.elements.phone.value = "4845550123";
    form.elements.phone.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    await settle();
    const [request] = bookings;
    check(bookings.length === 1 && request.serviceIds.join(",") === "3,2" && request.technicianId === 22 &&
        request.date === second && request.start === "11:00" && request.requestId,
        "The booking should submit exactly the selected services, technician, date, and time");
    check(form.querySelector(".form-status.is-success")?.textContent.includes("TEST-REQUEST"),
        "The confirmation should show the Studio receipt");
    check(!form.querySelector("input:checked") && !form.elements.name.value && tech.value === "" && !available(),
        "After a successful request the form should clear selections and unverified availability");
}

test("the booking form only offers dates and times verified for the selected technician", async (t) => {
    const temporary = await mkdtemp(join(tmpdir(), "gpm-availability-"));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const root = fileURLToPath(new URL("../", import.meta.url));
    const bundle = await build({ root, configFile: false, logLevel: "silent", build: {
        write: false, lib: { entry: join(root, "src/booking-live.js"), name: "booking", formats: ["iife"] },
    } });
    const page = (await readFile(join(root, "book.html"), "utf8"))
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
        .replace("<head>", '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'">');
    const scripts = [
        `(${installStudioFixture})();`, bundle[0].output[0].code,
        `(${exerciseForm})().then(() => { document.title = "PASS"; }, error => { document.title = error.message; });`,
    ].map(code => `<script>${code}</script>`).join("\n");
    const path = join(temporary, "booking.html");
    await writeFile(path, page.replace("</body>", () => scripts + "</body>"));

    const chrome = process.env.CHROME_BIN || (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
    const { stdout } = await promisify(execFile)(chrome, [
        "--headless", "--disable-gpu", "--disable-background-networking", "--no-first-run",
        `--user-data-dir=${join(temporary, "profile")}`, "--virtual-time-budget=1000", "--dump-dom",
        pathToFileURL(path).href,
    ], { timeout: 30000 });
    assert.equal(stdout.match(/<title>([^<]*)<\/title>/)?.[1], "PASS");
});
