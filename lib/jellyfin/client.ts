export type JellyfinAuthResult = {
  userId: string;
  username: string;
  isAdmin: boolean;
};

const JELLYFIN_TIMEOUT_MS = 10_000;

export class JellyfinClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async healthCheck(): Promise<void> {
    // /System/Info (not /Info/Public) so an invalid API key fails the check
    const url = `${this.baseUrl.replace(/\/$/, "")}/System/Info`;
    const response = await fetch(url, {
      headers: {
        Authorization: getJellyfinAuthHeader(this.apiKey)
      },
      signal: AbortSignal.timeout(JELLYFIN_TIMEOUT_MS)
    });

    if (!response.ok) {
      throw new Error(`Jellyfin API error (${response.status})`);
    }
  }

  async searchMusic(type: "MusicAlbum" | "MusicArtist", term: string): Promise<JellyfinMusicItem[]> {
    const params = new URLSearchParams({ IncludeItemTypes: type, Recursive: "true", SearchTerm: term, Limit: "20" });
    const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/Items?${params}`, {
      headers: { Authorization: getJellyfinAuthHeader(this.apiKey) },
      signal: AbortSignal.timeout(JELLYFIN_TIMEOUT_MS)
    });
    if (!response.ok) {
      throw new Error(`Jellyfin API error (${response.status})`);
    }
    return ((await response.json()) as { Items?: JellyfinMusicItem[] }).Items ?? [];
  }
}

export type JellyfinMusicItem = { Id: string; ServerId: string; Name: string; AlbumArtist?: string };

type JellyfinAuthResponse = {
  User?: {
    Id?: string;
    Name?: string;
    Policy?: {
      IsAdministrator?: boolean;
    };
  };
};

// Jellyfin 12 only accepts the standard Authorization header, not X-Emby-Token / X-Emby-Authorization
export const getJellyfinAuthHeader = (token?: string) => {
  const deviceId = "songarr-web";
  const base = `MediaBrowser Client="Songarr", Device="Web", DeviceId="${deviceId}", Version="0.1.0"`;
  return token ? `${base}, Token="${token}"` : base;
};

export const authenticateWithJellyfin = async (
  jellyfinUrl: string,
  username: string,
  password: string
): Promise<JellyfinAuthResult> => {
  const url = `${jellyfinUrl.replace(/\/$/, "")}/Users/AuthenticateByName`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: getJellyfinAuthHeader()
    },
    body: JSON.stringify({ Username: username, Pw: password }),
    signal: AbortSignal.timeout(JELLYFIN_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error("Invalid Jellyfin credentials");
  }

  const payload = (await response.json()) as JellyfinAuthResponse;
  const user = payload.User;

  if (!user?.Id || !user.Name) {
    throw new Error("Jellyfin did not return user details");
  }

  return {
    userId: user.Id,
    username: user.Name,
    isAdmin: Boolean(user.Policy?.IsAdministrator)
  };
};
