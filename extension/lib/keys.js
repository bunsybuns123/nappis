const punctuation = {
  " ": ["Space", 32, false],
  ".": ["Period", 190, false],
  ",": ["Comma", 188, false],
  ":": ["Period", 190, true],
  ";": ["Comma", 188, true],
  "-": ["Slash", 189, false],
  "_": ["Slash", 189, true],
  "!": ["Digit1", 49, true],
  '"': ["Digit2", 50, true],
  "#": ["Digit3", 51, true],
  "%": ["Digit5", 53, true],
  "&": ["Digit6", 54, true],
  "/": ["Digit7", 55, true],
  "(": ["Digit8", 56, true],
  ")": ["Digit9", 57, true],
  "=": ["Digit0", 48, true],
  "+": ["Minus", 187, false],
  "?": ["Minus", 187, true],
  "'": ["Backslash", 222, false],
  "*": ["Backslash", 222, true],
  "<": ["IntlBackslash", 226, false],
  ">": ["IntlBackslash", 226, true],
  "ä": ["Quote", 222, false],
  "Ä": ["Quote", 222, true],
  "ö": ["Semicolon", 186, false],
  "Ö": ["Semicolon", 186, true],
  "å": ["BracketLeft", 219, false],
  "Å": ["BracketLeft", 219, true]
};

/** CDP rawKeyDown -> char -> keyUp supports legacy keypress handlers too. */
export function keyEvents(character) {
  if (character === "\n" || character === "\r") {
    return events("Enter", "Enter", 13, 0, "\r");
  }
  if (character === "\t") return events("Tab", "Tab", 9, 0, null);
  if (/^[a-z]$/i.test(character)) {
    const upper = character.toUpperCase();
    return events(character, `Key${upper}`, upper.charCodeAt(0), character === upper ? 8 : 0, character);
  }
  if (/^\d$/.test(character)) {
    return events(character, `Digit${character}`, character.charCodeAt(0), 0, character);
  }
  const mapping = punctuation[character];
  if (mapping) return events(character, mapping[0], mapping[1], mapping[2] ? 8 : 0, character);
  // Unicode characters retain their text even without a physical FI key mapping.
  return events(character, "", 0, 0, character);
}

/** Non-text keys are permitted only for a verified star on that keycap. */
export function physicalKeyEvents(code) {
  const keys={Tab:["Tab",9,0],CapsLock:["CapsLock",20,0],ShiftLeft:["Shift",16,8],ShiftRight:["Shift",16,8],BracketRight:["Dead",221,0]};
  const key=keys[code];
  if(!key)throw new Error("Unrecognized physical key.");
  const sequence=events(key[0],code,key[1],key[2],null);
  if(code.startsWith("Shift")) {
    for(const event of sequence)event.location=code==="ShiftRight"?2:1;
    sequence.at(-1).modifiers=0;
  }
  return sequence;
}

function events(key, code, virtualKey, modifiers, text) {
  const base = {key, code, windowsVirtualKeyCode: virtualKey, modifiers};
  const result = [{...base, type: "rawKeyDown"}];
  if (text !== null) {
    result.push({...base, type: "char", text, unmodifiedText: text, windowsVirtualKeyCode: text.codePointAt(0)});
  }
  result.push({...base, type: "keyUp"});
  return result;
}

export function normalizedText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").normalize("NFC");
}

export function characterDelay(speed) {
  const safeSpeed = Number.isFinite(Number(speed)) ? Number(speed) : 360;
  return 60_000 / Math.min(1800, Math.max(120, safeSpeed));
}
