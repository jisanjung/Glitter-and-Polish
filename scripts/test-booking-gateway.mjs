import assert from "node:assert/strict";
import { test } from "node:test";
import { bookingProxy } from "../server/salon-booking-proxy.js";

function responseStub() {
    return {
        headers: new Headers(),
        setHeader(name, value) { this.headers.set(name, value); },
        end(payload) { this.body = JSON.parse(payload); },
    };
}

test("the booking gateway forwards both date-window and single-date availability", async (context) => {
    const key = "fictional-private-test-key";
    const calls = [];
    context.mock.method(globalThis, "fetch", async (url, options) => {
        calls.push({ url, options });
        return Response.json(url.searchParams.has("view")
            ? { dates: [{ date: "2027-02-10", available: false }, { date: "2027-02-11", available: true }] }
            : { date: "2027-02-11", slots: [{ start: "10:00", end: "10:45" }] });
    });
    const availability = bookingProxy("availability", {
        VITE_SALON_STUDIO_BOOKING: "1", SALON_STUDIO_BOOKING_URL: "https://studio.example.test", SALON_STUDIO_BOOKING_TOKEN: key,
    });
    async function lookup(query) {
        const response = responseStub();
        await availability({ method: "GET", url: `/api/salon-booking/availability?${query}` }, response);
        assert.equal(response.statusCode, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        return response.body;
    }

    const dates = await lookup("view=dates&serviceIds=1&technicianId=7&ignored=1");
    assert.deepEqual(dates.dates.map(({ available }) => available), [false, true]);
    const day = await lookup("date=2027-02-11&serviceIds=1");
    assert.equal(day.slots[0].start, "10:00");
    assert.deepEqual(calls.map(({ url }) => [url.pathname, [...url.searchParams]]), [
        ["/api/booking/availability", [["view", "dates"], ["serviceIds", "1"], ["technicianId", "7"]]],
        ["/api/booking/availability", [["date", "2027-02-11"], ["serviceIds", "1"]]],
    ]);
    assert.ok(calls.every(({ options }) => options.headers.Authorization === `Bearer ${key}`));
    assert.ok(!JSON.stringify({ dates, day }).includes(key));
});

test("the booking gateway sends the same request ID on retry and returns the Studio receipt", async (context) => {
    const token = "fictional-server-only-booking-token";
    const requestBody = {
        requestId: "9682341f-f837-4e1c-9dc0-422407673a67",
        date: "2027-02-11", start: "10:00", serviceIds: [1], technicianId: null,
        name: "Test Guest", email: "guest@example.test", phone: "2025550147", notes: "",
    };
    const receipt = {
        reference: "4ad76657-c768-478b-972b-063b7608d3fe",
        date: "2027-02-11", start: "10:00", end: "10:45", technicianId: 1, status: "pending",
    };
    const upstream = context.mock.method(globalThis, "fetch", async (_url, options) => {
        const replayed = upstream.mock.callCount() > 0;
        assert.deepEqual(JSON.parse(options.body), requestBody);
        return Response.json({ ...receipt, replayed }, { status: replayed ? 200 : 201 });
    });
    const submit = bookingProxy("requests", {
        VITE_SALON_STUDIO_BOOKING: "1", SALON_STUDIO_BOOKING_URL: "https://studio.example.test",
        SALON_STUDIO_BOOKING_TOKEN: token,
    });
    const request = {
        method: "POST",
        headers: { host: "salon.example.test", origin: "https://salon.example.test", "content-type": "application/json" },
        body: requestBody,
    };
    const first = responseStub();
    const retry = responseStub();
    await submit(request, first);
    await submit(request, retry);

    assert.equal(first.statusCode, 201);
    assert.deepEqual(first.body, { ...receipt, replayed: false });
    assert.equal(retry.statusCode, 200);
    assert.deepEqual(retry.body, { ...receipt, replayed: true });
    assert.equal(upstream.mock.callCount(), 2);
    for (const { arguments: [url, options] } of upstream.mock.calls) {
        assert.equal(url.href, "https://studio.example.test/api/booking/requests");
        assert.equal(options.method, "POST");
        assert.equal(options.headers.Authorization, `Bearer ${token}`);
        assert.equal(options.redirect, "error");
    }
    for (const response of [first, retry]) {
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.has("authorization"), false);
    }
});

test("disabling integrated booking prevents the gateway from forwarding a request", async (context) => {
    const upstream = context.mock.method(globalThis, "fetch", async () => Response.json({}));
    const submit = bookingProxy("requests", {
        VITE_SALON_STUDIO_BOOKING: "0", SALON_STUDIO_BOOKING_URL: "https://studio.example.test",
        SALON_STUDIO_BOOKING_TOKEN: "fictional-server-only-booking-token",
    });
    const response = responseStub();

    await submit({ method: "POST" }, response);

    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.body, { error: "booking_unavailable" });
    assert.equal(upstream.mock.callCount(), 0);
});
