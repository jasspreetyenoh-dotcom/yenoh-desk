// Labels shared by the Samples pages.
export const STATE_CHIP = {
  ok: ["green", "Live"],
  pin: ["green", "Live · PIN"],
  off: ["grey", "Switched off"],
  expired: ["red", "Expired"],
  missing: ["grey", "Not on pages"],
};

// A moment as "20 Dec, 6:15 pm" in India time.
export const when = (ms) =>
  ms
    ? new Date(Number(ms)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "";
