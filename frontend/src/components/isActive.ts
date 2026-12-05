// Hovered on a computer, pressed on a phone. `hovered` only exists on web.
export function isActive(state: { pressed: boolean; hovered?: boolean }): boolean {
  return state.pressed || state.hovered === true;
}
