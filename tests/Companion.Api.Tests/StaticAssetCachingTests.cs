using System.Net;
using Microsoft.AspNetCore.Http;

namespace Companion.Api.Tests;

/// <summary>
/// The built UI must never be kept "fresh" by heuristic: index.html (and the fallback for client routes like /overlay) is revalidated every
/// time, otherwise an updated program keeps showing the previous page and bundle from the browser's disk cache.
/// </summary>
public sealed class StaticAssetCachingTests
{
    [Theory]
    [InlineData("/index.html", "index.html", StaticAssetCaching.Revalidate)]
    [InlineData("/", "index.html", StaticAssetCaching.Revalidate)]
    [InlineData("/overlay", "index.html", StaticAssetCaching.Revalidate)]                     // SPA fallback
    [InlineData("/assets/missing-AbCd.js", "index.html", StaticAssetCaching.Revalidate)]      // unknown asset falls back to the page: never immutable
    [InlineData("/assets/index-z7v-zNKY.js", "index-z7v-zNKY.js", StaticAssetCaching.Immutable)]
    [InlineData("/assets/inter-latin-400-normal-C38fXH4l.woff2", "inter-latin-400-normal-C38fXH4l.woff2", StaticAssetCaching.Immutable)]
    [InlineData("/theme-init.js", "theme-init.js", StaticAssetCaching.Revalidate)]            // not content-hashed
    [InlineData("/sounds/kristall/gold.mp3", "gold.mp3", StaticAssetCaching.Revalidate)]
    [InlineData("/favicon.svg", "favicon.svg", StaticAssetCaching.Revalidate)]
    public void The_rule_decides_by_file_and_path(string path, string file, string expected) =>
        Assert.Equal(expected, StaticAssetCaching.CacheControlFor(new PathString(path), file));

    [Fact]
    public async Task The_real_server_sends_the_headers_for_the_page_the_fallback_and_the_hashed_files()
    {
        var web = Path.Combine(Path.GetTempPath(), "pv-webroot-" + Guid.NewGuid().ToString("N")[..10]);
        Directory.CreateDirectory(Path.Combine(web, "assets"));
        await File.WriteAllTextAsync(Path.Combine(web, "index.html"), "<html><script src=\"/assets/index-AbCd.js\"></script></html>");
        await File.WriteAllTextAsync(Path.Combine(web, "assets", "index-AbCd.js"), "console.log(1)");
        await File.WriteAllTextAsync(Path.Combine(web, "theme-init.js"), "// theme");
        try
        {
            await using var server = await TestServer.StartAsync(null, webRoot: web);

            foreach (var path in new[] { "/", "/index.html", "/overlay", "/games/some-game" })
            {
                using var page = await server.Client.GetAsync(path);
                Assert.Equal(HttpStatusCode.OK, page.StatusCode);
                Assert.Contains("index-AbCd.js", await page.Content.ReadAsStringAsync());
                Assert.Equal("no-cache", page.Headers.CacheControl?.ToString());
                // The copy the browser keeps can be revalidated: a validator is there
                Assert.NotNull(page.Headers.ETag);
            }

            // A missing hashed file is a plain 404 (the fallback only takes paths without an extension), never the page under an immutable address
            using var missing = await server.Client.GetAsync("/assets/not-there-AbCd.js");
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
            Assert.NotEqual(StaticAssetCaching.Immutable, missing.Headers.CacheControl?.ToString());

            using var script = await server.Client.GetAsync("/assets/index-AbCd.js");
            Assert.Equal(HttpStatusCode.OK, script.StatusCode);
            Assert.Equal(StaticAssetCaching.Immutable, script.Headers.CacheControl?.ToString());

            using var theme = await server.Client.GetAsync("/theme-init.js");
            Assert.Equal("no-cache", theme.Headers.CacheControl?.ToString());

            // Revalidation answers 304 while nothing changed
            using var again = new HttpRequestMessage(HttpMethod.Get, "/overlay");
            using var first = await server.Client.GetAsync("/overlay");
            again.Headers.IfNoneMatch.Add(first.Headers.ETag!);
            using var revalidated = await server.Client.SendAsync(again);
            Assert.Equal(HttpStatusCode.NotModified, revalidated.StatusCode);
        }
        finally
        {
            try { Directory.Delete(web, recursive: true); } catch (IOException) { }
        }
    }
}
