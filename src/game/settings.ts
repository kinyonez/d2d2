/** An on/off setting of the player's, kept in localStorage; `fallback` until it is first changed. */
export function loadSwitch(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'on';
  } catch {
    return fallback;
  }
}

export function saveSwitch(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? 'on' : 'off');
  } catch {
    // Private mode and the like: the setting lasts until the page closes.
  }
}
