// How long attendance selfies are kept before they are deleted automatically.
// Change it with PHOTO_KEEP_DAYS in the Vercel settings. The attendance record itself is kept.
const asked = Number(process.env.PHOTO_KEEP_DAYS);
export const PHOTO_KEEP_DAYS = Number.isInteger(asked) && asked >= 7 && asked <= 365 ? asked : 90;
