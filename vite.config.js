import { defineConfig, loadEnv } from "vite";
import { resolve } from "path";
import { bookingProxy } from "./server/salon-booking-proxy.js";

function localBookingProxy(env) {
    function configure(server) {
        for (const route of ["catalog", "availability", "requests"]) {
            const pathname = `/api/salon-booking/${route}`;
            const proxy = bookingProxy(route, env);
            server.middlewares.use((req, res, next) => {
                if (req.url?.split("?")[0] === pathname) return void proxy(req, res);
                next();
            });
        }
    }
    return { name: "local-booking-proxy", configureServer: configure, configurePreviewServer: configure };
}

export default defineConfig(({ mode }) => {
    const directory = process.cwd();
    const env = { ...loadEnv(mode, directory, ["VITE_SALON_STUDIO_", "SALON_STUDIO_"]), ...process.env };
    return {
        plugins: [localBookingProxy(env)],
        build: {
            rollupOptions: {
                input: {
                    main: resolve(directory, "index.html"),
                    about: resolve(directory, "about.html"),
                    book: resolve(directory, "book.html"),
                },
            },
        },
    };
});
