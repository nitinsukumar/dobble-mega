/** The server said no, or (status 0) couldn't be reached. */
export class Refused extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export const unreached = (e: unknown) => e instanceof Refused && (!e.status || e.status >= 500);
