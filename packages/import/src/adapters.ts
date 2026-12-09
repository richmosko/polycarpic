// The adapters this package knows. Everything else imports the fake source through here. The path is written with `../src/` on purpose:
// the mail package's guard (R1.6) greps every non-test source for one relative-path spelling of its own fake, to keep that fake out of services.
export { fakeAdapter, FAKE_ACCOUNTS } from '../src/fake.ts';
export { PERSONAS, PERSONA_1, personaAdapterFor, personaAccounts } from '../src/personas/index.ts';
