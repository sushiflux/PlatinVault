using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Net.Http.Headers;

namespace Companion.Api;

/// <summary>
/// Cache headers of the built React app. Without a <c>Cache-Control</c> header a browser may keep a response "fresh" by heuristic
/// (a share of the time since <c>Last-Modified</c>) and never ask the server again. For <c>index.html</c> (served for <c>/</c> and for
/// every client-side route such as <c>/overlay</c>) that means an updated program keeps running the old page and the old hashed
/// bundle it names - the WebView2 window of the Windows program showed the previous version's popup after an update that way.
/// <list type="bullet">
/// <item><c>/assets/*</c> (Vite names these files after their content, so one name is one content): cached for a year, immutable.</item>
/// <item>Everything else (<c>index.html</c> and the SPA fallback, <c>theme-init.js</c>, icons, sounds): <c>no-cache</c> = the browser
/// keeps a copy but asks with the ETag every time (a cheap <c>304</c> on this machine), so a change is seen at once.</item>
/// </list>
/// </summary>
public static class StaticAssetCaching
{
    public const string Immutable = "public, max-age=31536000, immutable";
    public const string Revalidate = "no-cache";

    private const string AssetsPrefix = "/assets/";
    private const string IndexFile = "index.html";

    /// <summary>
    /// The header value for a served file. The decision uses the FILE as well as the request path: an unknown path under
    /// <c>/assets/</c> falls back to <c>index.html</c>, which must never be cached for a year under that address.
    /// </summary>
    public static string CacheControlFor(PathString requestPath, string fileName) =>
        !string.Equals(fileName, IndexFile, StringComparison.OrdinalIgnoreCase)
        && requestPath.StartsWithSegments(AssetsPrefix.TrimEnd('/'), StringComparison.Ordinal)
            ? Immutable
            : Revalidate;

    /// <summary>Static file options shared by <c>UseStaticFiles</c> and the SPA fallback.</summary>
    public static StaticFileOptions Options { get; } = new()
    {
        OnPrepareResponse = ctx =>
            ctx.Context.Response.Headers[HeaderNames.CacheControl] = CacheControlFor(ctx.Context.Request.Path, ctx.File.Name),
    };
}
