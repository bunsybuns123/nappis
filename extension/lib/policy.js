export function allowedPage(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "file:") return /\/demo\/(index|game)\.html$/.test(url.pathname);
    if (!["https:", "http:"].includes(url.protocol)) return false;
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return true;
    return url.protocol === "https:" &&
      (url.hostname === "nappistaituri.fi" || url.hostname.endsWith(".nappistaituri.fi"));
  } catch {
    return false;
  }
}

/** Automatic navigation stays in the course opened by the user. */
export function gameScope(value) {
  if (!allowedPage(value)) throw new Error("Avaa Näppistaiturin harjoitus.");
  const url = new URL(value);
  const course = url.pathname.match(/^\/applet\/([a-z0-9_-]+)\/[a-z0-9_-]+\/?$/i)?.[1];
  const demo = /\/demo\/game\.html$/.test(url.pathname) &&
    (url.protocol === "file:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  if (!course && !demo) throw new Error("Avaa ensin pelin oppitunti.");
  if (course === "test") throw new Error("Automaattinen tila on tarkoitettu harjoituspeleihin.");
  return {origin: url.origin, course, initialLesson: url.pathname, demoUrl: demo ? url.href : null};
}

export function inGameScope(value, scope) {
  try {
    const url = new URL(value);
    if (!allowedPage(value)) return false;
    if (scope.demoUrl) return url.href === scope.demoUrl;
    return url.origin === scope.origin && (url.pathname === "/studying" ||
      url.pathname.startsWith(`/applet/${scope.course}/`) &&
      /^\/applet\/[a-z0-9_-]+\/[a-z0-9_-]+\/?$/i.test(url.pathname));
  } catch {return false;}
}

export function publicStatus(status) {
  const {text, ...rest} = status;
  return rest;
}
