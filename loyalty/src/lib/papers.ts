/** The server of ordo + gives them itself, so the test app opens the test ones; without a server they are on the site of EDU POS. */
const site = process.env.EXPO_PUBLIC_API_URL || 'https://edu-pos.com/ordo';

export const PAPERS = { terms: `${site}/terms.html`, privacy: `${site}/privacy.html` };
