/**
 * Publish destinations as DATA, the server side (wave 8 `publish`; sources-plan.md §3.3 with sources-verify C1, C12, C17; decisions
 * «sources» B). No Node API. The FORM of each destination (fields, accepted formats, thumbnail rules) is core's PUBLISH_RULES
 * (publishContract.ts), because the web reads it and does not import this package; this file holds what only the server needs:
 * how the owner signs in, the exact hosts the adapter may contact, and the endpoints as read (research C1, 2026-11-26).
 * LEAD-OWNED: a change of a row is a lead decision. IDs equal core PUBLISH_DESTINATIONS (apps/server/src/publishContracts.test.ts).
 *
 * - YouTube: OAuth for a Desktop-app client the OWNER made in their own Google Cloud project (nobody here registers anything),
 *   loopback redirect `http://127.0.0.1:<port 0>/callback` with PKCE S256 and a random `state`, the narrowest scope
 *   `youtube.upload`. Refresh token in the connector store (`publish.youtube.token`, 0600, never backed up); access tokens in memory.
 *   Every request goes through the safe downloader's floor (connectors/fetch.ts safeOpen) bound to `apiHosts`.
 * - Folder: a folder on this computer (or a mounted drive) the owner or, in open mode, an agent set (verify D7); create-only writes.
 */
export interface DestinationDescriptor {
  id: 'youtube' | 'folder'; version: number;
  name: { he: string; en: string }; home: string;
  auth:
    | { kind: 'oauth-loopback-pkce'; authorizeUrl: string; tokenUrl: string; scopes: string[]; redirectPath: '/callback'; testingExpiryDays: number; clientType: 'Desktop app'; consoleUrl: string }
    | { kind: 'folder' };
  /** YouTube's endpoints as read (research C1); the adapter builds every URL from these (the proof's double replaces the bases) */
  endpoints?: { uploadVideos: string; thumbnailsSet: string; videosList: string; watch: string };
  /** exact hosts the adapter may contact (every hop); none for a folder */
  apiHosts: string[];
  limits: { uploadsPerDay: number | null; source: string; confirmed: boolean }[];
}

export const YOUTUBE: DestinationDescriptor = {
  id: 'youtube', version: 1, name: { he: 'YouTube', en: 'YouTube' }, home: 'https://www.youtube.com',
  auth: {
    kind: 'oauth-loopback-pkce',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: ['https://www.googleapis.com/auth/youtube.upload'],
    redirectPath: '/callback',
    testingExpiryDays: 7,
    clientType: 'Desktop app',
    consoleUrl: 'https://console.cloud.google.com/apis/credentials',
  },
  endpoints: {
    uploadVideos: 'https://www.googleapis.com/upload/youtube/v3/videos',
    thumbnailsSet: 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set',
    videosList: 'https://www.googleapis.com/youtube/v3/videos',
    watch: 'https://www.youtube.com/watch?v=',
  },
  apiHosts: ['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com'],
  limits: [{ uploadsPerDay: 100, source: 'developers.google.com/youtube/v3/determine_quota_cost "100 videos.insert calls" (default project quota, read 2026-11-26)', confirmed: false }],
};
export const FOLDER: DestinationDescriptor = {
  id: 'folder', version: 1, name: { he: 'תיקייה', en: 'Folder' }, home: '',
  auth: { kind: 'folder' }, apiHosts: [], limits: [],
};
export const DESTINATION_DESCRIPTORS: readonly DestinationDescriptor[] = [YOUTUBE, FOLDER];
export const destinationDescriptor = (id: string): DestinationDescriptor | undefined => DESTINATION_DESCRIPTORS.find((d) => d.id === id);
