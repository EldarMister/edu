/** The server of ordo + gives them itself, so the test app opens the test ones. Both shops ask for an address that opens without the app. */
const site = process.env.EXPO_PUBLIC_API_URL || 'https://ordo.edu-pos.com';

export const PAPERS = { terms: `${site}/terms.html`, privacy: `${site}/privacy.html` };
