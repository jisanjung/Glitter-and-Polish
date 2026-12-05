import assert from "node:assert/strict";
import { test } from "node:test";
import { CATEGORIES, groupBookingServices } from "../src/services.js";

test("the Studio catalog keeps all service IDs in the corresponding category and add-on section", () => {
    const cases = {
        manicure: {
            services: ["Cut & File (Manicure)", "Dip Powder", "Fix", "Gel Full Set", "Gel Polish Change w/Soak off"],
            addons: ["Gel French /American Add-on", "Manicure Add-on – Chrome", "Reg. French / American"],
        },
        pedicure: { services: ["Cut & File (Pedicure)"], addons: ["Pedicure Add-on – Callus Treatment"] },
        waxing: { services: ["Waxing – Toes"], addons: [] },
        kids: { services: ["Kids’ Gel Manicure (9 & Under)"], addons: ["Kids’ Add-on – Design (9 & Under)"] },
        other: { services: ["A new studio service"], addons: [] },
    };
    let nextId = 100;
    const expected = Object.entries(cases).map(([category, sections]) => [category, {
        services: sections.services.map((name) => ({ id: nextId++, name, durationMinutes: 20 })),
        addons: sections.addons.map((name) => ({ id: nextId++, name, durationMinutes: 10 })),
    }]);
    const catalog = expected.flatMap(([, { services, addons }]) => [...services, ...addons]);
    const groups = groupBookingServices(catalog);

    assert.deepEqual([...groups].map(([id, { services, addons }]) => [id, { services, addons }]), expected);
});

test("the fallback booking catalog also leaves out Bikini waxing", () => {
    const names = CATEGORIES.flatMap(({ services, addons }) => [...services, ...addons].map(({ name }) => name));
    assert.ok(names.every((name) => !/bikini/i.test(name)));
});
