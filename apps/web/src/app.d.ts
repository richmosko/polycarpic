import type { ShellSession } from './lib/shell/session';

declare global {
  namespace App {
    interface Locals {
      session?: ShellSession;
      /** Server-only: the __Host-poly_handle cookie's value, the only thing web enters a transaction with. Never serialised to a page. */
      handle?: string;
      /** True while the database says this user must set up a second step (the gate); the page then loads no entity data. */
      secondStepRequired?: boolean;
      /** How many of the user's entities the database leaves out until they set up MFA (POLY-166). A number only: web learns no more. */
      lockedCount?: number;
    }
  }
}

export {};
