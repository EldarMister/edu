/** The server of ordo + gives them itself, so the test app opens the test ones; the demo, which has no server, opens the test ones too. */
const site = process.env.EXPO_PUBLIC_API_URL || 'https://ordo-dev.up.railway.app';

export const PAPERS = { terms: `${site}/terms.html`, privacy: `${site}/privacy.html` };
