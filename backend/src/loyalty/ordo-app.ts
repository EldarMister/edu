const env = (name: string, own: string) => process.env[name]?.trim() || own;

/**
 * Who ordo + is to Google and Apple. These ids are open: they can be read in the app itself, so the environment only
 * replaces them. The keys are secret and live in the environment alone.
 */
export const ordoApp = {
  /** The client of type «Web application»: the phone asks Google for a token made out to it. */
  googleClientId: () => env('ORDO_GOOGLE_CLIENT_ID', '1061928559886-tcolq6aqu83706prjmqrb6hv0j8lcpmt.apps.googleusercontent.com'),
  /** The bundle id of the iPhone app. */
  appleClientId: () => env('ORDO_APPLE_CLIENT_ID', 'ordo.plus'),
  appleTeamId: () => env('ORDO_APPLE_TEAM_ID', 'S74VSV2S2U'),
  /** The key «Sign in with Apple». */
  appleKeyId: () => env('ORDO_APPLE_KEY_ID', '75Y3NH97R4'),
};
