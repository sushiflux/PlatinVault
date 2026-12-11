namespace PlatinVault.SteamLocal;

/// <summary>
/// The one place that knows where Steam serves achievement icons. The local schema only holds file names, and the remote lists
/// (Community XML, Web API) hand out full URLs that may still point at CDN hosts Steam has retired.
/// <para>
/// Newer games (checked 2026-12-11: apps 5133900, 5472080) answer 404 on <c>cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/…</c>,
/// while <c>shared.steamstatic.com/community_assets/images/apps/…</c> serves every game checked, old and new. A broken icon at the
/// moment of an unlock breaks the popup, so every URL we build or pass on goes through here.
/// </para>
/// </summary>
public static class SteamAchievementIcons
{
    /// <summary>Host and path prefix of the current icon location (no trailing slash).</summary>
    public const string BaseUrl = "https://shared.steamstatic.com/community_assets/images/apps";

    private const string NewHost = "shared.steamstatic.com";
    private const string LegacyPathMarker = "/steamcommunity/public/images/apps/";
    private const string NewPathMarker = "/community_assets/images/apps/";

    /// <summary>The icon URL of a file name from the local schema; empty when there is no file name.</summary>
    public static string Build(uint appId, string? file) =>
        string.IsNullOrWhiteSpace(file) ? string.Empty : $"{BaseUrl}/{appId}/{file.Trim()}";

    /// <summary>
    /// Rewrites an achievement icon URL on a retired Steam CDN host (<c>cdn.*.steamstatic.com</c>, <c>steamcdn-a.akamaihd.net</c>,
    /// <c>media.steampowered.com</c>, <c>shared.*.steamstatic.com</c>) to <see cref="BaseUrl"/>. Anything else is returned untouched: empty
    /// values, URLs of other hosts, local paths, and URLs that already use the current host. Safe to call repeatedly.
    /// </summary>
    public static string Normalize(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return url ?? string.Empty;
        if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")) return url;

        var host = uri.Host.ToLowerInvariant();
        if (host == NewHost) return url;

        var path = uri.AbsolutePath;
        string? rest = null;
        if (IsLegacyHost(host) && path.StartsWith(LegacyPathMarker, StringComparison.Ordinal))
            rest = path[LegacyPathMarker.Length..];
        else if (IsSharedAlias(host) && path.StartsWith(NewPathMarker, StringComparison.Ordinal))
            rest = path[NewPathMarker.Length..];

        // Keep a query string (some CDN URLs carry one); the fragment never matters for an image request
        return rest is null ? url : $"{BaseUrl}/{rest}{uri.Query}";
    }

    private static bool IsLegacyHost(string host) =>
        host is "steamcdn-a.akamaihd.net" or "media.steampowered.com" or "cdn.akamai.steamstatic.com"
        || (host.StartsWith("cdn.", StringComparison.Ordinal) && host.EndsWith(".steamstatic.com", StringComparison.Ordinal));

    /// <summary>Hosts like shared.cloudflare.steamstatic.com redirect to the shared host; skip the redirect.</summary>
    private static bool IsSharedAlias(string host) =>
        host.StartsWith("shared.", StringComparison.Ordinal) && host.EndsWith(".steamstatic.com", StringComparison.Ordinal);
}
