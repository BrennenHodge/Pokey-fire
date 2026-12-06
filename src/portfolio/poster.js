// The share picture is drawn on a canvas, which only the browser has (poster.web.js).
// The Android and iOS apps share the link on its own.
export const posterSupported = false;
export const renderPoster = async () => null;
export const posterBlob = async () => null;
export const posterDataUrl = async () => null;
