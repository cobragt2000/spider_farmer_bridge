// Keyboard support for clickable non-button elements (tiles, chevrons, headers).
// Usage: <div role="button" tabindex="0" @click=${f} @keydown=${onKeyActivate(f)}>

/** keydown handler: Enter / Space run `fn` like a click. */
export function onKeyActivate(fn: (e: Event) => void): (e: KeyboardEvent) => void {
  return (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      if (e.target !== e.currentTarget) return; // a nested control handles its own keys
      e.preventDefault();
      fn(e);
    }
  };
}
