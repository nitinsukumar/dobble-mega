/** Who's been let in, remembered on the phone so it still knows without a connection. Apart from the rest, for the home page. */
const pass = (id: number) => `innings.in.${id}`;
export const letIn = (id: number): boolean => { try { return !!localStorage.getItem(pass(id)); } catch { return false; } };
export const setLetIn = (id: number, yes: boolean) => { try { if (yes) localStorage.setItem(pass(id), '1'); else localStorage.removeItem(pass(id)); } catch { /* private mode */ } };
