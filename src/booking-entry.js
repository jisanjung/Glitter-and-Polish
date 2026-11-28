if (import.meta.env.VITE_SALON_STUDIO_BOOKING === "1") {
    import("./booking-live.js");
} else {
    import("./booking.js");
}
